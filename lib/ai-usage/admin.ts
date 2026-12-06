import type { Prisma } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { utcPeriods } from "./service";

const sums = {
  creditsCharged: true, inputTokens: true, outputTokens: true, cachedInputTokens: true,
  audioSeconds: true, estimatedCostMicros: true, reservedCostMicros: true,
} as const;

export async function readAIUsageReport(days: number, userId?: string) {
  const { date, month } = utcPeriods(new Date());
  const since = new Date(date.getTime() - (days - 1) * 86_400_000);
  const where = { createdAt: { gte: since }, ...(userId ? { userId } : {}) };
  const spending = async (start: Date) => {
    const result = await prisma.aIUsageLog.aggregate({ where: { createdAt: { gte: start } }, _sum: sums });
    return result._sum;
  };
  const [daily, monthly, byFeature, byUser, byModel, byStatus, hitCount, requests, allowances] = await Promise.all([
    spending(date), spending(month),
    prisma.aIUsageLog.groupBy({ by: ["feature"], where, _sum: sums, _count: true }),
    prisma.aIUsageLog.groupBy({
      by: ["userId"], where, _sum: sums, _count: true,
      orderBy: { _sum: { estimatedCostMicros: "desc" } }, take: 100,
    }),
    prisma.aIUsageLog.groupBy({ by: ["provider", "model"], where, _sum: sums, _count: true }),
    prisma.aIUsageLog.groupBy({ by: ["status"], where, _count: true }),
    prisma.aIUsageLog.count({ where: { ...where, cacheHit: true } }),
    prisma.aIUsageLog.findMany({
      where, orderBy: { createdAt: "desc" }, take: 100,
      select: {
        id: true, userId: true, feature: true, status: true, creditsCharged: true, provider: true, model: true,
        inputTokens: true, outputTokens: true, cachedInputTokens: true, audioSeconds: true, estimatedCostMicros: true,
        costUncertain: true, cacheHit: true, errorCode: true, createdAt: true, completedAt: true, durationMs: true,
      },
    }),
    prisma.user.findMany({
      where: userId ? { id: userId } : { aiDailyAllowance: { not: null } },
      orderBy: { id: "asc" }, take: 100, select: { id: true, aiDailyAllowance: true },
    }),
  ]);
  const total = byStatus.reduce((count, row) => count + row._count, 0);
  return {
    since, total, spending: { daily, monthly }, byFeature, byUser, byModel, byStatus, requests, allowances,
    cache: { hits: hitCount, hitRate: total ? hitCount / total : 0 },
  };
}

export async function setAIAllowance(userId: string, allowance: number | null) {
  const data: Prisma.UserUpdateManyMutationInput = { aiDailyAllowance: allowance };
  return (await prisma.user.updateMany({ where: { id: userId }, data })).count > 0;
}
