import type { UserSettings } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { unstable_cache } from "next/cache";
import { z } from "zod";
import { prisma } from "@/db/prisma";
import { buildWordOfTheDayPrompt } from "@/lib/ai-prompts/word-of-the-day";
import { CEFRLevel } from "@/lib/constants/enums";
import { checkQuotaForUser, recordAIUsage } from "@/lib/words/ai-quota";

const suggestion = z.object({
  word: z.string().trim().min(1),
  pronunciation: z.string(),
  cefrLevel: z.enum(CEFRLevel),
  meanings: z.array(z.object({
    definition: z.string().trim().min(1), partOfSpeech: z.string(), examples: z.array(z.string()),
  })).min(1),
});
type DailyWord = z.infer<typeof suggestion>;
type Result = { word: DailyWord | null; reason?: "quota" | "unavailable" };
class SuggestionUnavailable extends Error {
  constructor(readonly reason: NonNullable<Result["reason"]>) { super(reason); }
}

const inFlight = new Map<string, Promise<Result>>();

export async function dailyWord(
  userId: string, settings: Pick<UserSettings, "timezone" | "wordOfTheDayEnabled">,
): Promise<Result> {
  if (!settings.wordOfTheDayEnabled) return { word: null };
  const timezone = settings.timezone || "UTC";
  const day = formatInTimeZone(new Date(), timezone, "yyyy-MM-dd");
  const key = `${userId}:${timezone}:${day}`;
  const previous = inFlight.get(key);
  if (previous) return previous;
  const read = unstable_cache(async () => {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new SuggestionUnavailable("unavailable");
    if (!(await checkQuotaForUser(userId)).success) throw new SuggestionUnavailable("quota");
    const { generateWordOfTheDayWithAI } = await import("@/app/services/generate-word-of-the-day-with-ai")
      .catch(() => { throw new SuggestionUnavailable("unavailable"); });
    const result = suggestion.safeParse(await generateWordOfTheDayWithAI(buildWordOfTheDayPrompt(user)));
    if (!result.success) throw new SuggestionUnavailable("unavailable");
    await recordAIUsage(userId, 1);
    return result.data;
  }, ["dashboard-daily-word-v1", key], { revalidate: 86400 });
  const request = read()
    .then((word): Result => ({ word }))
    .catch((error: unknown): Result => {
      if (error instanceof SuggestionUnavailable) return { word: null, reason: error.reason };
      throw error;
    })
    .finally(() => inFlight.delete(key));
  inFlight.set(key, request);
  return request;
}
