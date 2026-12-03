import { revalidatePath } from "next/cache";
import { ReviewPerformance } from "@prisma/client";
import { z } from "zod";

import { getCachedUserSettings } from "@/lib/actions/_helpers";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { MAXIMUM_WORDS_IN_REVIEW, MINIMUM_WORDS_IN_REVIEW } from "@/lib/constants/constant";
import { countDueWords } from "@/lib/review/queue";
import {
  finishMobileReview, readStudySessionDays, readStudySessions,
  recordMobileReview, resumeMobileReview, reviewPreferences, startMobileReview,
} from "@/lib/review/sessions";
import { calculateReviewStreak, readReviewStatistics } from "@/lib/review/statistics";
import { zonedDateRange } from "@/lib/utils/date-filter";

export const OPTIONS = mobilePreflight;

const id = z.string().min(1).max(100);
const ids = z.array(id).max(MAXIMUM_WORDS_IN_REVIEW);
const durationSeconds = z.number().int().min(0).max(2147483647);
const timezone = z.string().max(100).refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
const querySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("overview") }),
  z.object({ mode: z.literal("session"), sessionId: id, ids: z.string().max(2020).transform((value) =>
    value ? value.split(",") : []).pipe(ids) }),
  z.object({ mode: z.literal("history"), date: z.iso.date(), timezone, sessionId: id.optional() }),
  z.object({ mode: z.literal("month"), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), timezone }),
  z.object({ mode: z.literal("stats"), period: z.enum(["7_days", "1_month", "all_time"]) }),
]);
const inputSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), limit: z.number().int().min(MINIMUM_WORDS_IN_REVIEW).max(MAXIMUM_WORDS_IN_REVIEW) }),
  z.object({ action: z.literal("rate"), sessionId: id, wordId: id, performance: z.enum(ReviewPerformance), durationSeconds }),
  z.object({ action: z.literal("finish"), sessionId: id, durationSeconds }),
]);

async function requireUser(request: Request) {
  const user = await getMobileUser(request);
  if (!user) rejectMobileRequest(401, "INVALID_SESSION");
  return user.id;
}

async function requireSettings(userId: string) {
  const settings = await getCachedUserSettings(userId);
  if (!settings) rejectMobileRequest(409, "REVIEW_SETTINGS_MISSING");
  return settings;
}

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireUser(request);
    const query = querySchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!query.success) rejectMobileRequest(422, "INVALID_INPUT");
    const input = query.data;
    switch (input.mode) {
      case "overview": {
        const settings = await requireSettings(userId);
        const [counts, streak] = await Promise.all([
          countDueWords(userId, settings), calculateReviewStreak(userId),
        ]);
        return { ...counts, currentStreak: streak.currentStreak, preferences: reviewPreferences(settings) };
      }
      case "session": {
        const result = await resumeMobileReview(userId, input.sessionId, input.ids);
        if (!result.session) rejectMobileRequest(404, "REVIEW_SESSION_NOT_FOUND");
        return result;
      }
      case "history": {
        const date = new Date(`${input.date}T00:00:00Z`);
        const tomorrow = new Date(date);
        tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
        const range = zonedDateRange(input.date, tomorrow.toISOString().slice(0, 10), input.timezone);
        return readStudySessions(userId, date, input.sessionId, range);
      }
      case "month": {
        const [year, month] = input.month.split("-").map(Number);
        if (year < 100) rejectMobileRequest(422, "INVALID_INPUT");
        return readStudySessionDays(userId, year, month, input.timezone);
      }
      case "stats":
        return readReviewStatistics(userId, input.period);
    }
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireUser(request);
    const input = await readMobileInput(request, inputSchema);
    if (input.action === "start") return startMobileReview(userId, await requireSettings(userId), input.limit);
    if (input.action === "finish") {
      const session = await finishMobileReview(userId, input.sessionId, input.durationSeconds);
      if (!session) rejectMobileRequest(404, "REVIEW_SESSION_NOT_FOUND");
      revalidatePath("/review");
      return session;
    }
    const result = await recordMobileReview(
      userId, await requireSettings(userId), input.sessionId, input.wordId, input.performance, input.durationSeconds,
    );
    if (result.kind === "missing") rejectMobileRequest(404, "REVIEW_SESSION_NOT_FOUND");
    if (result.kind === "unavailable") rejectMobileRequest(409, "REVIEW_WORD_UNAVAILABLE");
    revalidatePath("/review");
    revalidatePath("/words");
    revalidatePath("/");
    return result.session;
  });
}
