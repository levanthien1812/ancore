"use server";

import { prisma } from "@/db/prisma";
import { markRead, publishNotification, readNotifications, removeNotification, type NotificationInput } from "@/lib/notifications/inbox";
import { authenticationAction, settingsAction } from "./_helpers";

export const createNotification = async (data: NotificationInput) =>
  settingsAction(async (userId) => {
    const notification = await prisma.notification.create({ data: { ...data, userId } });
    await publishNotification(notification);
    return { success: true, data: notification };
  });

export const getNotifications = async () =>
  authenticationAction((userId) => readNotifications(userId));

export const deleteNotification = async (id: string) =>
  authenticationAction((userId) => removeNotification(userId, id));

export const markNotificationAsRead = async (id: string) =>
  authenticationAction((userId) => markRead(userId, id));

export const markAllNotificationsAsRead = async () =>
  authenticationAction((userId) => markRead(userId));
