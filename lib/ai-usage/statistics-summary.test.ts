import assert from "node:assert/strict";
import test from "node:test";
import { remainingCreditColor } from "./statistics-contract";
import { summarizeAIUsage, usageRangeStart, type UsageBucket } from "./statistics-summary";

const today = new Date("2027-01-02T00:00:00Z");
const resetAt = new Date("2027-01-03T00:00:00Z");
const base = { today, resetAt, range: 7 as const, allowance: 10, daily: [], buckets: [], methods: [] };

function bucket(date: string, feature: string, fields: Partial<UsageBucket> = {}): UsageBucket {
  return { date, feature, credits: 0, generations: 0, cacheHits: 0, creditsSaved: 0, unpricedCacheHits: 0, ...fields };
}

test("new accounts have zero-filled UTC dates and unknown past allowances", () => {
  const week = summarizeAIUsage(base);
  const month = summarizeAIUsage({ ...base, range: 30, allowance: 0 });
  assert.equal(usageRangeStart(today, 7).toISOString(), "2026-12-27T00:00:00.000Z");
  assert.equal(week.resetAt, "2027-01-03T00:00:00.000Z");
  assert.equal(week.days.length, 7);
  assert.equal(month.days.length, 30);
  assert.equal(month.days[0].date, "2026-12-04");
  assert.deepEqual(week.days[0], { date: "2026-12-27", used: 0, generations: 0, allowance: null });
  assert.deepEqual(week.days.at(-1), { date: "2027-01-02", used: 0, generations: 0, allowance: 10 });
  assert.equal(month.days.at(-1)?.allowance, 0);
  assert.equal(month.history.limitDays, 0);
  assert.equal(month.history.unknownAllowanceDays, 29);
  assert.equal(week.history.average, 0);
  assert.equal(week.history.topFeature, null);
  assert.equal(week.efficiency.nonAIWordPercent, null);
  assert.equal(week.efficiency.creditsSaved, 0);
});

test("history respects each recorded allowance and counts only supported generations", () => {
  const output = summarizeAIUsage({
    ...base, allowance: 10,
    daily: [
      { date: new Date("2026-12-31"), allowance: 5, consumedCredits: 7 },
      { date: new Date("2027-01-01"), allowance: 12, consumedCredits: 12 },
      { date: today, allowance: 9, consumedCredits: 2 },
    ],
    buckets: [
      bucket("2026-12-31", "TALK_RESPONSE", { credits: 7, generations: 3 }),
      bucket("2027-01-01", "QUIZ_GENERATION", { credits: 12, generations: 2 }),
      bucket("2027-01-02", "WORD_ENRICHMENT", { credits: 2, generations: 2 }),
      bucket("2027-01-02", "WORD_OF_THE_DAY", { generations: 1 }),
      bucket("2027-01-02", "TALK_TRANSCRIPTION", { generations: 2 }),
    ],
  });
  assert.deepEqual(output.days.slice(-3).map((day) => [day.used, day.allowance]), [[7, 5], [12, 12], [2, 10]]);
  assert.deepEqual(output.history, {
    used: 21, average: 3, peak: 12, generations: 7, topFeature: "QUIZ_GENERATION", limitDays: 2, unknownAllowanceDays: 4,
  });
  assert.deepEqual(output.today.filter(({ credits }) => credits).map(({ feature, credits, generations }) => [feature, credits, generations]),
    [["WORD_ENRICHMENT", 2, 2]]);
  assert.equal(output.today.length, 6);
});

test("efficiency distinguishes recorded savings, unpriced hits, and sources of saved words", () => {
  const unpriced = bucket("2027-01-01", "WORD_AUTOFILL", { cacheHits: 2, unpricedCacheHits: 2 });
  assert.equal(summarizeAIUsage({ ...base, buckets: [unpriced] }).efficiency.creditsSaved, null);
  const { efficiency } = summarizeAIUsage({
    ...base,
    buckets: [unpriced, bucket("2027-01-02", "REVIEW_HINT", { cacheHits: 1, creditsSaved: 3 })],
    methods: [
      { creationMethod: "AI_GENERATED", _count: { _all: 1 } },
      { creationMethod: "DICTIONARY_API", _count: { _all: 1 } },
      { creationMethod: "MANUAL", _count: { _all: 2 } },
    ],
  });
  assert.equal(efficiency.cacheHits, 3);
  assert.equal(efficiency.creditsSaved, 3);
  assert.equal(efficiency.unpricedCacheHits, 2);
  assert.equal(efficiency.nonAIWordPercent, 75);
  assert.deepEqual(efficiency.words.map(({ count, percent }) => [count, percent]), [[1, 25], [1, 25], [0, 0], [2, 50]]);
});

test("remaining credit colors cover exact thresholds and pending reservations", () => {
  const allowance = 10;
  const used = 2;
  const reserved = 3;
  assert.equal(remainingCreditColor(allowance - used - reserved, allowance), "#d97706");
  assert.equal(remainingCreditColor(6, allowance), "#8b5cf6");
  assert.equal(remainingCreditColor(2, allowance), "#d97706");
  assert.equal(remainingCreditColor(1, allowance), "#dc2626");
  assert.equal(remainingCreditColor(0, 0), "#64748b");
});
