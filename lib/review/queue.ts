import type { UserSettings } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { defaultWordsCountByMasteryLevel } from "@/lib/constants/initial-values";
import { getReviewPlan } from "@/lib/utils/distribution";
import { shuffleArray } from "@/lib/utils/shuffle-array";

export async function countByMastery(userId: string) {
  const wordsCount = await prisma.word.groupBy({
    by: ["masteryLevel"],
    where: {
      userId,
    },
    _count: {
      masteryLevel: true,
    },
  });

  return wordsCount.reduce(
    (acc, cur) => {
      acc[cur.masteryLevel] = cur._count.masteryLevel;
      return acc;
    },
    { ...defaultWordsCountByMasteryLevel },
  );
}

export async function selectReviewWords(userId: string, settings: UserSettings, limit: number) {
  const wordsByMasteryLevel = await countByMastery(userId);
  const distributions = getReviewPlan(
    settings.includeWordLevels,
    limit,
    wordsByMasteryLevel,
  );

  const reviewsResult = await Promise.all(
    distributions.map(async (dist) => {
      const reviews = await prisma.wordReview.groupBy({
        by: ["wordId"],
        where: {
          userId,
          scheduledAt: {
            lte: new Date(),
          },
          completedAt: null,
          word: {
            masteryLevel: dist.level,
          },
        },
        _min: {
          scheduledAt: true,
        },
        orderBy: {
          _min: {
            scheduledAt: "asc",
          },
        },
        take: dist.count,
      });
      return reviews;
    }),
  );

  const totalReviews = reviewsResult.flat();
  const uniqueWordIds = totalReviews.map((item) => item.wordId);
  if (uniqueWordIds.length === 0) {
    return [];
  }

  // 2. Fetch the actual word details for these unique wordIds
  const words = await prisma.word.findMany({
    where: {
      userId,
      id: {
        in: uniqueWordIds,
      },
    },
    include: { meanings: true },
  });
  // console.log(words.map((w) => ({ word: w.word, level: w.masteryLevel })));

  return shuffleArray(words);
}

export async function countDueWords(userId: string, settings: UserSettings) {
  const reviews = await prisma.wordReview.groupBy({
    by: ["wordId"],
    where: {
      userId,
      scheduledAt: {
        lte: new Date(), // Count all words due today or in the past
      },
      completedAt: null, // Exclude completed sessions
      word: {
        masteryLevel: {
          in: settings.includeWordLevels,
        },
      },
    },
    _min: {
      scheduledAt: true,
    },
  });

  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);

  let dueToday = 0;
  let dueInPast = 0;

  for (const item of reviews) {
    if (item._min.scheduledAt && item._min.scheduledAt < startOfToday) {
      dueInPast++;
    } else {
      dueToday++;
    }
  }

  return {
    dueToday,
    dueInPast,
  };
}
