export const aiUsageRanges = [7, 30] as const;
export type AIUsageRange = (typeof aiUsageRanges)[number];

export function isAIUsageRange(value: unknown): value is AIUsageRange {
  return aiUsageRanges.some((range) => range === value);
}

export const usageFeatures = {
  WORD_AUTOFILL: { label: "Word Autofill", color: "#8b5cf6" },
  WORD_ENRICHMENT: { label: "Word Enrichment", color: "#2563eb" },
  REVIEW_HINT: { label: "Review Hints", color: "#d97706" },
  QUIZ_GENERATION: { label: "AI Quiz Generation", color: "#0891b2" },
  TALK_RESPONSE: { label: "AI Talk", color: "#db2777" },
  DISTRACTOR_GENERATION: { label: "Distractor Generation", color: "#059669" },
} as const;

export const usageWordMethods = {
  AI_GENERATED: { label: "AI Autofill", color: usageFeatures.WORD_AUTOFILL.color },
  DICTIONARY_API: { label: "Free Dictionary API", color: "#2563eb" },
  CAMBRIDGE_IMPORT: { label: "Cambridge Dictionary", color: "#059669" },
  MANUAL: { label: "Manual Input", color: "#64748b" },
} as const;

export type UsageFeature = keyof typeof usageFeatures;
export type UsageWordMethod = keyof typeof usageWordMethods;

export type UsageDay = { date: string; used: number; allowance: number | null; generations: number };

export type AIUsageStatistics = {
  resetAt: string;
  today: { feature: UsageFeature; label: string; color: string; credits: number; generations: number }[];
  days: UsageDay[];
  history: {
    used: number;
    average: number;
    peak: number;
    generations: number;
    topFeature: UsageFeature | null;
    limitDays: number;
    unknownAllowanceDays: number;
  };
  efficiency: {
    cacheHits: number;
    creditsSaved: number | null;
    unpricedCacheHits: number;
    nonAIWordPercent: number | null;
    words: { method: UsageWordMethod; label: string; color: string; count: number; percent: number }[];
  };
};

export function remainingCreditColor(remaining: number, allowance: number) {
  if (remaining === 0 || allowance === 0) return "#64748b";
  const ratio = remaining / allowance;
  if (ratio > 0.5) return "#8b5cf6";
  return ratio >= 0.2 ? "#d97706" : "#dc2626";
}

export function formatUsageDay(date: string, detailed = false) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone: "UTC", month: "short", day: "numeric", ...(detailed && { year: "numeric" }),
  }).format(new Date(`${date}T00:00:00Z`));
}
