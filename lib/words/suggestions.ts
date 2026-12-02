import { prisma } from "@/db/prisma";
import {
  ACADEMIC_VOCABULARY, BUSINESS_ENGLISH, DAILY_CONVERSATION, ESSENTIAL_COLLECTION,
  MOST_FREQUENT_VERBS, TECH_ENGLISH, TOEIC_600_PLUS, TRAVEL_ENGLISH,
} from "@/lib/collections/word-collections";

const collections = [
  ["Essential Collection", ESSENTIAL_COLLECTION],
  ["Most Frequent Verbs", MOST_FREQUENT_VERBS],
  ["Daily Conversation", DAILY_CONVERSATION],
  ["Business English", BUSINESS_ENGLISH],
  ["Travel English", TRAVEL_ENGLISH],
  ["Tech English", TECH_ENGLISH],
  ["Academic Vocabulary", ACADEMIC_VOCABULARY],
  ["TOEIC 600+", TOEIC_600_PLUS],
] as const;

export async function wordCollections(userId: string) {
  const [user, existingWords] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { level: true } }),
    prisma.word.findMany({ where: { userId }, select: { word: true } }),
  ]);
  const existing = new Set(existingWords.map(({ word }) => word));
  return {
    level: user.level,
    collections: collections.map(([name, collection]) => ({
      name, total: collection[user.level].length,
      words: collection[user.level].filter((word) => !existing.has(word)),
    })),
  };
}

