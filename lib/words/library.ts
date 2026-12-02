import type { Prisma, Word } from "@prisma/client";

import { prisma } from "@/db/prisma";
import { DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL, DEFAULT_WORDS_PER_FETCH } from "@/lib/constants/constant";
import type { WordFitler } from "@/lib/type";
import type { SaveWordFormData } from "@/lib/validators/word.validators";

function wordFilter(userId: string, filter?: Partial<WordFitler>): Prisma.WordWhereInput {
  return {
    userId,
    masteryLevel: filter?.masteryLevel,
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

export async function changeWord(userId: string, id: string, input: Partial<Word>) {
  const word = await prisma.word.findUnique({ where: { id, userId }, select: { masteryLevel: true } });
  if (!word) return null;
  const data = { ...input };
  if (data.masteryLevel && data.masteryLevel !== word.masteryLevel) {
    data.proficiencyScore = DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL[data.masteryLevel];
  }
  return prisma.word.update({ where: { id, userId }, data, include: { meanings: true } });
}

export async function storeWord(userId: string, id: string | null, input: SaveWordFormData) {
  const { meanings, word, type, masteryLevel, tags, highlighted } = input;
  const data = { word: word.toLowerCase(), type, masteryLevel, tags, highlighted };
  if (id) {
    if (!(await prisma.word.findUnique({ where: { id, userId }, select: { id: true } }))) return null;
    return prisma.word.update({
      where: { id, userId },
      data: {
        ...data,
        proficiencyScore: DEFAULT_PROFICIENCY_SCORE_BY_MASTERY_LEVEL[data.masteryLevel],
        meanings: { deleteMany: {}, create: meanings },
      },
      include: { meanings: true },
    });
  }
  const scheduledAt = new Date();
  scheduledAt.setDate(scheduledAt.getDate() + 1);
  return prisma.word.create({
    data: {
      ...data, userId,
      meanings: { create: meanings },
      reviews: { create: { userId, intervalDays: 1, scheduledAt } },
    },
    include: { meanings: true },
  });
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
