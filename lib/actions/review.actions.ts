"use server";

import { rateWord } from "@/lib/review/rating";
import { readWordReview } from "@/lib/words/review-info";
import { prisma } from "@/db/prisma";
import {
  ReviewFrequency,
  DayOfWeek,
} from "../constants/enums";
import { readStudySessionDays, readStudySessions } from "@/lib/review/sessions";
import type { ReviewPeriod } from "../utils/date-helpers";
import { calculateReviewStreak, readReviewStatistics } from "@/lib/review/statistics";
import { formatInTimeZone } from "date-fns-tz";
import { revalidatePath } from "next/cache";
import { authenticationAction, settingsAction } from "./_helpers";
import { ReviewPerformance } from "@prisma/client";
import { remindReviewSessionsTemplate } from "../email-templates/remind-review-sessions";
import { parseTimeToMinutes } from "../utils/time-convert";
import { resend } from "../resend";

export const updateWordReview = async (
  wordId: string,
  performance: ReviewPerformance,
  studySessionId?: string,
) =>
  settingsAction(async (userId, settings) => {
    const success = await prisma.$transaction(async (tx) => {
      if (studySessionId && !(await tx.studySession.findUnique({
        where: { id: studySessionId, userId }, select: { id: true },
      }))) return false;
      return rateWord(tx, userId, settings, wordId, performance, studySessionId, !!studySessionId);
    });
    if (!success) throw new Error("Word not available for this review session.");
  });

export const startStudySession = async () =>
  authenticationAction(async (userId) => {
    const session = await prisma.studySession.create({
      data: {
        userId,
        completedAt: null,
        durationSeconds: 0,
      },
    });
    return session.id;
  });

export const updateReviewSession = async (
  studySessionId: string,
  summary: {
    durationSeconds: number;
    wordsReviewedCount?: number;
  },
) =>
  authenticationAction(async (userId) => {
    const session = await prisma.studySession.update({
      where: { id: studySessionId, userId },
      data: {
        ...summary,
        completedAt: new Date(),
      },
      include: {
        reviews: {
          include: {
            word: {
              include: {
                meanings: true,
              },
            },
          },
        },
      },
    });

    revalidatePath("/review");
    return session;
  });

export const getStudySessions = async (date: Date, sessionId?: string) =>
  authenticationAction((userId) => readStudySessions(userId, date, sessionId));

export const getStudySessionsByMonth = async (year: number, month: number) =>
  authenticationAction((userId) => readStudySessionDays(userId, year, month));

export const getReviewInfo = async (wordId: string) =>
  authenticationAction((userId) => readWordReview(userId, wordId));

export const getCurrentReviewStreak = async () =>
  authenticationAction(async (userId) => (await calculateReviewStreak(userId)).currentStreak, 0);

export type { ReviewStatistics } from "@/lib/review/statistics";

export const getReviewStatistics = async (period: ReviewPeriod) =>
  authenticationAction((userId) => readReviewStatistics(userId, period));

/**
 * System-level action to send daily review reminders based on user settings.
 * This checks frequency, active review days, and pending word counts.
 */
export const sendEmailRemindReviewSessions = async () => {
  const usersToRemind = await prisma.user.findMany({
    where: {
      settings: {
        dailyReminderEnabled: true,
      },
    },
    include: {
      settings: true,
    },
  });

  const now = new Date();

  const emailResults = [];

  for (const user of usersToRemind) {
    const settings = user.settings;
    if (!settings || !settings.reviewReminderTime) continue;

    // Convert current time to user's timezone
    const userTimezone = settings.timezone || "UTC";
    const nowInUserTz = formatInTimeZone(now, userTimezone, "HH:mm");
    const [hours, minutes] = nowInUserTz.split(":").map(Number);
    const nowMinutes = hours * 60 + minutes;

    const userMinutes = parseTimeToMinutes(settings.reviewReminderTime);
    const diff = nowMinutes - userMinutes;

    // Helpful for production debugging - show timezone context
    console.log(
      `Checking reminder for ${user.email} (${userTimezone}): LocalMinutes=${nowMinutes}, ReminderTime=${userMinutes}, Diff=${diff}`,
    );

    if (
      diff < 0 ||
      diff >=
        (process.env.REVIEW_REMINDER_INTERVAL_MINUTES
          ? parseInt(process.env.REVIEW_REMINDER_INTERVAL_MINUTES)
          : 10)
    )
      continue;

    // Check if they already have a completed study session today in their timezone
    const startOfTodayIso = formatInTimeZone(
      now,
      userTimezone,
      "yyyy-MM-dd'T'00:00:00XXX",
    );
    const startOfToday = new Date(startOfTodayIso);

    const hasStudiedToday = await prisma.studySession.findFirst({
      where: {
        userId: user.id,
        completedAt: {
          gte: startOfToday,
        },
      },
    });

    if (hasStudiedToday) {
      console.log(
        `User ${user.email} already studied today. Skipping reminder.`,
      );
      continue;
    }

    // Now check the day in the user's timezone
    const todayNameInUserTz = formatInTimeZone(
      now,
      userTimezone,
      "EEEE",
    ) as DayOfWeek;
    const daysSinceEpochInUserTz = Math.floor(
      new Date(formatInTimeZone(now, userTimezone, "yyyy-MM-dd")).getTime() /
        (1000 * 60 * 60 * 24),
    );

    let isScheduledDay = false;

    // 1. Identify if today matches the user's frequency preference
    if (settings.reviewFrequency === ReviewFrequency.Daily) {
      isScheduledDay = true;
    } else if (settings.reviewFrequency === ReviewFrequency.Custom) {
      isScheduledDay = settings.reviewDays.includes(todayNameInUserTz);
    } else if (settings.reviewFrequency === ReviewFrequency.Every2Days) {
      isScheduledDay = daysSinceEpochInUserTz % 2 === 0;
    }

    if (isScheduledDay) {
      // 2. Only remind if they actually have words due for review
      const dueCount = await prisma.wordReview.count({
        where: {
          userId: user.id,
          scheduledAt: { lte: now },
          completedAt: null,
          word: {
            masteryLevel: { in: settings.includeWordLevels },
          },
        },
      });

      if (!process.env.RESEND_FROM_EMAIL) {
        console.error(
          "CRITICAL: RESEND_FROM_EMAIL is not defined in production environment variables.",
        );
        continue;
      }

      if (dueCount > 0) {
        try {
          const { data, error } = await resend.emails.send({
            from: `Ancore <${process.env.RESEND_FROM_EMAIL}>`, // Replace with your verified domain in production
            to: user.email,
            subject: `Time to review: ${dueCount} words are due!`,
            html: remindReviewSessionsTemplate({
              dueCount,
              userName: user.name || "Learner",
            }),
          });

          if (error) {
            // This will show you exactly why Resend is rejecting the request in your sessions
            console.error(`Resend API error for ${user.email}:`, error);
          } else if (data) {
            emailResults.push({
              userId: user.id,
              status: "sent",
              messageId: data.id,
            });
          }
        } catch (err) {
          console.error(
            `Network error sending reminder to ${user.email}:`,
            err,
          );
        }
      }
    }
  }

  return { success: true, remindersSent: emailResults.length };
};
