"use server";

import { getAIUsage } from "@/lib/ai-usage/service";
import { enrichMeaning, reviewHint } from "@/lib/ai-usage/vocabulary";
import { aiAction } from "@/lib/ai-usage/web-action";
import { getAIUsageStatistics } from "@/lib/ai-usage/statistics";
import { isAIUsageRange, type AIUsageRange } from "@/lib/ai-usage/statistics-contract";
import { AIError } from "@/lib/ai-usage/errors";

export const readAIUsage = async () => aiAction(getAIUsage);

export const readAIUsageStatistics = async (range: AIUsageRange) => aiAction((userId) => {
  if (!isAIUsageRange(range)) throw new AIError("AI_INVALID_INPUT");
  return getAIUsageStatistics(userId, range);
});

export const generateReviewHint = async (wordId: string, requestKey: string) =>
  aiAction((userId) => reviewHint(userId, wordId, requestKey));

export const suggestMissingMeaningFields = async (wordId: string, meaningId: string, requestKey: string) =>
  aiAction((userId) => enrichMeaning(userId, wordId, meaningId, requestKey));
