import type { Prisma } from "@prisma/client";
import { NotificationType } from "@/lib/constants/enums";
import { wordsAddedToday } from "@/lib/dashboard/words";

export async function createWordGoalNotification(db: Prisma.TransactionClient, userId: string, addedAt: Date) {
  const settings = await db.userSettings.findUnique({
    where: { userId }, select: { timezone: true, dailyNewWordsGoal: true },
  });
  if (!settings) return null;
  // A legacy invalid reminder timezone should not prevent saving vocabulary.
  const count = await wordsAddedToday(userId, settings, db, addedAt).catch((error) => {
    if (error instanceof RangeError) return null;
    throw error;
  });
  if (count !== settings.dailyNewWordsGoal) return null;

  return db.notification.create({
    data: {
      userId, type: NotificationType.DailyNewWordsGoal, title: "Daily Goal Reached!",
      message: `Congratulations! You've reached your daily goal of ${settings.dailyNewWordsGoal} words! 🎊`,
      actionUrl: "/words",
    },
  });
}
