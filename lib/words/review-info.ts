import { prisma } from "@/db/prisma";
import type { WordReviewInfo } from "@/lib/constants/enums";

export async function readWordReview(userId: string, wordId: string) {
  const word = await prisma.word.findUnique({
    where: { id: wordId, userId },
  });

  if (!word) {
    return null;
  }

  const reviews = await prisma.wordReview.findMany({
    where: { wordId, userId, completedAt: { not: null } },
    orderBy: { scheduledAt: "asc" },
  });

  const info: WordReviewInfo = {
    nextReviewAt: null,
    nextReviewIn: null,
    overdueIn: null,
    lastReviewAt: word.lastReviewedAt,
    reviewedTimes: reviews.length,
    reviewHistory: reviews,
  };

  // 2. Get next review date from the earliest uncompleted session
  const nextScheduledReview = await prisma.wordReview.findFirst({
    where: { wordId, userId, completedAt: null }, // Look for uncompleted
    orderBy: { scheduledAt: "asc" }, // Get the earliest scheduled one
  });

  if (nextScheduledReview) {
    info.nextReviewAt = nextScheduledReview.scheduledAt;
    if (nextScheduledReview.scheduledAt) {
      const now = new Date();
      const diff = nextScheduledReview.scheduledAt.getTime() - now.getTime();
      const diffHours = diff / (1000 * 60 * 60);

      if (diffHours < 0) {
        info.nextReviewIn = null;
        info.overdueIn = Math.floor(Math.abs(diffHours));
      } else {
        info.nextReviewIn = Math.ceil(diffHours);
        info.overdueIn = null;
      }
    }
  }

  return info;
}
