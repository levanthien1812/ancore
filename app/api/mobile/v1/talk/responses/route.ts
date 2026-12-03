import { z } from "zod";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import {
  AI_GREETINGS, AI_NUDGES, MAXIMUM_MESSAGES_IN_CHAT, MAXIMUM_RECORDING_TIME, MAXIMUM_TALK_INPUT_LENGTH, SHOW_NUDGE_IN,
} from "@/lib/constants/constant";
import { generateTutorReply } from "@/lib/talk/tutor";

export const OPTIONS = mobilePreflight;

const input = z.object({
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(MAXIMUM_TALK_INPUT_LENGTH),
  })).min(1).max(MAXIMUM_MESSAGES_IN_CHAT).refine((messages) => messages.at(-1)?.role === "user"),
});
const nullableFeedback = z.string().nullish().transform((value) => {
  const text = value?.trim();
  return text && text.toLowerCase() !== "null" ? text : null;
});
const reply = z.object({
  reply: z.string().trim().min(1),
  refinement: nullableFeedback,
  explanation: nullableFeedback,
  evaluation: nullableFeedback,
  speakingSuggestions: z.array(z.string().trim().min(1)).nullish().transform((value) => value ?? []),
});

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    if (!await getMobileUser(request)) rejectMobileRequest(401, "INVALID_SESSION");
    return {
      greetings: AI_GREETINGS, nudges: AI_NUDGES, nudgeAfterMs: SHOW_NUDGE_IN,
      maxMessages: MAXIMUM_MESSAGES_IN_CHAT, maxRecordingSeconds: MAXIMUM_RECORDING_TIME,
      maxInputLength: MAXIMUM_TALK_INPUT_LENGTH,
    };
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const { messages } = await readMobileInput(request, input, 256 * 1024);
    const result = await generateTutorReply(user.id, messages).catch(() => rejectMobileRequest(502, "TALK_REPLY_FAILED"));
    if (!result.success) rejectMobileRequest(429, "TALK_QUOTA_REACHED");
    const parsed = reply.safeParse(result.data);
    if (!parsed.success) rejectMobileRequest(502, "TALK_REPLY_FAILED");
    return parsed.data;
  });
}
