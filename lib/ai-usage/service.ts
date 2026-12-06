import { createHash, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { Prisma, type AIFeature, type AIUsageLog } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { aiConfig } from "./config";
import { quizCreditUnits, type AIUsageSummary } from "./contract";
import { AIError, isAIErrorCode } from "./errors";
import { knownUnbilled, type Generation, type ProviderUsage } from "./provider";

export function utcPeriods(now: Date) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const resetAt = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  return { date, resetAt, month };
}

export function hashAIInput(input: string | Buffer) {
  return createHash("sha256").update(input).digest("hex");
}

type Transaction = Prisma.TransactionClient;

// Serialize short accounting transactions across all instances. Provider calls run after commit.
function transaction<T>(run: (tx: Transaction, now: Date) => Promise<T>) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(704613928)::text`;
    const [{ now }] = await tx.$queryRaw<{ now: Date }[]>`SELECT clock_timestamp() AS now`;
    return run(tx, now);
  }, { timeout: 12_000, maxWait: 5_000 });
}

export async function getAIDailyAllowance(tx: Transaction, userId: string) {
  const { aiDailyAllowance } = await tx.user.findUniqueOrThrow({
    where: { id: userId }, select: { aiDailyAllowance: true },
  });
  return aiDailyAllowance ?? aiConfig.allowance;
}

async function dailyUsage(tx: Transaction, userId: string, date: Date) {
  const allowance = await getAIDailyAllowance(tx, userId);
  return tx.aIDailyUsage.upsert({
    where: { userId_date: { userId, date } },
    create: { userId, date, allowance }, update: { allowance },
  });
}

async function expireReservations(tx: Transaction, now: Date) {
  const abandoned = await tx.aIUsageLog.findMany({ where: { status: "PENDING", expiresAt: { lte: now } } });
  for (const row of abandoned) {
    await tx.aIUsageLog.update({
      where: { id: row.id }, data: {
        status: "EXPIRED", estimatedCostMicros: row.reservedCostMicros, costUncertain: true,
        completedAt: now, durationMs: Math.max(0, (row.expiresAt ?? now).getTime() - row.createdAt.getTime()),
        reservedCredits: 0, reservedCostMicros: 0,
      },
    });
    if (row.dailyUsageId && row.reservedCredits) {
      await tx.aIDailyUsage.update({
        where: { id: row.dailyUsageId }, data: { reservedCredits: { decrement: row.reservedCredits } },
      });
    }
  }
}

export async function maintainAIUsage() {
  await transaction(async (tx, now) => {
    await expireReservations(tx, now);
    await tx.aIUsageLog.updateMany({
      where: { resultExpiresAt: { lte: now } }, data: { result: Prisma.DbNull, resultExpiresAt: null },
    });
    await tx.aIResponseCache.deleteMany({ where: { expiresAt: { lte: now } } });
  });
}

export async function getAIUsage(userId: string): Promise<AIUsageSummary> {
  return transaction(async (tx, now) => {
    await expireReservations(tx, now);
    const { date, resetAt } = utcPeriods(now);
    const day = await dailyUsage(tx, userId, date);
    const features = await tx.aIUsageLog.groupBy({
      by: ["feature"], where: { dailyUsageId: day.id, creditsCharged: { gt: 0 } }, _sum: { creditsCharged: true },
    });
    const remaining = Math.max(0, day.allowance - day.consumedCredits - day.reservedCredits);
    return {
      allowance: day.allowance, used: day.consumedCredits, reserved: day.reservedCredits, remaining,
      resetAt: resetAt.toISOString(), mode: aiConfig.mode, warning: aiConfig.mode !== "MONITOR_ONLY" && remaining === 0,
      costs: aiConfig.costs, breakdown: Object.fromEntries(features.map((row) => [row.feature, row._sum.creditsCharged])),
    };
  });
}

type Request<T, R> = {
  userId: string | null;
  feature: AIFeature;
  requestKey?: string | null;
  generation: Generation<T>;
  fingerprint?: unknown;
  cache?: { version: string; validUntil?: Date };
  quizWordCount?: number;
  commit?: (tx: Transaction, value: T) => Promise<R>;
};

function creditCost({ userId, feature, quizWordCount }: Pick<Request<unknown, unknown>, "userId" | "feature" | "quizWordCount">) {
  return userId ? aiConfig.costs[feature] * (quizWordCount ? quizCreditUnits(quizWordCount) : 1) : 0;
}

type Admission =
  | { kind: "wait" }
  | { kind: "result"; result: Prisma.JsonValue; cacheHit: boolean }
  | { kind: "error"; error: AIError }
  | { kind: "reserved"; row: AIUsageLog };

const talkFeatures: AIFeature[] = ["TALK_RESPONSE", "TALK_TRANSCRIPTION"];

function requestError(code: ConstructorParameters<typeof AIError>[0], details?: ConstructorParameters<typeof AIError>[1]): Admission {
  return { kind: "error", error: new AIError(code, details) };
}

function storedResult(row: AIUsageLog, now: Date): Admission {
  if (row.status === "PENDING") return { kind: "wait" };
  if (row.status === "FAILED" && row.errorCode && isAIErrorCode(row.errorCode)) return requestError(row.errorCode);
  if (row.status !== "SUCCESSFUL" || !row.resultExpiresAt || row.resultExpiresAt <= now || row.result === null) {
    return requestError("AI_REQUEST_EXPIRED");
  }
  return { kind: "result", result: row.result, cacheHit: row.cacheHit };
}

async function budgetUsed(tx: Transaction, from: Date) {
  const { _sum } = await tx.aIUsageLog.aggregate({
    where: { createdAt: { gte: from } },
    _sum: { reservedCostMicros: true, estimatedCostMicros: true },
  });
  return (_sum.reservedCostMicros ?? 0) + (_sum.estimatedCostMicros ?? 0);
}

async function admit<T, R>(spec: Request<T, R>, requestKey: string, principal: string, inputHash: string, cacheKey?: string) {
  return transaction<Admission>(async (tx, now) => {
    await expireReservations(tx, now);
    const prior = await tx.aIUsageLog.findUnique({ where: { principal_requestKey: { principal, requestKey } } });
    if (prior) {
      return prior.inputHash === inputHash ? storedResult(prior, now) : requestError("AI_KEY_CONFLICT");
    }

    const recent = { principal, createdAt: { gte: new Date(now.getTime() - 60_000) } };
    if (spec.userId && await tx.aIUsageLog.count({ where: recent }) >= aiConfig.perMinute) {
      return requestError("AI_RATE_LIMIT");
    }
    const base = { principal, requestKey, inputHash, feature: spec.feature, userId: spec.userId, cacheKey, createdAt: now };
    const credits = creditCost(spec);
    if (cacheKey) {
      const cached = await tx.aIResponseCache.findUnique({ where: { key: cacheKey } });
      if (cached && cached.expiresAt > now) {
        await tx.aIUsageLog.create({ data: {
          ...base, status: "SUCCESSFUL", cacheHit: true, cacheCreditsSaved: credits,
          result: cached.response as Prisma.InputJsonValue,
          resultExpiresAt: new Date(now.getTime() + aiConfig.receiptMs), completedAt: now, durationMs: 0,
        } });
        return { kind: "result", result: cached.response, cacheHit: true };
      }
      if (await tx.aIUsageLog.findFirst({ where: { cacheKey, status: "PENDING" }, select: { id: true } })) {
        return { kind: "wait" };
      }
    }
    const recentFailures = await tx.aIUsageLog.count({ where: {
      principal, status: { in: ["FAILED", "EXPIRED"] }, createdAt: { gte: new Date(now.getTime() - 300_000) },
    } });
    if (recentFailures >= aiConfig.failuresPerFiveMinutes) return requestError("AI_RATE_LIMIT");

    const pending = { status: "PENDING" as const };
    if (await tx.aIUsageLog.count({ where: pending }) >= aiConfig.globalConcurrency) return requestError("AI_BUSY");
    if (spec.userId) {
      if (await tx.aIUsageLog.count({ where: { ...pending, principal } }) >= aiConfig.userConcurrency) return requestError("AI_BUSY");
      if (talkFeatures.includes(spec.feature) && await tx.aIUsageLog.count({
        where: { ...pending, principal, feature: { in: talkFeatures } },
      })) return requestError("AI_BUSY");
    }

    const { date, resetAt, month } = utcPeriods(now);
    const day = spec.userId ? await dailyUsage(tx, spec.userId, date) : null;
    const remaining = day ? Math.max(0, day.allowance - day.consumedCredits - day.reservedCredits) : 0;
    if (aiConfig.mode === "ENFORCED" && credits > remaining) {
      return requestError("AI_INSUFFICIENT_CREDITS", { required: credits, remaining, resetAt: resetAt.toISOString() });
    }
    const cost = spec.generation.estimatedMaximumMicros;
    if (cost + await budgetUsed(tx, date) > aiConfig.dailySpendMicros ||
        cost + await budgetUsed(tx, month) > aiConfig.monthlySpendMicros) {
      return requestError("AI_SPEND_LIMIT");
    }

    if (day && credits) await tx.aIDailyUsage.update({
      where: { id: day.id }, data: { reservedCredits: { increment: credits } },
    });
    const row = await tx.aIUsageLog.create({ data: {
      ...base, status: "PENDING", dailyUsageId: day?.id, reservedCredits: credits, reservedCostMicros: cost,
      provider: "openai", model: spec.generation.model, expiresAt: new Date(now.getTime() + aiConfig.leaseMs),
    } });
    return { kind: "reserved", row };
  });
}

async function settle<T, R>(
  spec: Request<T, R>, row: AIUsageLog, usage: ProviderUsage,
  outcome: { value: T } | { error: AIError },
): Promise<Admission> {
  return transaction<Admission>(async (tx, now) => {
    await expireReservations(tx, now);
    const current = await tx.aIUsageLog.findUniqueOrThrow({ where: { id: row.id } });
    if (current.status === "EXPIRED") {
      // Replace the conservative reservation with reported usage if the provider replied late.
      await tx.aIUsageLog.update({ where: { id: row.id }, data: usage });
      return { kind: "error" as const, error: new AIError("AI_REQUEST_EXPIRED") };
    }
    if (current.status !== "PENDING") return storedResult(current, now);
    const creditsCharged = "value" in outcome ? current.reservedCredits : 0;
    if (current.dailyUsageId && current.reservedCredits) {
      await tx.aIDailyUsage.update({
        where: { id: current.dailyUsageId },
        data: { reservedCredits: { decrement: current.reservedCredits }, consumedCredits: { increment: creditsCharged } },
      });
    }
    const recorded = {
      ...usage, creditsCharged, reservedCredits: 0, reservedCostMicros: 0, completedAt: now,
      durationMs: Math.max(0, now.getTime() - row.createdAt.getTime()),
    };
    if ("error" in outcome) {
      await tx.aIUsageLog.update({ where: { id: row.id }, data: {
        ...recorded, status: "FAILED", errorCode: outcome.error.code,
      } });
      return { kind: "error" as const, error: outcome.error };
    }
    const value = spec.commit ? await spec.commit(tx, outcome.value) : outcome.value;
    const result = JSON.parse(JSON.stringify(value)) as Prisma.JsonValue;
    if (result === null) throw new AIError("AI_GENERATION_FAILED");
    await tx.aIUsageLog.update({ where: { id: row.id }, data: {
      ...recorded, status: "SUCCESSFUL", result, resultExpiresAt: new Date(now.getTime() + aiConfig.receiptMs),
    } });
    if (row.cacheKey) {
      const expiresAt = spec.cache?.validUntil ?? new Date(now.getTime() + aiConfig.cacheMs);
      await tx.aIResponseCache.upsert({
        where: { key: row.cacheKey },
        create: { key: row.cacheKey, userId: spec.userId, response: result, expiresAt },
        update: { response: result, expiresAt },
      });
    }
    return { kind: "result" as const, result, cacheHit: false };
  });
}

export async function runAI<T, R = T>(spec: Request<T, R>): Promise<{ data: R; cacheHit: boolean; usage?: AIUsageSummary }> {
  const key = spec.requestKey ?? randomUUID();
  if (!/^[a-zA-Z0-9_-]{16,100}$/.test(key)) throw new AIError("AI_INVALID_INPUT");
  const principal = spec.userId ? hashAIInput(spec.userId) : "system";
  const dataFingerprint = JSON.stringify([spec.feature, spec.generation.model, spec.fingerprint ?? spec.generation.parameters]);
  const inputHash = hashAIInput(dataFingerprint);
  const cacheKey = spec.cache ? hashAIInput(JSON.stringify([principal, spec.cache.version, dataFingerprint])) : undefined;

  let admission = await admit(spec, key, principal, inputHash, cacheKey);
  // Give a concurrent generation time to fill its cache without holding any locks.
  for (let attempt = 0; admission.kind === "wait" && attempt < 5; attempt++) {
    await wait(500);
    admission = await admit(spec, key, principal, inputHash, cacheKey);
  }
  if (admission.kind === "wait") throw new AIError("AI_BUSY");

  let outcome: Admission = admission;
  if (admission.kind === "reserved") {
    const { row } = admission;
    let providerUsage: ProviderUsage | undefined;
    let generated: { value: T } | { error: AIError };
    try {
      generated = { value: await spec.generation.execute((usage) => { providerUsage = usage; }) };
    } catch (error) {
      providerUsage ??= {
        model: row.model ?? spec.generation.model,
        estimatedCostMicros: knownUnbilled(error) ? 0 : row.reservedCostMicros,
        costUncertain: !knownUnbilled(error),
      };
      generated = { error: error instanceof AIError ? error : new AIError("AI_GENERATION_FAILED") };
    }
    const usage = providerUsage ?? {
      model: spec.generation.model, estimatedCostMicros: row.reservedCostMicros, costUncertain: true,
    };
    try {
      outcome = await settle(spec, row, usage, generated);
    } catch {
      outcome = await settle(spec, row, usage, { error: new AIError("AI_GENERATION_FAILED") });
    }
  }
  if (outcome.kind === "error") throw outcome.error;
  if (outcome.kind !== "result") throw new AIError("AI_BUSY");
  const usage = spec.userId ? await getAIUsage(spec.userId) : undefined;
  return { data: outcome.result as R, cacheHit: outcome.cacheHit, usage };
}
