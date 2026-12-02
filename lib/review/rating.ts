import type { Prisma, UserSettings } from "@prisma/client";
import { ReviewPerformance } from "@prisma/client";
import { MasteryLevel, SpacedRepetitionAlgorithm } from "@/lib/constants/enums";
import { DEFAULT_REVIEW_INTERVALS, REVIEW_PERFORMANCE_SCORE } from "@/lib/constants/constant";
import { clampTo100 } from "@/lib/utils/contrains";

export async function rateWord(
  tx: Prisma.TransactionClient, userId: string, settings: UserSettings, wordId: string,
  performance: ReviewPerformance, studySessionId?: string, requireDue = false,
) {
  // Serialize scheduling changes from web and mobile for this word.
  await tx.$queryRaw`SELECT id FROM "Word" WHERE id = ${wordId} AND "userId" = ${userId} FOR UPDATE`;
  const word = await tx.word.findUnique({ where: { id: wordId, userId } });
  if (!word) {
    return false;
  }

  const now = new Date();
  // Find the specific review session that is currently being completed (i.e., the pending one that was due)
  const currentPendingWordReview = await tx.wordReview.findFirst({
    where: {
      wordId,
      userId,
      completedAt: null,
      scheduledAt: { lte: now },
    },
    orderBy: { scheduledAt: "asc" }, // Get the earliest one that was due
    select: { id: true, intervalDays: true }, // Only need id and intervalDays from this one
  });

  if (requireDue && !currentPendingWordReview) return false;

  // --- Spaced Repetition Algorithm (Simplified) ---
  const isCustom =
    settings.reviewAlgorithm === SpacedRepetitionAlgorithm.Custom;

  const settingsIntervalMap = {
    [ReviewPerformance.Forgot]: settings.forgottenInterval,
    [ReviewPerformance.Hard]: settings.hardInterval,
    [ReviewPerformance.Medium]: settings.mediumInterval,
    [ReviewPerformance.Good]: settings.goodInterval,
    [ReviewPerformance.Easy]: settings.easyInterval,
  };

  const newInterval = Math.max(
    1,
    isCustom
      ? settingsIntervalMap[performance]
      : DEFAULT_REVIEW_INTERVALS[performance],
  );

  const newScheduledAt = new Date(now.getTime());
  newScheduledAt.setDate(newScheduledAt.getDate() + newInterval);

  const isPositiveResult =
    performance === ReviewPerformance.Good ||
    performance === ReviewPerformance.Easy;

  // --- Mastery Level Update Algorithm ---
  let newMasteryLevel = word.masteryLevel;
  switch (word.masteryLevel) {
    case MasteryLevel.New:
      if (isPositiveResult) {
        newMasteryLevel = MasteryLevel.Familiar;
      } else {
        newMasteryLevel = MasteryLevel.Learning;
      }
      break;
    case MasteryLevel.Learning:
      if (isPositiveResult) {
        newMasteryLevel = MasteryLevel.Familiar;
      }
      break;
    case MasteryLevel.Familiar:
      if (!isPositiveResult) {
        newMasteryLevel = MasteryLevel.Learning; // Demote
      } else {
        newMasteryLevel = MasteryLevel.Mastered;
      }
      break;
    case MasteryLevel.Mastered:
      if (!isPositiveResult) {
        newMasteryLevel = MasteryLevel.Familiar; // Demote if user struggles
      }
      break;
  }

  const newProficiencyScore = clampTo100(
    word.proficiencyScore + REVIEW_PERFORMANCE_SCORE[performance],
  );

  if (currentPendingWordReview) {
    await tx.wordReview.update({
      where: { id: currentPendingWordReview.id },
      data: {
        completedAt: now, performance, studySessionId,
        wordLevelBefore: word.masteryLevel, wordLevelAfter: newMasteryLevel,
      },
    });
  }
  await tx.wordReview.create({
    data: { wordId, userId, intervalDays: newInterval, scheduledAt: newScheduledAt },
  });
  await tx.word.update({
    where: { id: wordId, userId },
    data: { masteryLevel: newMasteryLevel, proficiencyScore: newProficiencyScore, lastReviewedAt: now, updatedAt: now },
  });
  return true;
}
