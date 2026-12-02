import { prisma } from "@/db/prisma";
import { ReviewPerformance } from "@prisma/client";
import { startOfDay, subDays, addDays, format, differenceInCalendarDays } from "date-fns";
import { getPeriodDateRange, type ReviewPeriod } from "@/lib/utils/date-helpers";

export async function calculateReviewStreak(
  userId: string,
): Promise<{ currentStreak: number; bestStreak: number }> {
  const reviewDays: { day: Date }[] = await prisma.$queryRaw`
    SELECT DISTINCT DATE_TRUNC('day', "completedAt") as day
    FROM "StudySession"
    WHERE "userId" = ${userId} AND "completedAt" IS NOT NULL
    ORDER BY day DESC
  `;

  if (reviewDays.length === 0) {
    return { currentStreak: 0, bestStreak: 0 };
  }

  let currentStreak = 0;
  let bestStreak = 0;
  let tempCurrentStreak = 0;
  let tempBestStreak = 0;

  const today = startOfDay(new Date());
  const yesterday = startOfDay(subDays(new Date(), 1));

  // Calculate current streak
  if (startOfDay(new Date(reviewDays[0].day)).getTime() === today.getTime()) {
    tempCurrentStreak = 1;
    let expectedDay = yesterday;
    for (let i = 1; i < reviewDays.length; i++) {
      const currentReviewDay = startOfDay(new Date(reviewDays[i].day));
      if (currentReviewDay.getTime() === expectedDay.getTime()) {
        tempCurrentStreak++;
        expectedDay = startOfDay(subDays(expectedDay, 1));
      } else if (currentReviewDay.getTime() < expectedDay.getTime()) {
        // Gap found, current streak ends
        break;
      }
    }
    currentStreak = tempCurrentStreak;
  } else if (
    startOfDay(new Date(reviewDays[0].day)).getTime() === yesterday.getTime()
  ) {
    tempCurrentStreak = 1;
    let expectedDay = startOfDay(subDays(yesterday, 1));
    for (let i = 1; i < reviewDays.length; i++) {
      const currentReviewDay = startOfDay(new Date(reviewDays[i].day));
      if (currentReviewDay.getTime() === expectedDay.getTime()) {
        tempCurrentStreak++;
        expectedDay = startOfDay(subDays(expectedDay, 1));
      } else if (currentReviewDay.getTime() < expectedDay.getTime()) {
        // Gap found, current streak ends
        break;
      }
    }
    currentStreak = tempCurrentStreak;
  }
  // If reviewDays[0] is neither today nor yesterday, currentStreak remains 0

  // Calculate best streak
  let currentRunningStreak = 0;
  let prevDay: Date | null = null;

  // Iterate through reviewDays (already sorted DESC)
  for (const record of reviewDays) {
    const currentDay = startOfDay(new Date(record.day));
    if (prevDay === null) {
      currentRunningStreak = 1;
    } else {
      const diff = prevDay.getTime() - currentDay.getTime(); // prevDay is more recent
      const daysDiff = Math.round(diff / (1000 * 60 * 60 * 24));

      if (daysDiff === 1) {
        // Consecutive day
        currentRunningStreak++;
      } else if (daysDiff > 1) {
        // Gap found
        currentRunningStreak = 1;
      }
      // If daysDiff is 0, it's the same day, currentRunningStreak remains unchanged
    }
    tempBestStreak = Math.max(tempBestStreak, currentRunningStreak);
    prevDay = currentDay;
  }
  bestStreak = tempBestStreak;

  return { currentStreak, bestStreak };
}

// Helper to process review sessions and extract metrics
interface ReviewMetrics {
  totalWordsReviewed: number;
  totalStudyTimeSeconds: number;
  performanceCounts: Record<ReviewPerformance, number>;
}

function calculatePerformanceMetrics(
  sessions: {
    durationSeconds: number;
    reviews: { performance: ReviewPerformance | null }[];
  }[],
): ReviewMetrics {
  let totalWordsReviewed = 0;
  let totalStudyTimeSeconds = 0;
  const performanceCounts: Record<ReviewPerformance, number> = {
    Forgot: 0,
    Hard: 0,
    Medium: 0,
    Good: 0,
    Easy: 0,
  } as Record<ReviewPerformance, number>;

  for (const session of sessions) {
    totalStudyTimeSeconds += session.durationSeconds;
    for (const review of session.reviews) {
      if (review.performance) {
        totalWordsReviewed++;
        performanceCounts[review.performance]++;
      }
    }
  }

  return { totalWordsReviewed, totalStudyTimeSeconds, performanceCounts };
}

export interface ReviewStatistics {
  totalWordsReviewed: number;
  totalStudyTimeSeconds: number;
  accuracyPercentage: number;
  wordsPerDay: number;
  currentReviewStreak: number;
  bestReviewStreak: number;
  periodComparison: {
    previousTotalWordsReviewed: number;
    previousTotalStudyTimeSeconds: number;
    previousAccuracyPercentage: number;
    wordsReviewedChangePercentage: number;
    studyTimeChangeAmount: number;
    accuracyChangePercentage: number;
  } | null;
  dailyPerformanceTrend: Array<{
    date: string;
    totalWords: number;
    goodEasyPercentage: number;
  }>;
  performanceCounts: Record<ReviewPerformance, number>;
}

export async function readReviewStatistics(userId: string, period: ReviewPeriod) {
  const {
    currentPeriodStart,
    currentPeriodEnd,
    previousPeriodStart,
    previousPeriodEnd,
  } = getPeriodDateRange(period);

  // Fetch current period sessions
  const currentSessions = await prisma.studySession.findMany({
    where: {
      userId,
      completedAt: {
        gte: currentPeriodStart,
        lte: currentPeriodEnd,
      },
    },
    select: {
      durationSeconds: true,
      completedAt: true,
      reviews: {
        select: { performance: true },
      },
    },
    orderBy: {
      completedAt: "asc", // For daily trend
    },
  });

  const currentMetrics = calculatePerformanceMetrics(currentSessions);

  // Calculate accuracy percentage
  const totalWordsInCurrentPeriod = currentMetrics.totalWordsReviewed;
  let accuracyPercentage = 0;
  if (totalWordsInCurrentPeriod > 0) {
    const goodEasyWords =
      currentMetrics.performanceCounts[ReviewPerformance.Good] +
      currentMetrics.performanceCounts[ReviewPerformance.Easy];
    accuracyPercentage = (goodEasyWords / totalWordsInCurrentPeriod) * 100;
  }

  // Calculate words per day
  let wordsPerDay = 0;
  if (period !== "all_time" && totalWordsInCurrentPeriod > 0) {
    // Use date-fns to get actual calendar days difference
    const diffDays = Math.max(
      1,
      differenceInCalendarDays(currentPeriodEnd, currentPeriodStart),
    );
    wordsPerDay = totalWordsInCurrentPeriod / diffDays;
  } else if (period === "all_time" && totalWordsInCurrentPeriod > 0) {
    const firstReview = await prisma.studySession.findFirst({
      where: { userId, completedAt: { not: null } },
      orderBy: { completedAt: "asc" },
      select: { completedAt: true },
    });
    if (firstReview && firstReview.completedAt) {
      const diffDays = differenceInCalendarDays(
        currentPeriodEnd,
        firstReview.completedAt,
      );
      if (diffDays > 0) wordsPerDay = totalWordsInCurrentPeriod / diffDays;
    }
  }

  // Fetch previous period sessions for comparison
  let previousMetrics: ReviewMetrics | null = null;
  if (previousPeriodStart && previousPeriodEnd) {
    const previousSessions = await prisma.studySession.findMany({
      where: {
        userId,
        completedAt: {
          gte: previousPeriodStart,
          lte: previousPeriodEnd,
        },
      },
      select: {
        durationSeconds: true,
        reviews: {
          select: { performance: true },
        },
      },
    });
    previousMetrics = calculatePerformanceMetrics(previousSessions);
  }

  const wordsReviewedChangePercentage = previousMetrics?.totalWordsReviewed
    ? ((currentMetrics.totalWordsReviewed -
        previousMetrics.totalWordsReviewed) /
        previousMetrics.totalWordsReviewed) *
      100
    : currentMetrics.totalWordsReviewed > 0
      ? 100
      : 0; // If previous was 0 and current > 0, 100% increase

  const studyTimeChangeAmount =
    currentMetrics.totalStudyTimeSeconds -
    (previousMetrics?.totalStudyTimeSeconds || 0);

  let previousAccuracyPercentage = 0;
  if (previousMetrics && previousMetrics.totalWordsReviewed > 0) {
    const prevGoodEasyWords =
      previousMetrics.performanceCounts[ReviewPerformance.Good] +
      previousMetrics.performanceCounts[ReviewPerformance.Easy];
    previousAccuracyPercentage =
      (prevGoodEasyWords / previousMetrics.totalWordsReviewed) * 100;
  }

  const accuracyChangePercentage =
    previousAccuracyPercentage > 0
      ? ((accuracyPercentage - previousAccuracyPercentage) /
          previousAccuracyPercentage) *
        100
      : accuracyPercentage > 0
        ? 100
        : 0;

  // Calculate review streak
  const { currentStreak, bestStreak } = await calculateReviewStreak(userId);

  // Calculate daily performance trend
  const dailyPerformanceTrend: Array<{
    date: string;
    totalWords: number;
    goodEasyPercentage: number;
  }> = [];
  const dailyDataMap = new Map<
    string,
    { totalWords: number; goodEasyWords: number }
  >();

  for (const session of currentSessions) {
    const dateKey = format(
      startOfDay(session.completedAt || new Date()),
      "dd/MM",
    );
    if (!dailyDataMap.has(dateKey)) {
      dailyDataMap.set(dateKey, { totalWords: 0, goodEasyWords: 0 });
    }
    const dailyStats = dailyDataMap.get(dateKey)!;
    for (const review of session.reviews) {
      if (review.performance) {
        dailyStats.totalWords++;
        if (
          review.performance === ReviewPerformance.Good ||
          review.performance === ReviewPerformance.Easy
        ) {
          dailyStats.goodEasyWords++;
        }
      }
    }
  }

  // Populate dailyPerformanceTrend, ensuring all days in the period are represented
  const today = startOfDay(new Date());
  let tempDate = startOfDay(subDays(today, 6)); // Start 6 days before today to get a 7-day window

  while (tempDate.getTime() <= today.getTime()) {
    const dateKey = format(tempDate, "dd/MM");
    const stats = dailyDataMap.get(dateKey);
    let goodEasyPercentage = 0;
    if (stats && stats.totalWords > 0) {
      goodEasyPercentage = (stats.goodEasyWords / stats.totalWords) * 100;
    }
    dailyPerformanceTrend.push({
      date: dateKey,
      totalWords: stats?.totalWords || 0,
      goodEasyPercentage: parseFloat(goodEasyPercentage.toFixed(2)),
    });
    tempDate = addDays(tempDate, 1);
  }

  return {
    totalWordsReviewed: currentMetrics.totalWordsReviewed,
    totalStudyTimeSeconds: currentMetrics.totalStudyTimeSeconds,
    accuracyPercentage: parseFloat(accuracyPercentage.toFixed(2)),
    wordsPerDay: parseFloat(wordsPerDay.toFixed(2)),
    currentReviewStreak: currentStreak,
    bestReviewStreak: bestStreak,
    periodComparison:
      period === "all_time"
        ? null
        : {
            previousTotalWordsReviewed:
              previousMetrics?.totalWordsReviewed || 0,
            previousTotalStudyTimeSeconds:
              previousMetrics?.totalStudyTimeSeconds || 0,
            previousAccuracyPercentage: Math.round(
              previousAccuracyPercentage,
            ),
            wordsReviewedChangePercentage: Math.round(
              wordsReviewedChangePercentage,
            ),
            studyTimeChangeAmount: Math.round(studyTimeChangeAmount),
            accuracyChangePercentage: Math.round(accuracyChangePercentage),
          },
    dailyPerformanceTrend,
    performanceCounts: currentMetrics.performanceCounts,
  };
}
