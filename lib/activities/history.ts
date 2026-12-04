import { prisma } from "@/db/prisma";
import { format, startOfDay, endOfDay, addDays } from "date-fns";
import { formatInTimeZone } from "date-fns-tz";
import { zonedDateRange } from "@/lib/utils/date-filter";

export interface ActivityItem {
  id: string;
  type: "word_added" | "review_session" | "quiz" | "conversation";
  title: string;
  description: string;
  descriptionWords?: string[];
  createdAt: string;
  metadata: Record<string, unknown>;
}

export async function dailyActivities(userId: string, date: string, timezone?: string) {
  const [year, month, day] = date.split("-").map(Number);
  const selected = new Date(year, month - 1, day);
  const { gte: start, lte: end } = timezone
    ? zonedDateRange(date, format(addDays(selected, 1), "yyyy-MM-dd"), timezone)
    : { gte: startOfDay(selected), lte: endOfDay(selected) };

  // 1. Words added
  const words = await prisma.word.findMany({
    where: {
      userId,
      createdAt: { gte: start, lte: end },
    },
    include: {
      meanings: { take: 1, select: { definition: true, partOfSpeech: true } },
    },
  });

  const wordItems: ActivityItem[] = words.map((word) => ({
    id: word.id,
    type: "word_added",
    title: word.word,
    description: (word.meanings[0]?.definition ?? "").slice(0, 80),
    createdAt: word.createdAt.toISOString(),
    metadata: {
      word: word.word,
      masteryLevel: word.masteryLevel,
      type: word.type,
      partOfSpeech: word.meanings[0]?.partOfSpeech ?? null,
    },
  }));

  // 2. Review sessions
  const sessions = await prisma.studySession.findMany({
    where: {
      userId,
      completedAt: { gte: start, lte: end },
    },
    include: {
      reviews: {
        select: { word: true, wordLevelBefore: true, wordLevelAfter: true },
      },
    },
  });

  const sessionItems: ActivityItem[] = sessions.map((session) => ({
    id: session.id,
    type: "review_session",
    title: "Review Session",
    description: "Reviewed:",
    descriptionWords: session.reviews.map((review) => review.word.word),
    createdAt: (session.completedAt ?? new Date()).toISOString(),
    metadata: {
      durationSeconds: session.durationSeconds,
      wordsReviewedCount: session.wordsReviewedCount,
    },
  }));

  // 3. Quizzes
  const quizzes = await prisma.quiz.findMany({
    where: {
      userId,
      completedAt: { gte: start, lte: end },
    },
  });

  const quizItems: ActivityItem[] = await Promise.all(
    quizzes.map(async (quiz) => {
      const quizAnswers = await prisma.quizAnswer.findMany({
        where: { quizId: quiz.id },
        select: {
          quizQuestion: {
            select: {
              words: true,
            },
          },
        },
      });

      return {
        id: quiz.id,
        type: "quiz" as const,
        title: "Quiz",
        description: `Scored ${quiz.correctAnswers}/${quiz.totalQuestions} questions:`,
        descriptionWords: quizAnswers.flatMap((answer) =>
          answer.quizQuestion.words.map((word) => word.word),
        ),
        createdAt: (quiz.completedAt ?? quiz.createdAt).toISOString(),
        metadata: {
          correctAnswers: quiz.correctAnswers,
          totalQuestions: quiz.totalQuestions,
          durationSeconds: quiz.durationSeconds,
          status: quiz.status,
        },
      };
    }),
  );

  // 4. Conversations
  const talks = await prisma.talkSession.findMany({
    where: {
      userId,
      OR: [
        { createdAt: { gte: start, lte: end } },
        { messages: { some: { createdAt: { gte: start, lte: end } } } },
      ],
    },
    include: {
      messages: {
        where: { createdAt: { gte: start, lte: end } },
        orderBy: { createdAt: "desc" },
        take: 1,
      },
    },
  });

  const talkItems: ActivityItem[] = talks.map((session) => {
    const isNew = session.createdAt >= start && session.createdAt <= end;
    const latestMsgDate = session.messages[0]?.createdAt;
    const activityTime = isNew
      ? session.createdAt
      : (latestMsgDate ?? session.createdAt);

    return {
      id: session.id,
      type: "conversation",
      title: session.title || "Conversation",
      description: isNew
        ? "Started a new conversation"
        : "Continued conversation",
      createdAt: activityTime.toISOString(),
      metadata: {
        title: session.title,
        isNew,
      },
    };
  });

  // Combine and sort by createdAt ascending
  const all = [...wordItems, ...sessionItems, ...quizItems, ...talkItems];
  all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  return all;
}

export async function activitiesDateRange(userId: string, timezone?: string) {
  const [firstWord, firstSession, firstQuiz, firstTalk] = await Promise.all(
    [
      prisma.word.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
      prisma.studySession.findFirst({
        where: { userId, completedAt: { not: null } },
        orderBy: { completedAt: "asc" },
        select: { completedAt: true },
      }),
      prisma.quiz.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
      prisma.talkSession.findFirst({
        where: { userId },
        orderBy: { createdAt: "asc" },
        select: { createdAt: true },
      }),
    ],
  );

  const dates = [
    firstWord?.createdAt,
    firstSession?.completedAt,
    firstQuiz?.createdAt,
    firstTalk?.createdAt,
  ].filter((d): d is Date => d != null);

  if (dates.length === 0) return { firstDate: null };

  const earliest = dates.reduce((a, b) => (a < b ? a : b));
  return { firstDate: timezone ? formatInTimeZone(earliest, timezone, "yyyy-MM-dd") : format(earliest, "yyyy-MM-dd") };
}
