import { z } from "zod";
import { prisma } from "@/db/prisma";
import { AIError } from "@/lib/ai-usage/errors";
import { jsonGeneration } from "@/lib/ai-usage/provider";
import { runAI } from "@/lib/ai-usage/service";
import { buildWordAutofillPrompt } from "@/lib/ai-prompts/word-autofill";
import { CEFRLevel } from "@/lib/constants/enums";

const detail = z.string().trim().max(2000).nullish().transform((value) => value ?? undefined);
const meaning = z.object({
  pronunciation: detail,
  cefrLevel: z.union([z.enum(CEFRLevel), z.literal("")]).nullish().transform((value) => value || null),
  definition: z.string().trim().min(1).max(2000),
  partOfSpeech: detail,
  examples: z.array(z.string().trim().min(1).max(1000)).max(10).nullish().transform((value) => value ?? []),
  guideWord: detail,
  synonyms: detail,
  antonyms: detail,
  usageNotes: detail,
});
const autofillOutput = z.object({
  word: z.string().trim().min(1).max(255), meanings: z.array(meaning).min(1).max(15),
});
export type WordDefinitionOutput = z.output<typeof autofillOutput>;

const text = z.string().trim().min(1).max(255);
const additional = z.object({
  pos: z.string().trim().max(50).optional(),
  avoidMeanings: z.array(z.string().trim().max(2000)).max(30).optional(),
  relatedTo: z.string().trim().max(300).optional(),
});

export async function autofillWord(userId: string, word: string, additionalInfo?: z.input<typeof additional>, requestKey?: string | null) {
  const input = text.safeParse(word);
  const extra = additional.optional().safeParse(additionalInfo);
  if (!input.success || !extra.success) throw new AIError("AI_INVALID_INPUT");
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId }, select: { level: true, topics: true, nativeLanguage: true },
  });
  const normalized = input.data.normalize("NFC").toLowerCase();
  const prompt = buildWordAutofillPrompt(normalized, {
    ...user, topics: user.topics?.slice(0, 500) ?? null,
  }, extra.data?.pos, extra.data?.avoidMeanings, extra.data?.relatedTo);
  return runAI({
    userId, feature: "WORD_AUTOFILL", requestKey, cache: { version: "word-autofill-v1" },
    generation: jsonGeneration([{ role: "user", content: prompt }], autofillOutput.refine(
      (result) => result.word.normalize("NFC").toLowerCase() === normalized,
    ), 2400),
    fingerprint: [prompt, user.nativeLanguage, 2400],
  });
}
