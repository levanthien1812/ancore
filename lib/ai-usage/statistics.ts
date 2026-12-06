import { Prisma } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { getAIDailyAllowance, hashAIInput, utcPeriods } from "./service";
import type { AIUsageRange } from "./statistics-contract";
import { summarizeAIUsage, usageRangeStart, type UsageBucket } from "./statistics-summary";

export function getAIUsageStatistics(userId: string, range: AIUsageRange) {
  return prisma.$transaction(async (tx) => {
    const [{ now, hasCachePrices }] = await tx.$queryRaw<{ now: Date; hasCachePrices: boolean }[]>`
      SELECT CURRENT_TIMESTAMP AS "now", EXISTS (
        SELECT 1 FROM pg_catalog.pg_attribute
        WHERE attrelid = to_regclass('"AIUsageLog"') AND attname = 'cacheCreditsSaved'
          AND attnum > 0 AND NOT attisdropped
      ) AS "hasCachePrices"
    `;
    const { date: today, resetAt } = utcPeriods(now);
    const start = usageRangeStart(today, range);
    const startDate = start.toISOString().slice(0, 10);
    const endDate = resetAt.toISOString().slice(0, 10);
    const cachePrice = hasCachePrices ? Prisma.sql`"cacheCreditsSaved"` : Prisma.sql`NULL::integer`;

    const [allowance, daily, buckets, methods] = await Promise.all([
      getAIDailyAllowance(tx, userId),
      tx.aIDailyUsage.findMany({
        where: { userId, date: { gte: start, lt: resetAt } },
        select: { date: true, allowance: true, consumedCredits: true },
      }),
      tx.$queryRaw<UsageBucket[]>`
        SELECT to_char("createdAt", 'YYYY-MM-DD') AS "date", "feature",
          SUM("creditsCharged")::float8 AS "credits",
          COUNT(*) FILTER (WHERE NOT "cacheHit")::float8 AS "generations",
          COUNT(*) FILTER (WHERE "cacheHit")::float8 AS "cacheHits",
          COALESCE(SUM(${cachePrice}) FILTER (WHERE "cacheHit"), 0)::float8 AS "creditsSaved",
          COUNT(*) FILTER (WHERE "cacheHit" AND ${cachePrice} IS NULL)::float8 AS "unpricedCacheHits"
        FROM "AIUsageLog"
        WHERE "principal" = ${hashAIInput(userId)} AND "userId" = ${userId} AND "status" = 'SUCCESSFUL'
          AND "createdAt" >= ${startDate}::date AND "createdAt" < ${endDate}::date
        GROUP BY 1, 2
      `,
      tx.word.groupBy({
        by: ["creationMethod"], where: { userId, createdAt: { gte: start, lt: resetAt } }, _count: { _all: true },
      }),
    ]);

    return summarizeAIUsage({ today, resetAt, range, allowance, daily, buckets, methods });
  }, { isolationLevel: "RepeatableRead" });
}
