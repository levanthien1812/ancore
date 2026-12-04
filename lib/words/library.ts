import { Prisma, type Word } from "@prisma/client";

import { prisma } from "@/db/prisma";
import { DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL, DEFAULT_WORDS_PER_FETCH } from "@/lib/constants/constant";
import type { WordFitler } from "@/lib/type";
import type { SaveWordFormData } from "@/lib/validators/word.validators";
import { createWordGoalNotification } from "@/lib/notifications/daily-goal";

function wordFilter(userId: string, filter?: Partial<WordFitler>): Prisma.WordWhereInput {
  return {
    userId,
    masteryLevel: filter?.masteryLevel,
    creationMethod: filter?.creationMethods === undefined ? undefined : { in: filter.creationMethods },
    AND: filter?.tags?.map((tag) => ({ tags: { contains: tag, mode: "insensitive" } })),
  };
}

export async function findWords(userId: string, filter?: Partial<WordFitler>) {
  const limit = filter?.limit;
  return prisma.word.findMany({
    where: wordFilter(userId, filter),
    skip: limit ? ((filter?.page ?? 1) - 1) * limit : undefined,
    take: limit,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    include: { meanings: true },
  });
}

export async function listWords(userId: string, filter: WordFitler) {
  const [words, totalCount] = await Promise.all([
    findWords(userId, filter),
    prisma.word.count({ where: wordFilter(userId, filter) }),
  ]);
  return { words, totalCount };
}

export const findOwnedWord = (userId: string, id: string) =>
  prisma.word.findFirst({ where: { id, userId }, include: { meanings: true } });

export const findWordByText = (userId: string, word: string) =>
  prisma.word.findFirst({ where: { userId, word: word.trim().toLowerCase() }, include: { meanings: true } });

export async function changeWord(userId: string, id: string, input: Omit<Partial<Word>, "creationMethod">) {
  const word = await prisma.word.findUnique({ where: { id, userId }, select: { masteryLevel: true } });
  if (!word) return null;
  const data = { ...input };
  // Server actions can receive extra properties at runtime despite the type.
  delete (data as Partial<Word>).creationMethod;
  if (data.masteryLevel && data.masteryLevel !== word.masteryLevel) {
    data.proficiencyScore = DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL[data.masteryLevel];
  }
  return prisma.word.update({ where: { id, userId }, data, include: { meanings: true } });
}

export async function storeWord(userId: string, id: string | null, input: SaveWordFormData) {
  const { meanings, word, type, masteryLevel, tags, highlighted, creationMethod } = input;
  const data = { word: word.toLowerCase(), type, masteryLevel, tags, highlighted };
  if (id) {
    if (!(await prisma.word.findUnique({ where: { id, userId }, select: { id: true } }))) return null;
    const saved = await prisma.word.update({
      where: { id, userId },
      data: {
        ...data,
        proficiencyScore: DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL[data.masteryLevel],
        meanings: { deleteMany: {}, create: meanings },
      },
      include: { meanings: true },
    });
    return { word: saved, notification: null };
  }
  const scheduledAt = new Date();
  scheduledAt.setDate(scheduledAt.getDate() + 1);
  for (let attempt = 0; ; attempt++) {
    try {
      const { saved, notification } = await prisma.$transaction(async (db) => {
        const saved = await db.word.create({
          data: {
            ...data, userId, creationMethod,
            meanings: { create: meanings },
            reviews: { create: { userId, intervalDays: 1, scheduledAt } },
          },
          include: { meanings: true },
        });
        return { saved, notification: await createWordGoalNotification(db, userId, saved.createdAt) };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
      return { word: saved, notification };
    } catch (error) {
      // Concurrent saves must evaluate the threshold against one committed word count.
      if (attempt >= 2 || !(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2034") throw error;
    }
  }
}

export async function removeWords(userId: string, ids: string[]) {
  const where = { userId, id: { in: ids } };
  const [,, deleted] = await prisma.$transaction([
    prisma.wordMeaning.deleteMany({ where: { word: where } }),
    prisma.wordReview.deleteMany({ where: { userId, word: where } }),
    prisma.word.deleteMany({ where }),
  ]);
  return deleted.count;
}

export const changeWords = (userId: string, ids: string[], data: Pick<Partial<Word>, "highlighted" | "masteryLevel">) =>
  prisma.word.updateMany({ where: { userId, id: { in: ids } }, data });

export const vocabularyPageSize = DEFAULT_WORDS_PER_FETCH;
