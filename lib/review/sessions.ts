import type { Prisma, ReviewPerformance, UserSettings } from "@prisma/client";
import { format } from "date-fns";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

import { prisma } from "@/db/prisma";
import { MAXIMUM_WORDS_IN_REVIEW, MINIMUM_WORDS_IN_REVIEW } from "@/lib/constants/constant";
import { dateFilter } from "@/lib/utils/date-filter";
import { selectReviewWords } from "./queue";
import { rateWord } from "./rating";

const include = {
  reviews: { include: { word: { include: { meanings: true } } }, orderBy: { completedAt: "asc" } },
} satisfies Prisma.StudySessionInclude;

export function reviewPreferences(settings: UserSettings) {
  return {
    defaultSize: settings.wordsPerReview,
    minSize: MINIMUM_WORDS_IN_REVIEW,
    maxSize: MAXIMUM_WORDS_IN_REVIEW,
    repeatForgotten: settings.autoRepeatForgottenWords,
    revealFamiliar: settings.showDetailsForFamiliarWords,
    autoPlay: settings.autoPlayPronunciation,
    showIpa: settings.showIpaPronunciation,
  };
}

export function startStudySession(userId: string) {
  return prisma.studySession.create({
    data: { userId, completedAt: null, durationSeconds: 0, wordsReviewedCount: 0 },
    include,
  });
}

export function readStudySessions(
  userId: string, date: Date, sessionId?: string, range = dateFilter(date),
) {
  return prisma.studySession.findMany({
    where: { userId, ...(sessionId ? { id: sessionId, completedAt: { not: null } } : { completedAt: range }) },
    include,
  });
}

export function localReviewRange(start: string, next: string, timezone: string) {
  return {
    gte: fromZonedTime(`${start}T00:00:00`, timezone),
    lte: new Date(fromZonedTime(`${next}T00:00:00`, timezone).getTime() - 1),
  };
}

export async function readStudySessionDays(userId: string, year: number, month: number, timezone?: string) {
  const first = new Date(Date.UTC(year, month - 1, 1));
  const next = new Date(Date.UTC(year, month, 1));
  const completedAt = timezone
    ? localReviewRange(first.toISOString().slice(0, 10), next.toISOString().slice(0, 10), timezone)
    : { gte: first, lte: new Date(next.getTime() - 1) };
  const sessions = await prisma.studySession.findMany({ where: { userId, completedAt }, select: { completedAt: true } });
  return [...new Set(sessions.flatMap(({ completedAt }) => completedAt
    ? [timezone ? formatInTimeZone(completedAt, timezone, "yyyy-MM-dd") : format(completedAt, "yyyy-MM-dd")]
    : []))];
}

export async function startMobileReview(userId: string, settings: UserSettings, limit: number) {
  const words = await selectReviewWords(userId, settings, limit);
  const session = words.length ? await startStudySession(userId) : null;
  return { session, words, preferences: reviewPreferences(settings) };
}

export async function resumeMobileReview(userId: string, sessionId: string, ids: string[]) {
  const [session, words] = await Promise.all([
    prisma.studySession.findUnique({ where: { id: sessionId, userId }, include }),
    prisma.word.findMany({ where: { userId, id: { in: ids } }, include: { meanings: true } }),
  ]);
  const byId = new Map(words.map((word) => [word.id, word]));
  return { session, words: ids.flatMap((id) => { const word = byId.get(id); return word ? [word] : []; }) };
}

async function lockSession(tx: Prisma.TransactionClient, id: string, userId: string) {
  await tx.$queryRaw`SELECT id FROM "StudySession" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  return tx.studySession.findUnique({ where: { id, userId }, include });
}

export function recordMobileReview(
  userId: string, settings: UserSettings, sessionId: string, wordId: string,
  performance: ReviewPerformance, durationSeconds: number,
) {
  return prisma.$transaction(async (tx) => {
    const session = await lockSession(tx, sessionId, userId);
    if (!session) return { kind: "missing" } as const;
    // This unique logical operation can be replayed after a lost response.
    if (session.reviews.some((review) => review.wordId === wordId && review.performance !== null)) {
      return { kind: "ok", session } as const;
    }
    const reviewedWords = new Set(session.reviews.filter(({ performance }) => performance).map(({ wordId }) => wordId));
    if (reviewedWords.size >= MAXIMUM_WORDS_IN_REVIEW ||
        !(await rateWord(tx, userId, settings, wordId, performance, sessionId, true))) {
      return { kind: "unavailable" } as const;
    }
    return {
      kind: "ok",
      session: await tx.studySession.update({
        where: { id: sessionId, userId },
        data: {
          completedAt: new Date(),
          durationSeconds: Math.max(session.durationSeconds, durationSeconds),
          wordsReviewedCount: reviewedWords.size + 1,
        },
        include,
      }),
    } as const;
  });
}

export function finishMobileReview(userId: string, id: string, durationSeconds: number) {
  return prisma.$transaction(async (tx) => {
    const session = await lockSession(tx, id, userId);
    if (!session || !session.completedAt || session.durationSeconds >= durationSeconds) return session;
    return tx.studySession.update({ where: { id, userId }, data: { durationSeconds, completedAt: new Date() }, include });
  });
}
