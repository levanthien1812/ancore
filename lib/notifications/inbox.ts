import type { Notification } from "@prisma/client";
import { prisma } from "@/db/prisma";

export type NotificationInput = Pick<Notification, "type" | "title" | "message"> & { actionUrl?: string };
type Cursor = { id: string; createdAt: Date };

export const unreadNotifications = (userId: string) =>
  prisma.notification.count({ where: { userId, isRead: false } });

export function readNotifications(userId: string, before?: Cursor, take?: number) {
  return prisma.notification.findMany({
    where: {
      userId,
      ...(before && { OR: [
        { createdAt: { lt: before.createdAt } },
        { createdAt: before.createdAt, id: { lt: before.id } },
      ] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
  });
}

export async function readNotificationPage(userId: string, before?: Cursor) {
  const limit = 20;
  const results = await readNotifications(userId, before, limit + 1);
  const items = results.slice(0, limit);
  const last = items.at(-1);
  return {
    items: items.map(({ id, type, title, message, isRead, actionUrl, createdAt }) =>
      ({ id, type, title, message, isRead, actionUrl, createdAt })),
    next: last && results.length > limit ? { id: last.id, createdAt: last.createdAt } : null,
  };
}

export async function markRead(userId: string, id?: string) {
  await prisma.notification.updateMany({ where: { userId, id, isRead: false }, data: { isRead: true } });
}

export async function removeNotification(userId: string, id: string) {
  await prisma.notification.deleteMany({ where: { userId, id } });
}

export async function publishNotification(notification: Notification) {
  try {
    const { pusherServer } = await import("@/lib/pusher/server");
    await pusherServer.trigger(`user-${notification.userId}`, "new-notification", { notification });
  } catch (error) {
    // The persisted inbox is authoritative if the realtime delivery service is unavailable.
    console.error("Notification delivery failed", error instanceof Error ? error.name : "UnknownError");
  }
}
