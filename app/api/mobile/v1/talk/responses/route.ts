import { z } from "zod";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import {
  AI_GREETINGS, AI_NUDGES, MAXIMUM_MESSAGES_IN_CHAT, MAXIMUM_RECORDING_TIME, MAXIMUM_TALK_INPUT_LENGTH, SHOW_NUDGE_IN,
} from "@/lib/constants/constant";
import { generateTutorReply, talkTurns } from "@/lib/talk/tutor";

export const OPTIONS = mobilePreflight;

const input = z.object({ messages: talkTurns });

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
    const { data, usage } = await generateTutorReply(user.id, messages, request.headers.get("Idempotency-Key"));
    return { ...data, usage };
  });
}
