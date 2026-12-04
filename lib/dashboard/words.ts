import { prisma } from "@/db/prisma";
import type { Prisma, UserSettings } from "@prisma/client";
import { formatInTimeZone } from "date-fns-tz";
import { MasteryLevel } from "@/lib/constants/enums";
import { NOTABLE_WORDS_LIMIT } from "@/lib/constants/constant";
import { defaultWordsCountByMasteryLevel } from "@/lib/constants/initial-values";
import type { Period, WordsCountByPeriod } from "@/lib/type";
import { shuffleArray } from "@/lib/utils/shuffle-array";

/**
 * Calculates the user's learning streak based on the dates words were updated.
 * The streak is the number of consecutive days a user has added words, ending today or yesterday.
 * @param uniqueDays - A sorted array of unique dates when words were created.
 * @returns The length of the current learning streak.
 */
function calculateStreak(uniqueDays: { day: Date }[]): number {
  if (uniqueDays.length === 0) {
    return 0;
  }

  let streak = 0;
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  const yesterday = new Date(today);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);

  // The most recent day the user learned a word
  const mostRecentDay = new Date(uniqueDays[0].day);

  // If the most recent word wasn't added today or yesterday, the streak is broken.
  if (
    mostRecentDay.getTime() !== today.getTime() &&
    mostRecentDay.getTime() !== yesterday.getTime()
  ) {
    return 0;
  }

  // Start checking for consecutive days from the most recent entry
  const currentDate = mostRecentDay;
  for (const record of uniqueDays) {
    const recordDay = new Date(record.day);
    if (recordDay.getTime() === currentDate.getTime()) {
      streak++;
      currentDate.setUTCDate(currentDate.getUTCDate() - 1); // Move to the previous day
    } else {
      break; // The streak is broken
    }
  }

  return streak;
}

const getStartOfPeriod = (
  period: Period,
  givenDate?: Date,
  periodCount?: number,
) => {
  const count = periodCount || 1;
  const date = givenDate || new Date();
  if (count > 1) {
    switch (period) {
      case "day":
        date.setUTCDate(date.getUTCDate() - (count - 1));
        break;
      case "week":
        date.setUTCDate(date.getUTCDate() - (count - 1) * 7);
        break;
      case "month":
        date.setUTCMonth(date.getUTCMonth() - (count - 1));
        break;
    }
  }

  switch (period) {
    case "day":
      break;
    case "week":
      const dayOfWeek = date.getUTCDay();
      if (dayOfWeek === 0) {
        date.setUTCDate(date.getUTCDate() - 6);
      } else {
        date.setUTCDate(date.getUTCDate() - (dayOfWeek - 1));
      }
      break;
    case "month":
      date.setUTCDate(1);
      break;
  }
  return date;
};

export async function recentWords(userId: string) {
  return await prisma.word.findMany({
    where: { userId },
    take: 14,
    orderBy: {
      updatedAt: "desc",
    },
    include: {
      meanings: true,
    },
  });
}

export async function notableWords(userId: string) {
  const words = await prisma.word.findMany({
    where: {
      userId,
      masteryLevel: { notIn: [MasteryLevel.New] },
    },
    include: {
      meanings: true,
    },
    orderBy: [
      {
        reviews: {
          _count: "desc",
        },
      },
      {
        quizzes: {
          _count: "desc",
        },
      },
      { proficiencyScore: "asc" },
      { lastReviewedAt: "asc" },
    ],
    take: NOTABLE_WORDS_LIMIT * 2,
  });

  return shuffleArray(words).slice(0, NOTABLE_WORDS_LIMIT);
}

export async function learningStreak(userId: string) {
  const uniqueDays: { day: Date }[] = await prisma.$queryRaw`
    SELECT DISTINCT DATE_TRUNC('day', "updatedAt") as day
    FROM "Word"
    WHERE "userId" = ${userId}
    ORDER BY day DESC
  `;
  return calculateStreak(uniqueDays);
}

export async function wordCountsByPeriod(userId: string, period: Period, periodCount: number) {
  const startDate = getStartOfPeriod(period, undefined, periodCount);

  const wordsCount: {
    period_start: Date;
    masteryLevel: MasteryLevel;
    count: bigint;
  }[] = await prisma.$queryRaw`
  SELECT DATE_TRUNC(${period}, "updatedAt") as period_start, "masteryLevel", COUNT(*) as count
  FROM "Word"
  WHERE "userId" = ${userId} AND "updatedAt" >= ${startDate}
  GROUP BY period_start, "masteryLevel"
  ORDER BY period_start ASC
`;

  // 1. Create a map of results from the database for easy lookup
  const dbResultsMap = new Map<string, Record<string, number>>();
  for (const item of wordsCount) {
    const dateKey = new Date(item.period_start).toISOString().split("T")[0];
    if (!dbResultsMap.has(dateKey)) {
      dbResultsMap.set(dateKey, {});
    }
    dbResultsMap.get(dateKey)![item.masteryLevel] = Number(item.count);
  }

  // 2. Generate the full date range and merge with DB results
  const finalData: WordsCountByPeriod[] = [];

  for (let i = 0; i < periodCount; i++) {
    const today = new Date();
    const startOfPeriod = getStartOfPeriod(period, today, i + 1);
    const dateKey = startOfPeriod.toISOString().split("T")[0];
    const countsForDate = dbResultsMap.get(dateKey) || {};

    finalData.push({
      periodStart: startOfPeriod,
      ...defaultWordsCountByMasteryLevel,
      ...countsForDate,
    });
  }

  return finalData.reverse(); // Return in chronological order
}

export async function learnedWordsCount(userId: string) {
  const wordsCount = await prisma.word.count({
    where: {
      userId,
      masteryLevel: {
        in: [MasteryLevel.Familiar, MasteryLevel.Mastered],
      },
    },
  });

  return wordsCount;
}

export async function wordsThisWeek(userId: string) {
  const now = new Date();
  const startOfWeek = new Date(now);
  const dayOfWeek = now.getUTCDay(); // 0 = Sunday, 1 = Monday, etc.
  const daysToSubtract = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // To get Monday
  startOfWeek.setUTCDate(now.getUTCDate() - daysToSubtract);
  startOfWeek.setUTCHours(0, 0, 0, 0);

  const wordsCount = await prisma.word.count({
    where: {
      userId,
      createdAt: {
        gte: startOfWeek,
      },
    },
  });

  return wordsCount;
}

export async function wordsLastWeek(userId: string) {
  const now = new Date();
  const startOfLastWeek = new Date(now);
  const dayOfWeek = now.getUTCDay();
  const daysToSubtract = dayOfWeek === 0 ? 6 : dayOfWeek - 1; // To get Monday of current week
  startOfLastWeek.setUTCDate(now.getUTCDate() - daysToSubtract - 7); // Monday of last week
  startOfLastWeek.setUTCHours(0, 0, 0, 0);

  const endOfLastWeek = new Date(startOfLastWeek);
  endOfLastWeek.setUTCDate(startOfLastWeek.getUTCDate() + 6);
  endOfLastWeek.setUTCHours(23, 59, 59, 999);

  const wordsCount = await prisma.word.count({
    where: {
      userId,
      createdAt: {
        gte: startOfLastWeek,
        lte: endOfLastWeek,
      },
    },
  });

  return wordsCount;
}

export async function weekComparison(userId: string) {
  const [thisWeek, lastWeek] = await Promise.all([
    wordsThisWeek(userId),
    wordsLastWeek(userId),
  ]);
  if (thisWeek === null || lastWeek === null) {
    return {
      thisWeek: 0,
      lastWeek: 0,
      difference: 0,
      percentageChange: 0,
    };
  }

  const difference = thisWeek - lastWeek;
  const percentageChange =
    lastWeek > 0 ? (difference / lastWeek) * 100 : thisWeek > 0 ? 100 : 0;

  return {
    thisWeek,
    lastWeek,
    difference,
    percentageChange: Math.round(percentageChange * 100) / 100,
  };
}

export async function bestDay(userId: string) {
  // Get data for the last 30 days
  const thirtyDaysAgo = new Date();
  thirtyDaysAgo.setUTCDate(thirtyDaysAgo.getUTCDate() - 30);
  thirtyDaysAgo.setUTCHours(0, 0, 0, 0);

  const dailyCounts = await prisma.$queryRaw<{ date: Date; count: bigint }[]>`
  SELECT DATE_TRUNC('day', "createdAt") as date, COUNT(*) as count
  FROM "Word"
  WHERE "userId" = ${userId} AND "createdAt" >= ${thirtyDaysAgo}
  GROUP BY date
  ORDER BY count DESC
  LIMIT 1
`;

  if (dailyCounts.length === 0) {
    return null;
  }

  const bestDay = dailyCounts[0];
  return {
    date: bestDay.date,
    count: Number(bestDay.count),
  };
}

export async function wordsAddedToday(
  userId: string, settings: Pick<UserSettings, "timezone">, db: Prisma.TransactionClient = prisma, now = new Date(),
) {
  const userTimezone = settings.timezone || "UTC";
  const startOfTodayIso = formatInTimeZone(
    now,
    userTimezone,
    "yyyy-MM-dd'T'00:00:00XXX",
  );
  const startOfToday = new Date(startOfTodayIso);

  const count = await db.word.count({
    where: {
      userId,
      createdAt: {
        gte: startOfToday,
      },
    },
  });

  return count;
}

export async function wordProgress(userId: string) {
  const words = await prisma.word.findMany({
    where: { userId },
    select: {
      createdAt: true,
      updatedAt: true,
      masteryLevel: true,
    },
    orderBy: {
      createdAt: "asc",
    },
  });

  const dataMap = new Map<string, { added: number; mastered: number }>();
  let firstDate = new Date();
  firstDate.setUTCDate(firstDate.getUTCDate() - 365); // minimum 365 days

  if (words.length > 0 && words[0].createdAt < firstDate) {
    firstDate = new Date(words[0].createdAt);
  }

  const now = new Date();
  firstDate.setUTCHours(0, 0, 0, 0);

  const currentDate = new Date(firstDate);
  while (currentDate <= now) {
    const dateStr = currentDate.toISOString().split("T")[0];
    dataMap.set(dateStr, { added: 0, mastered: 0 });
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  words.forEach((w) => {
    const addedDateStr = w.createdAt.toISOString().split("T")[0];
    if (dataMap.has(addedDateStr)) {
      dataMap.get(addedDateStr)!.added += 1;
    }

    if (w.masteryLevel === MasteryLevel.Mastered) {
      const masteredDateStr = w.updatedAt.toISOString().split("T")[0];
      if (dataMap.has(masteredDateStr)) {
        dataMap.get(masteredDateStr)!.mastered += 1;
      }
    }
  });

  const result = [];
  let addedTotal = 0;
  let masteredTotal = 0;

  for (const [date, counts] of dataMap.entries()) {
    addedTotal += counts.added;
    masteredTotal += counts.mastered;
    result.push({
      date,
      addedDaily: counts.added,
      masteredDaily: counts.mastered,
      addedTotal,
      masteredTotal,
    });
  }

  // Only return up to the last 365 days
  return result.slice(-365);
}
