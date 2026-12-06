import {
  usageFeatures, usageWordMethods,
  type AIUsageRange, type AIUsageStatistics, type UsageDay, type UsageFeature, type UsageWordMethod,
} from "./statistics-contract";

const utcDayMs = 86_400_000;
const featureKeys = Object.keys(usageFeatures) as UsageFeature[];
const methodKeys = Object.keys(usageWordMethods) as UsageWordMethod[];

export function usageRangeStart(today: Date, range: AIUsageRange) {
  return new Date(today.getTime() - (range - 1) * utcDayMs);
}

export type UsageBucket = {
  date: string;
  feature: string;
  credits: number;
  generations: number;
  cacheHits: number;
  creditsSaved: number;
  unpricedCacheHits: number;
};

type DailyRecord = { date: Date; consumedCredits: number; allowance: number };
type MethodCount = { creationMethod: UsageWordMethod; _count: { _all: number } };

export function summarizeAIUsage({ today, resetAt, range, allowance, daily, buckets, methods }: {
  today: Date;
  resetAt: Date;
  range: AIUsageRange;
  allowance: number;
  daily: DailyRecord[];
  buckets: UsageBucket[];
  methods: MethodCount[];
}): AIUsageStatistics {
  const todayKey = today.toISOString().slice(0, 10);
  const firstDay = usageRangeStart(today, range).getTime();
  const recordedDays = new Map(daily.map((day) => [day.date.toISOString().slice(0, 10), day]));
  const totalsByDay = new Map<string, { credits: number; generations: number }>();
  const creditsByFeature = new Map<string, number>();
  const todayByFeature = new Map<string, UsageBucket>();
  let cacheHits = 0;
  let savedCredits = 0;
  let unpricedCacheHits = 0;

  for (const bucket of buckets) {
    const day = totalsByDay.get(bucket.date) ?? { credits: 0, generations: 0 };
    day.credits += bucket.credits;
    if (Object.hasOwn(usageFeatures, bucket.feature)) day.generations += bucket.generations;
    totalsByDay.set(bucket.date, day);
    creditsByFeature.set(bucket.feature, (creditsByFeature.get(bucket.feature) ?? 0) + bucket.credits);
    if (bucket.date === todayKey) todayByFeature.set(bucket.feature, bucket);
    cacheHits += bucket.cacheHits;
    savedCredits += bucket.creditsSaved;
    unpricedCacheHits += bucket.unpricedCacheHits;
  }

  const days: UsageDay[] = Array.from({ length: range }, (_, index) => {
    const date = new Date(firstDay + index * utcDayMs).toISOString().slice(0, 10);
    const ledger = recordedDays.get(date);
    const totals = totalsByDay.get(date);
    return {
      date,
      used: ledger?.consumedCredits ?? totals?.credits ?? 0,
      allowance: date === todayKey ? allowance : ledger?.allowance ?? null,
      generations: totals?.generations ?? 0,
    };
  });

  const used = days.reduce((sum, day) => sum + day.used, 0);
  const topFeature = featureKeys.reduce<UsageFeature | null>((top, feature) => (
    (creditsByFeature.get(feature) ?? 0) > (top ? creditsByFeature.get(top) ?? 0 : 0) ? feature : top
  ), null);
  const wordCounts = new Map(methods.map(({ creationMethod, _count }) => [creationMethod, _count._all]));
  const totalWords = methods.reduce((sum, row) => sum + row._count._all, 0);
  const nonAIWords = totalWords - (wordCounts.get("AI_GENERATED") ?? 0);

  return {
    resetAt: resetAt.toISOString(),
    today: featureKeys.map((feature) => ({
      feature, ...usageFeatures[feature], credits: todayByFeature.get(feature)?.credits ?? 0,
      generations: todayByFeature.get(feature)?.generations ?? 0,
    })),
    days,
    history: {
      used, average: used / range, peak: Math.max(...days.map((day) => day.used)),
      generations: days.reduce((sum, day) => sum + day.generations, 0), topFeature,
      limitDays: days.filter((day) => day.allowance !== null && day.used > 0 && day.used >= day.allowance).length,
      unknownAllowanceDays: days.filter((day) => day.allowance === null).length,
    },
    efficiency: {
      cacheHits, creditsSaved: cacheHits > 0 && cacheHits === unpricedCacheHits ? null : savedCredits,
      unpricedCacheHits, nonAIWordPercent: totalWords ? 100 * nonAIWords / totalWords : null,
      words: methodKeys.map((method) => {
        const count = wordCounts.get(method) ?? 0;
        return { method, ...usageWordMethods[method], count, percent: totalWords ? 100 * count / totalWords : 0 };
      }),
    },
  };
}
