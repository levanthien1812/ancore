import type { AIFeature } from "@prisma/client";
import type { QuotaMode } from "./contract";

function integer(name: string, fallback: number, maximum = 100_000) {
  const value = process.env[name];
  if (value === undefined || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 0 || number > maximum) {
    throw new Error(`Invalid ${name}`);
  }
  return number;
}

function quotaMode(): QuotaMode {
  const value = process.env.AI_QUOTA_MODE ?? "ENFORCED";
  if (
    value === "MONITOR_ONLY" ||
    value === "SOFT_LIMIT" ||
    value === "ENFORCED"
  )
    return value;
  throw new Error("Invalid AI_QUOTA_MODE");
}

export const aiConfig = {
  mode: quotaMode(),
  allowance: integer("AI_DAILY_ALLOWANCE", 50),
  dailySpendMicros: integer("AI_DAILY_SPEND_MICROS", 5_000_000, 2_000_000_000),
  monthlySpendMicros: integer(
    "AI_MONTHLY_SPEND_MICROS",
    100_000_000,
    2_000_000_000,
  ),
  perMinute: integer("AI_REQUESTS_PER_MINUTE", 12),
  failuresPerFiveMinutes: integer("AI_FAILURES_PER_FIVE_MINUTES", 5),
  userConcurrency: integer("AI_USER_CONCURRENCY", 3),
  globalConcurrency: integer("AI_GLOBAL_CONCURRENCY", 12),
  providerTimeoutMs: 25_000,
  leaseMs: 90_000,
  receiptMs: 24 * 60 * 60 * 1000,
  cacheMs: 30 * 24 * 60 * 60 * 1000,
  maxPromptBytes: 36_000,
  costs: {
    WORD_AUTOFILL: integer("AI_CREDITS_WORD_AUTOFILL", 2),
    WORD_ENRICHMENT: integer("AI_CREDITS_WORD_ENRICHMENT", 1),
    REVIEW_HINT: integer("AI_CREDITS_REVIEW_HINT", 1),
    QUIZ_GENERATION: integer("AI_CREDITS_QUIZ_GENERATION", 5),
    TALK_RESPONSE: integer("AI_CREDITS_TALK_RESPONSE", 2),
    TALK_TRANSCRIPTION: 0,
    DISTRACTOR_GENERATION: integer("AI_CREDITS_DISTRACTOR_GENERATION", 1),
    WORD_OF_THE_DAY: 0,
  } satisfies Record<AIFeature, number>,
};

// USD per million tokens, numerically equal to microdollars per token.
export const textPricing = {
  "gpt-4o-2024-08-06": { input: 2.5, cachedInput: 1.25, output: 10 },
  "gpt-4o-mini-2024-07-18": { input: 0.15, cachedInput: 0.075, output: 0.6 },
} as const;

export const transcriptionPricing = {
  model: "whisper-1",
  microsPerSecond: 100,
  // Audio is billed by duration. Encoded byte size does not yield a reliable duration.
  reservationMicros: integer(
    "AI_TRANSCRIPTION_RESERVE_MICROS",
    100_000,
    2_000_000_000,
  ),
} as const;
