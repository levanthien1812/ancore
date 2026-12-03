import { UserLevel } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { prisma } from "@/db/prisma";
import { getCachedUserSettings } from "@/lib/actions/_helpers";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { SAMPLE_TOPICS } from "@/lib/constants/enums";
import { monthlyActivity } from "@/lib/dashboard/activity";
import { dailyWord } from "@/lib/dashboard/daily-word";
import { saveOnboarding, setDailyWordEnabled } from "@/lib/dashboard/preferences";
import { bestDay, learnedWordsCount, learningStreak, notableWords, recentWords, weekComparison, wordCountsByPeriod, wordProgress, wordsAddedToday } from "@/lib/dashboard/words";
import { countByMastery } from "@/lib/review/queue";
import { onboardingFormSchema } from "@/lib/validators/user.validators";

export const OPTIONS = mobilePreflight;
const querySchema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("overview") }),
  z.object({ mode: z.literal("recent") }),
  z.object({ mode: z.literal("notable") }),
  z.object({ mode: z.literal("progress") }),
  z.object({ mode: z.literal("period"), period: z.enum(["day", "week", "month"]), quantity: z.coerce.number().int().min(2).max(12) }),
  z.object({ mode: z.literal("activity"), year: z.coerce.number().int().min(1900).max(9999),
    month: z.coerce.number().int().min(1).max(12) }),
  z.object({ mode: z.literal("daily-word") }),
]);
const actionSchema = z.discriminatedUnion("action", [
  onboardingFormSchema.extend({ action: z.literal("onboard"), level: z.enum(UserLevel), dailyGoal: z.number().int().min(5).max(2147483647) }),
  z.object({ action: z.literal("daily-word"), enabled: z.boolean() }),
]);

async function requireUser(request: Request) {
  const user = await getMobileUser(request);
  if (!user) rejectMobileRequest(401, "INVALID_SESSION");
  return user.id;
}

async function requireSettings(userId: string) {
  const settings = await getCachedUserSettings(userId);
  if (!settings) rejectMobileRequest(409, "DASHBOARD_SETTINGS_MISSING");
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
        const [profile, streak, learned, addedToday, mastery, week, best] = await Promise.all([
          prisma.user.findUnique({ where: { id: userId }, select: { name: true, onboarded: true } }),
          learningStreak(userId), learnedWordsCount(userId), wordsAddedToday(userId, settings),
          countByMastery(userId), weekComparison(userId), bestDay(userId),
        ]);
        if (!profile) rejectMobileRequest(401, "INVALID_SESSION");
        return {
          ...profile, streak, learned, addedToday, mastery, week, best,
          dailyNewWordsGoal: settings.dailyNewWordsGoal, wordOfTheDayEnabled: settings.wordOfTheDayEnabled,
          showIpa: settings.showIpaPronunciation,
          topics: profile.onboarded ? [] : SAMPLE_TOPICS,
        };
      }
      case "recent": return recentWords(userId);
      case "notable": return notableWords(userId);
      case "progress": return wordProgress(userId);
      case "period": return wordCountsByPeriod(userId, input.period, input.quantity);
      case "activity": return monthlyActivity(userId, input.year, input.month);
      case "daily-word": {
        const result = await dailyWord(userId, await requireSettings(userId));
        if (result.reason === "quota") rejectMobileRequest(429, "DASHBOARD_DAILY_WORD_QUOTA");
        if (result.reason === "unavailable") rejectMobileRequest(503, "DASHBOARD_DAILY_WORD_UNAVAILABLE");
        return result.word;
      }
    }
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireUser(request);
    const input = await readMobileInput(request, actionSchema);
    if (input.action === "onboard") {
      await saveOnboarding(userId, { level: input.level, topics: input.topics, dailyGoal: input.dailyGoal });
    } else {
      await requireSettings(userId);
      await setDailyWordEnabled(userId, input.enabled);
    }
    revalidatePath("/");
  });
}
