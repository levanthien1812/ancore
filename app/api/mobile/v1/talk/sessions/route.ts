import { createHash } from "node:crypto";
import { z } from "zod";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { MAXIMUM_MESSAGES_IN_CHAT, MAXIMUM_TALK_INPUT_LENGTH } from "@/lib/constants/constant";
import { getTalkSessionsForUser, listTalkSessions, saveMobileTalkSession } from "@/lib/talk/sessions";

export const OPTIONS = mobilePreflight;

const id = z.string().min(1).max(100);
const draftKey = z.string().regex(/^[a-z0-9-]{16,80}$/);
const cursor = z.object({ beforeId: id, beforeDate: z.iso.datetime() });
const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().min(1).max(MAXIMUM_TALK_INPUT_LENGTH),
  refinement: z.string().max(4000).nullish(),
  explanation: z.string().max(4000).nullish(),
  evaluation: z.string().max(4000).nullish(),
  speakingSuggestions: z.array(z.string().max(4000)).max(20).optional(),
});
const transcript = z.array(message).min(2).max(MAXIMUM_MESSAGES_IN_CHAT + 1)
  .refine((messages) => messages.some(({ role }) => role === "user"));

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const query = new URL(request.url).searchParams;
    if (query.has("id")) {
      const input = id.safeParse(query.get("id"));
      if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
      const [session] = await getTalkSessionsForUser(user.id, input.data);
      if (!session) rejectMobileRequest(404, "TALK_SESSION_NOT_FOUND");
      return session;
    }
    if (!query.has("beforeId") && !query.has("beforeDate")) return listTalkSessions(user.id);
    const input = cursor.safeParse(Object.fromEntries(query));
    if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
    return listTalkSessions(user.id, { id: input.data.beforeId, createdAt: new Date(input.data.beforeDate) });
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = await readMobileInput(request, z.object({ draftKey, messages: transcript }), 256 * 1024);
    // Retrying a save after a lost response uses the same user-scoped session ID.
    const sessionId = createHash("sha256").update(JSON.stringify([user.id, input.draftKey])).digest("hex").slice(0, 32);
    return save(user.id, sessionId, null, input.messages);
  });
}

export function PATCH(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = await readMobileInput(request, z.object({ id, revision: id, messages: transcript }), 256 * 1024);
    return save(user.id, input.id, input.revision, input.messages);
  });
}

async function save(userId: string, id: string, revision: string | null, messages: z.infer<typeof transcript>) {
  const result = await saveMobileTalkSession(userId, id, revision, messages);
  if (result.status === "missing") rejectMobileRequest(404, "TALK_SESSION_NOT_FOUND");
  if (result.status === "conflict") rejectMobileRequest(409, "TALK_SESSION_CHANGED");
  return result.session;
}
