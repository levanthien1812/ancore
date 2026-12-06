import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after } from "node:test";
import { PrismaClient } from "@prisma/client";
import type { Generation } from "./provider";

const url = process.env.AI_USAGE_TEST_DATABASE_URL;
const db = url ? new PrismaClient({ datasourceUrl: url }) : undefined;
if (db) globalThis.prisma = db;
process.env.DATABASE_URL ??= url ?? "postgresql://test:test@127.0.0.1:1/test";

const service = () => import("./service");
const unique = randomUUID();
const ids: string[] = [];
const systemRequests: string[] = [];
const model = "test-model";
const usage = { model, inputTokens: 7, cachedInputTokens: 2, outputTokens: 3, estimatedCostMicros: 64 };

async function actor(allowance: number) {
  const user = await db!.user.create({ data: {
    email: `${randomUUID()}@ancore.test`, aiDailyAllowance: allowance, emailVerified: true,
  } });
  ids.push(user.id);
  return user;
}

function generation(label: string, execute?: Generation<string>["execute"]): Generation<string> {
  return {
    model, parameters: [unique, label], estimatedMaximumMicros: 200,
    execute: execute ?? (async (record) => { record(usage); return label; }),
  };
}

function gated(label: string) {
  let enter!: () => void;
  let release!: () => void;
  const entered = new Promise<void>((resolve) => { enter = resolve; });
  const released = new Promise<void>((resolve) => { release = resolve; });
  let executions = 0;
  return {
    entered, release, executions: () => executions,
    generation: generation(label, async (record) => {
      executions++;
      enter();
      await released;
      record(usage);
      return label;
    }),
  };
}

const integration = { skip: !db && "Set AI_USAGE_TEST_DATABASE_URL to a disposable, migrated PostgreSQL database." };

after(async () => {
  if (!db) return;
  try {
    const logs = await db.aIUsageLog.findMany({ where: {
      OR: [{ userId: { in: ids } }, { requestKey: { in: systemRequests } }],
    } });
    await db.aIResponseCache.deleteMany({ where: { key: { in: logs.flatMap((log) => log.cacheKey ? [log.cacheKey] : []) } } });
    await db.aIUsageLog.deleteMany({ where: { id: { in: logs.map((log) => log.id) } } });
    const owned = { userId: { in: ids } };
    await db.quizAnswer.deleteMany({ where: { quiz: owned } });
    await db.quiz.deleteMany({ where: owned });
    await db.quizQuestion.deleteMany({ where: owned });
    await db.wordMeaning.deleteMany({ where: { word: owned } });
    await db.word.deleteMany({ where: owned });
    await db.user.deleteMany({ where: { id: { in: ids } } });
  } finally {
    await db.$disconnect();
  }
});

test("UTC boundaries and size-based quiz units", async () => {
  const { utcPeriods } = await service();
  const { quizCreditUnits } = await import("./contract");
  const bounds = utcPeriods(new Date("2026-12-31T23:59:59.900Z"));
  assert.equal(bounds.date.toISOString(), "2026-12-31T00:00:00.000Z");
  assert.equal(bounds.resetAt.toISOString(), "2027-01-01T00:00:00.000Z");
  assert.equal(bounds.month.toISOString(), "2026-12-01T00:00:00.000Z");
  assert.deepEqual([1, 10, 11, 20].map(quizCreditUnits), [1, 1, 2, 2]);
});

test("concurrent admission, identical retries, free cache at zero balance, and account isolation", integration, async () => {
  const { runAI } = await service();
  const user = await actor(2);
  const secondUser = await actor(2);
  const gate = gated("autofill");
  const request = {
    userId: user.id, feature: "WORD_AUTOFILL" as const, requestKey: randomUUID(), generation: gate.generation,
    cache: { version: "test-v1" },
  };
  const first = runAI(request);
  await Promise.race([gate.entered, first]);
  let duplicate: typeof first | undefined;
  let cacheWaiter: typeof first | undefined;
  try {
    await assert.rejects(runAI({ ...request, requestKey: randomUUID(), generation: generation("second") }),
      { code: "AI_INSUFFICIENT_CREDITS", details: { required: 2, remaining: 0, resetAt: (await service()).utcPeriods(new Date()).resetAt.toISOString() } });
    duplicate = runAI(request);
    cacheWaiter = runAI({ ...request, requestKey: randomUUID() });
  } finally {
    gate.release();
  }
  const [initial, replay, cached] = await Promise.all([first, duplicate!, cacheWaiter!]);
  assert.equal(initial.usage?.used, 2);
  assert.equal(replay.data, initial.data);
  assert.equal(cached.cacheHit, true);
  assert.equal(cached.usage?.used, 2);
  assert.equal(gate.executions(), 1);
  await assert.rejects(runAI({ ...request, generation: generation("changed input") }), { code: "AI_KEY_CONFLICT" });
  const other = await runAI({ ...request, userId: secondUser.id, generation: generation("autofill") });
  assert.equal(other.cacheHit, false);
  assert.equal(other.usage?.used, 2);

  const { createMobileSession } = await import("../auth/mobile-session");
  const { GET } = await import("../../app/api/mobile/v1/ai-usage/route");
  const session = await createMobileSession(user);
  const url = "http://localhost/api/mobile/v1/ai-usage";
  const response = await GET(new Request(url, { headers: { Authorization: `Bearer ${session.accessToken}` } }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), initial.usage);
  assert.equal((await GET(new Request(url))).status, 401);
});

test("dashboard statistics scope by account and range and preserve the price at each cache hit", integration, async () => {
  const { getAIUsage, runAI, utcPeriods } = await service();
  const { getAIUsageStatistics } = await import("./statistics");
  const { aiConfig } = await import("./config");
  const user = await actor(10);
  const other = await actor(10);
  const originalCost = aiConfig.costs.WORD_AUTOFILL;
  const gate = gated("dashboard cached autofill");
  const request = { userId: user.id, feature: "WORD_AUTOFILL" as const, generation: gate.generation, cache: { version: "dashboard-test" } };
  const { date } = utcPeriods(new Date());
  const older = new Date(date);
  older.setUTCDate(older.getUTCDate() - 10);
  await db!.aIDailyUsage.create({ data: { userId: user.id, date: older, allowance: 1, consumedCredits: 2 } });
  await db!.word.createMany({ data: [
    { word: randomUUID(), userId: user.id, createdAt: older, masteryLevel: "New", creationMethod: "AI_GENERATED" },
    { word: randomUUID(), userId: user.id, createdAt: date, masteryLevel: "New", creationMethod: "DICTIONARY_API" },
    { word: randomUUID(), userId: other.id, createdAt: date, masteryLevel: "New", creationMethod: "MANUAL" },
  ] });

  try {
    aiConfig.costs.WORD_AUTOFILL = 2;
    const pending = runAI(request);
    try {
      await Promise.race([gate.entered, pending]);
      const quota = await getAIUsage(user.id);
      assert.equal(quota.reserved, 2);
      assert.equal(quota.remaining, 8);
      assert.equal((await getAIUsageStatistics(user.id, 7)).history.used, 0);
    } finally {
      gate.release();
      await pending;
    }

    aiConfig.costs.WORD_AUTOFILL = 3;
    assert.equal((await runAI(request)).cacheHit, true);
    aiConfig.costs.WORD_AUTOFILL = 5;
    assert.equal((await runAI(request)).cacheHit, true);
    aiConfig.costs.WORD_AUTOFILL = 9;

    const week = await getAIUsageStatistics(user.id, 7);
    const month = await getAIUsageStatistics(user.id, 30);
    assert.equal(week.history.used, 2);
    assert.equal(week.history.generations, 1);
    assert.equal(week.efficiency.cacheHits, 2);
    assert.equal(week.efficiency.creditsSaved, 8);
    assert.equal(week.efficiency.nonAIWordPercent, 100);
    assert.equal(month.history.used, 4);
    assert.equal(month.history.limitDays, 1);
    assert.equal(month.efficiency.nonAIWordPercent, 50);
    assert.equal((await getAIUsageStatistics(other.id, 7)).history.used, 0);
    assert.equal((await getAIUsageStatistics(other.id, 7)).efficiency.cacheHits, 0);

    const { createMobileSession } = await import("../auth/mobile-session");
    const { GET } = await import("../../app/api/mobile/v1/ai-usage/route");
    const session = await createMobileSession(user);
    const headers = { Authorization: `Bearer ${session.accessToken}` };
    const path = "http://localhost/api/mobile/v1/ai-usage";
    assert.equal((await GET(new Request(`${path}?days=7`))).status, 401);
    assert.equal((await GET(new Request(`${path}?days=31`, { headers }))).status, 422);
    const response = await GET(new Request(`${path}?days=7`, { headers }));
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), week);
  } finally {
    aiConfig.costs.WORD_AUTOFILL = originalCost;
  }
});

test("provider charges survive invalid results and failed finalization without charging credits", integration, async () => {
  const { getAIUsage, runAI } = await service();
  const user = await actor(5);
  const generationFailure = randomUUID();
  let attempts = 0;
  const request = {
    userId: user.id, feature: "TALK_RESPONSE" as const, requestKey: generationFailure,
    generation: generation("failed", async (record) => {
      attempts++;
      record(usage);
      throw new Error("Invalid response");
    }),
  };
  await assert.rejects(runAI(request), { code: "AI_GENERATION_FAILED" });
  await assert.rejects(runAI(request), { code: "AI_GENERATION_FAILED" });
  assert.equal(attempts, 1);
  const failedCommit = randomUUID();
  await assert.rejects(runAI({
    ...request, requestKey: failedCommit, generation: generation("valid"),
    commit: async () => { throw new Error("Commit failed"); },
  }), { code: "AI_GENERATION_FAILED" });
  const rows = await db!.aIUsageLog.findMany({ where: { requestKey: { in: [generationFailure, failedCommit] } } });
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.status, "FAILED");
    assert.equal(row.estimatedCostMicros, 64);
    assert.equal(row.cachedInputTokens, 2);
    assert.equal(row.creditsCharged, 0);
  }
  const summary = await getAIUsage(user.id);
  assert.equal(summary.remaining, 5);
  assert.equal(summary.reserved, 0);
});

test("settlement uses the original daily record and expiry releases reservations", integration, async () => {
  const { getAIUsage, runAI, utcPeriods } = await service();
  const user = await actor(2);
  const gate = gated("crossing midnight");
  const key = randomUUID();
  const first = runAI({ userId: user.id, feature: "TALK_RESPONSE", requestKey: key, generation: gate.generation });
  await Promise.race([gate.entered, first]);
  let original: string;
  try {
    const row = await db!.aIUsageLog.findFirstOrThrow({ where: { requestKey: key } });
    assert.ok(row.dailyUsageId);
    original = row.dailyUsageId;
    const yesterday = new Date(utcPeriods(new Date()).date.getTime() - 86_400_000);
    await db!.aIDailyUsage.update({ where: { id: original }, data: { date: yesterday } });
    assert.equal((await getAIUsage(user.id)).remaining, 2);
  } finally {
    gate.release();
  }
  assert.equal((await first).usage?.used, 0);
  assert.equal((await db!.aIDailyUsage.findUniqueOrThrow({ where: { id: original! } })).consumedCredits, 2);

  const abandoned = gated("expired");
  const requestKey = randomUUID();
  const pending = runAI({
    userId: user.id, feature: "TALK_RESPONSE", requestKey, generation: abandoned.generation,
  });
  const rejected = assert.rejects(pending, { code: "AI_REQUEST_EXPIRED" });
  await Promise.race([abandoned.entered, pending]);
  try {
    await db!.aIUsageLog.updateMany({ where: { requestKey }, data: { expiresAt: new Date(0) } });
    assert.equal((await getAIUsage(user.id)).remaining, 2);
    const expired = await db!.aIUsageLog.findFirstOrThrow({ where: { requestKey } });
    assert.equal(expired.status, "EXPIRED");
    assert.equal(expired.estimatedCostMicros, 200);
  } finally {
    abandoned.release();
  }
  await rejected;
  assert.equal((await db!.aIUsageLog.findFirstOrThrow({ where: { requestKey } })).estimatedCostMicros, 64);
});

test("quota modes and global spending safeguards apply to system calls and preserve cached responses", integration, async () => {
  const { aiConfig } = await import("./config");
  const { runAI } = await service();
  const user = await actor(0);
  const original = { mode: aiConfig.mode, daily: aiConfig.dailySpendMicros, monthly: aiConfig.monthlySpendMicros };
  const systemKey = randomUUID();
  const cachedKey = randomUUID();
  systemRequests.push(systemKey, cachedKey);
  try {
    for (const mode of ["MONITOR_ONLY", "SOFT_LIMIT"] as const) {
      aiConfig.mode = mode;
      const result = await runAI({ userId: user.id, feature: "WORD_ENRICHMENT", generation: generation(mode) });
      assert.equal(result.usage?.warning, mode === "SOFT_LIMIT");
    }
    const spec = {
      userId: null, feature: "WORD_OF_THE_DAY" as const, generation: generation("system"),
      cache: { version: "test-day" },
    };
    await runAI({ ...spec, requestKey: systemKey });
    assert.equal((await db!.aIUsageLog.findFirstOrThrow({ where: { requestKey: systemKey } })).creditsCharged, 0);
    for (const cap of ["dailySpendMicros", "monthlySpendMicros"] as const) {
      aiConfig[cap] = 0;
      await assert.rejects(runAI({ ...spec, generation: generation("new system entry") }), { code: "AI_SPEND_LIMIT" });
      aiConfig[cap] = cap === "dailySpendMicros" ? original.daily : original.monthly;
    }
    aiConfig.dailySpendMicros = 0;
    assert.equal((await runAI({ ...spec, requestKey: cachedKey })).cacheHit, true);
  } finally {
    aiConfig.mode = original.mode;
    aiConfig.dailySpendMicros = original.daily;
    aiConfig.monthlySpendMicros = original.monthly;
  }
});

test("global spending reserves across users and a failure burst triggers the account rate limit", integration, async () => {
  const { aiConfig } = await import("./config");
  const { runAI, utcPeriods } = await service();
  const firstUser = await actor(10);
  const secondUser = await actor(10);
  const dailyLimit = aiConfig.dailySpendMicros;
  const failureLimit = aiConfig.failuresPerFiveMinutes;
  const spent = await db!.aIUsageLog.aggregate({
    where: { createdAt: { gte: utcPeriods(new Date()).date } }, _sum: { estimatedCostMicros: true },
  });
  aiConfig.dailySpendMicros = (spent._sum.estimatedCostMicros ?? 0) + 200;
  const gate = gated("global reservations");
  const pending = runAI({ userId: firstUser.id, feature: "WORD_AUTOFILL", generation: gate.generation });
  try {
    await Promise.race([gate.entered, pending]);
    await assert.rejects(runAI({
      userId: secondUser.id, feature: "WORD_AUTOFILL", generation: generation("blocked by global reservation"),
    }), { code: "AI_SPEND_LIMIT" });
  } finally {
    gate.release();
    aiConfig.dailySpendMicros = dailyLimit;
  }
  await pending;

  aiConfig.failuresPerFiveMinutes = 1;
  try {
    await assert.rejects(runAI({
      userId: secondUser.id, feature: "WORD_AUTOFILL",
      generation: generation("provider failure", async () => { throw new Error("Provider failed"); }),
    }), { code: "AI_GENERATION_FAILED" });
    await assert.rejects(runAI({
      userId: secondUser.id, feature: "WORD_AUTOFILL", generation: generation("blocked by failures"),
    }), { code: "AI_RATE_LIMIT" });
  } finally {
    aiConfig.failuresPerFiveMinutes = failureLimit;
  }
});

test("standard quizzes stay free and enhanced quiz retries return the original saved quiz", integration, async (context) => {
  const { generateQuiz } = await import("../quiz/generation");
  const { getAIUsage } = await service();
  const user = await actor(5);
  const settings = await db!.userSettings.create({
    data: { userId: user.id, quizTypes: ["DefinitionToWord_Typing"] },
  });
  const word = await db!.word.create({ data: {
    word: `test-vocabulary-${unique}`, userId: user.id, masteryLevel: "Learning",
    meanings: { create: { definition: "A container used for carrying water." } },
  } });
  const key = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "test-provider-key";
  context.after(() => {
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const provider = context.mock.method(globalThis, "fetch", async () => Response.json({
    model, choices: [{ message: { content: JSON.stringify({ items: [{ index: 0, clue: "A vessel for transporting water." }] }) }, finish_reason: "stop" }],
    usage: { prompt_tokens: 7, completion_tokens: 3, prompt_tokens_details: { cached_tokens: 2 } },
  }));
  const selection = { wordList: [word.word] };
  const standard = await generateQuiz(user.id, settings, selection);
  assert.ok(standard.quizId);
  assert.equal((await getAIUsage(user.id)).used, 0);
  assert.equal(provider.mock.callCount(), 0);

  const requestKey = randomUUID();
  const enhanced = await generateQuiz(user.id, settings, selection, { requestKey });
  assert.ok(enhanced.quizId);
  assert.equal(enhanced.usage?.used, 5);
  assert.equal((await generateQuiz(user.id, settings, selection, { requestKey })).quizId, enhanced.quizId);
  assert.equal(provider.mock.callCount(), 1);
  const question = await db!.quizQuestion.findFirstOrThrow({ where: {
    quizAnswers: { some: { quizId: enhanced.quizId } },
  } });
  assert.equal(question.question, "A vessel for transporting water.");
  assert.equal(question.answer, word.word);
});
