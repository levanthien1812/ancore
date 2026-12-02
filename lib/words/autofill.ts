import type { AIWordMeaning, User } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { buildWordAutofillPrompt } from "@/lib/ai-prompts/word-autofill";
import { fillWordWithAi } from "@/app/services/fill-word-with-ai";
import { checkQuotaForUser, recordAIUsage } from "./ai-quota";

export const autofillWord = async (
  userId: string,
  word: string,
  additionalInfo?: {
    pos?: string;
    avoidMeanings?: string[];
    relatedTo?: string;
  },
) => {
    if (!additionalInfo || Object.keys(additionalInfo).length === 0) {
      const existingWord = await prisma.aIWord.findFirst({
        where: {
          word: word.toLowerCase(),
        },
        include: { meanings: true },
      });
      if (existingWord) return existingWord;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });

    const result = await checkQuotaForUser(userId);
    if (!result.success) {
      return null;
    }

    const prompt = buildWordAutofillPrompt(
      word,
      user as User,
      additionalInfo?.pos,
      additionalInfo?.avoidMeanings,
      additionalInfo?.relatedTo,
    );

    const data = await fillWordWithAi(prompt);

    if (data) {
      await recordAIUsage(userId, 1);
    }

    if (data && (!additionalInfo || Object.keys(additionalInfo).length === 0)) {
      try {
        if (!data.meanings || data.meanings.length === 0) {
          return null;
        }

        // Save data to AIWord
        const aiWord = await prisma.aIWord.create({
          data: {
            word: data.word,
          },
        });

        await prisma.aIWordMeaning.createMany({
          data: data.meanings.map(
            (meaning) => ({ ...meaning, aiWordId: aiWord.id }) as AIWordMeaning,
          ),
        });
      } catch {
        return null;
      }
    }

    return data;
};
