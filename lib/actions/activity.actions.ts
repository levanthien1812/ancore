"use server";

import { activitiesDateRange, dailyActivities } from "@/lib/activities/history";
import { monthlyActivity } from "@/lib/dashboard/activity";
import { authenticationAction } from "./_helpers";

export type { ActivityItem } from "@/lib/activities/history";
export type { DailyActivity } from "@/lib/dashboard/activity";

export const getMonthlyActivity = async (year: number, month: number) =>
  authenticationAction((userId) => monthlyActivity(userId, year, month), []);

export const getDailyActivities = async (date: string) =>
  authenticationAction((userId) => dailyActivities(userId, date), []);

export const getActivitiesDateRange = async () =>
  authenticationAction((userId) => activitiesDateRange(userId), { firstDate: null });
