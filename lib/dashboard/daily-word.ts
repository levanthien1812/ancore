import type { UserLevel, UserSettings } from "@prisma/client";
import { z } from "zod";
import { prisma } from "@/db/prisma";
import samples from "@/db/sample-data/sample-words.json";
import { buildWordOfTheDayPrompt } from "@/lib/ai-prompts/word-of-the-day";
import { AIError } from "@/lib/ai-usage/errors";
import { jsonGeneration } from "@/lib/ai-usage/provider";
import { runAI, utcPeriods } from "@/lib/ai-usage/service";
import { CEFRLevel } from "@/lib/constants/enums";

const suggestion = z.object({
  word: z.string().trim().min(1).max(255),
  pronunciation: z.string().max(150),
  cefrLevel: z.enum(CEFRLevel),
  meanings: z.array(z.object({
    definition: z.string().trim().min(1).max(1000), partOfSpeech: z.string().max(60),
    examples: z.array(z.string().max(500)).max(5),
  })).min(1).max(5),
});
export type DailyWord = z.infer<typeof suggestion>;
const levels: Record<UserLevel, CEFRLevel[]> = {
  Beginner: [CEFRLevel.A1, CEFRLevel.A2], Intermediate: [CEFRLevel.B1, CEFRLevel.B2], Advanced: [CEFRLevel.C1, CEFRLevel.C2],
};
const curated = samples.flatMap(({ word, meanings }) => {
  const first = meanings[0];
  const parsed = suggestion.safeParse({
    word, pronunciation: first && "pronunciation" in first ? first.pronunciation : "", cefrLevel: first?.cefrLevel,
    meanings: meanings.map((meaning) => ({ ...meaning, examples: meaning.examples.split("|") })),
  });
  return parsed.success ? [parsed.data] : [];
});

export async function dailyWord(
  userId: string, settings: Pick<UserSettings, "wordOfTheDayEnabled">,
): Promise<{ word: DailyWord | null; reason?: "unavailable" }> {
  if (!settings.wordOfTheDayEnabled) return { word: null };
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { level: true } });
  if (!user) return { word: null };
  const { date, resetAt } = utcPeriods(new Date());
  const candidates = curated.filter((word) => levels[user.level].includes(word.cefrLevel));
  if (candidates.length) return { word: candidates[Math.floor(date.getTime() / 86400000) % candidates.length] };

  try {
    const prompt = buildWordOfTheDayPrompt({ level: user.level, topics: null });
    const { data } = await runAI({
      userId: null, feature: "WORD_OF_THE_DAY",
      cache: { version: "daily-word-v1", validUntil: resetAt },
      fingerprint: [date.toISOString(), user.level, prompt, 550],
      generation: jsonGeneration([{ role: "user", content: prompt }], suggestion.refine(
        (word) => levels[user.level].includes(word.cefrLevel),
      ), 550),
    });
    return { word: data };
  } catch (error) {
    if (error instanceof AIError) return { word: null, reason: "unavailable" };
    throw error;
  }
}
