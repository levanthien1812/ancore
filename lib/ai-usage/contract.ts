export const aiFeatureLabels = {
  WORD_AUTOFILL: "Word autofill",
  WORD_ENRICHMENT: "Word enrichment",
  REVIEW_HINT: "Review hint",
  QUIZ_GENERATION: "AI-enhanced quiz",
  TALK_RESPONSE: "Talk response",
  TALK_TRANSCRIPTION: "Talk transcription",
  DISTRACTOR_GENERATION: "Standalone distractors",
  WORD_OF_THE_DAY: "Word of the Day",
} as const;

export const freeLearning = "Manual entry, Cambridge and Free Dictionary imports, standard reviews and quizzes, saved hints, and available cached AI results are free.";

export function quizCreditUnits(wordCount: number) {
  return Math.max(1, Math.ceil(Math.min(wordCount, 20) / 10));
}

export function untilNextUtcDay() {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1) - now.getTime() + 500;
}

export const aiAlternatives = {
  WORD_AUTOFILL: "Enter the word manually or use Cambridge or Free Dictionary.",
  WORD_ENRICHMENT: "Add the missing fields manually.",
  REVIEW_HINT: "Use saved hints or continue reviewing.",
  QUIZ_GENERATION: "Start a free standard quiz.",
  TALK_RESPONSE: "Save this conversation or continue later.",
  TALK_TRANSCRIPTION: "Type your message instead.",
  DISTRACTOR_GENERATION: "Use options from your saved vocabulary.",
  WORD_OF_THE_DAY: "Browse the word list for something to learn.",
} as const;

export type AIFeatureName = keyof typeof aiFeatureLabels;
export type QuotaMode = "MONITOR_ONLY" | "SOFT_LIMIT" | "ENFORCED";

export type AIUsageSummary = {
  allowance: number;
  used: number;
  reserved: number;
  remaining: number;
  resetAt: string;
  mode: QuotaMode;
  warning: boolean;
  costs: Record<AIFeatureName, number>;
  breakdown: Partial<Record<AIFeatureName, number>>;
};

export type AICreditShortfall = { required: number; remaining: number; resetAt: string };

export function creditShortfallMessage(details: AICreditShortfall, feature: AIFeatureName) {
  return `This action requires ${details.required} credits. You have ${details.remaining} remaining. Resets ${new Date(details.resetAt).toLocaleString()}. ${aiAlternatives[feature]}`;
}
