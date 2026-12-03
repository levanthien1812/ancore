import { z } from "zod";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { markRead, readNotificationPage, removeNotification, unreadNotifications } from "@/lib/notifications/inbox";

export const OPTIONS = mobilePreflight;
const id = z.string().min(1).max(100);
const cursor = z.object({ beforeId: id, beforeDate: z.iso.datetime() });
const mutation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("read"), id }),
  z.object({ action: z.literal("read-all") }),
  z.object({ action: z.literal("delete"), id }),
]);

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const query = new URL(request.url).searchParams;
    const mode = query.get("mode");
    if (mode === "unread") return { unread: await unreadNotifications(user.id) };
    if (mode !== null && mode !== "list") rejectMobileRequest(422, "INVALID_INPUT");
    if (!query.has("beforeId") && !query.has("beforeDate")) return readNotificationPage(user.id);

    const input = cursor.safeParse(Object.fromEntries(query));
    if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
    return readNotificationPage(user.id, { id: input.data.beforeId, createdAt: new Date(input.data.beforeDate) });
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = await readMobileInput(request, mutation);
    if (input.action === "delete") await removeNotification(user.id, input.id);
    else await markRead(user.id, input.action === "read" ? input.id : undefined);
    return { unread: await unreadNotifications(user.id) };
  });
}
