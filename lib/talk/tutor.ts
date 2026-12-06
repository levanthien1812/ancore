import { z } from "zod";
import { buildGetAiResponsePrompt } from "@/lib/ai-prompts/get-ai-response";
import {
  MAXIMUM_MESSAGES_IN_CHAT, MAXIMUM_RECORDING_TIME, MAXIMUM_TALK_INPUT_LENGTH, MAXIMUM_TOKENS_IN_AI_RESPONSE,
} from "@/lib/constants/constant";
import { AIError } from "@/lib/ai-usage/errors";
import { jsonGeneration, transcriptionGeneration } from "@/lib/ai-usage/provider";
import { hashAIInput, runAI } from "@/lib/ai-usage/service";

export const talkTurns = z.array(z.object({
  role: z.enum(["assistant", "user"]),
  content: z.string().trim().min(1).max(MAXIMUM_TALK_INPUT_LENGTH),
})).min(1).max(MAXIMUM_MESSAGES_IN_CHAT).refine((messages) => messages.at(-1)?.role === "user");
export type TutorTurn = z.input<typeof talkTurns>[number];

const feedback = z.string().trim().max(1500).nullish().transform((value) => value && value.toLowerCase() !== "null" ? value : null);
const reply = z.object({
  reply: z.string().trim().min(1).max(1500),
  refinement: feedback, explanation: feedback, evaluation: feedback,
  speakingSuggestions: z.array(z.string().trim().min(1).max(500)).max(3).nullish().transform((value) => value ?? []),
});

export async function transcribeTalkAudio(userId: string, file: File, requestKey?: string | null) {
  if (!(file instanceof File) || !file.size || file.size > 2 * 1024 * 1024 ||
      !/^(audio\/(mp4|m4a|x-m4a|webm|ogg)|video\/(webm|mp4))(?:;|$)/i.test(file.type)) {
    throw new AIError("AI_INVALID_INPUT");
  }
  const hash = hashAIInput(Buffer.from(await file.arrayBuffer()));
  return runAI({
    userId, feature: "TALK_TRANSCRIPTION", requestKey,
    generation: transcriptionGeneration(file, hash, MAXIMUM_RECORDING_TIME + 2),
  });
}

export async function generateTutorReply(userId: string, messages: TutorTurn[], requestKey?: string | null) {
  const parsed = talkTurns.safeParse(messages);
  if (!parsed.success) throw new AIError("AI_INVALID_INPUT");
  let remaining = 8000;
  const context: TutorTurn[] = [];
  for (const turn of parsed.data.slice(-8).reverse()) {
    if (turn.content.length > remaining) break;
    remaining -= turn.content.length;
    context.unshift(turn);
  }
  return runAI({
    userId, feature: "TALK_RESPONSE", requestKey,
    generation: jsonGeneration(
      [{ role: "system", content: buildGetAiResponsePrompt() }, ...context], reply,
      MAXIMUM_TOKENS_IN_AI_RESPONSE, "gpt-4o-mini-2024-07-18",
    ),
  });
}
