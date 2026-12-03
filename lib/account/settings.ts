import type { UserSettings } from "@prisma/client";
import { z } from "zod";

import { prisma } from "@/db/prisma";
import { INITIAL_USER_SETTINGS } from "@/lib/constants/initial-values";
import { DEFAULT_REVIEW_INTERVALS } from "@/lib/constants/constant";
import { userSettingsSchema } from "@/lib/validators/user.validators";

export const defaultIntervals = {
  forgottenInterval: DEFAULT_REVIEW_INTERVALS.Forgot,
  hardInterval: DEFAULT_REVIEW_INTERVALS.Hard,
  mediumInterval: DEFAULT_REVIEW_INTERVALS.Medium,
  goodInterval: DEFAULT_REVIEW_INTERVALS.Good,
  easyInterval: DEFAULT_REVIEW_INTERVALS.Easy,
};

function clockTime(value: string | null, fallback: string) {
  if (!value) return fallback;
  const legacy = /^(\d{1,2}):(\d{2})\s+(AM|PM)$/i.exec(value);
  if (!legacy) return value.padStart(5, "0");
  const [, hours, minutes, period] = legacy;
  const hour = (Number(hours) % 12) + (period.toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${minutes}`;
}

function preferences(record: Omit<UserSettings, "id" | "userId">) {
  return {
    ...record,
    ...(record.reviewAlgorithm === "Default" ? defaultIntervals : {}),
    reviewReminderTime: clockTime(record.reviewReminderTime, INITIAL_USER_SETTINGS.reviewReminderTime ?? "22:00"),
    notificationTime: clockTime(record.notificationTime, INITIAL_USER_SETTINGS.notificationTime),
  };
}

export async function getAccountSettings(userId: string) {
  const record = await prisma.userSettings.findUnique({ where: { userId } });
  if (!record) return preferences({ ...INITIAL_USER_SETTINGS, ...defaultIntervals });
  const { id: _id, userId: _userId, ...settings } = record;
  void _id;
  void _userId;
  return preferences(settings);
}

export async function updateAccountSettings(userId: string, input: z.infer<typeof userSettingsSchema>) {
  const data = input.reviewAlgorithm === "Default" ? { ...input, ...defaultIntervals } : input;
  const { id: _id, userId: _userId, ...settings } = await prisma.userSettings.upsert({
    where: { userId }, update: data, create: { userId, ...data },
  });
  void _id;
  void _userId;
  return preferences(settings);
}
