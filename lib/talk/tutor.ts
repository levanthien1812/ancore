import { buildGetAiResponsePrompt } from "@/lib/ai-prompts/get-ai-response";
import { MAXIMUM_TOKENS_IN_AI_RESPONSE } from "@/lib/constants/constant";
import openai from "@/lib/openai";
import { checkQuotaForUser, recordAIUsage } from "@/lib/words/ai-quota";

export type TutorTurn = { role: "assistant" | "user"; content: string };

export async function transcribeTalkAudio(userId: string, file: File) {
  const quota = await checkQuotaForUser(userId);
  if (!quota.success) return { success: false as const, message: quota.message, text: null, reason: "quota" as const };
  try {
    const transcription = await openai.audio.transcriptions.create({ file, model: "whisper-1", language: "en" });
    await recordAIUsage(userId, 1);
    return { success: true as const, text: transcription.text };
  } catch (error) {
    console.error("Transcription error", error instanceof Error ? error.name : "UnknownError");
    return { success: false as const, message: "Failed to transcribe audio.", text: null, reason: "transcription" as const };
  }
}

export async function generateTutorReply(userId: string, messages: TutorTurn[]) {
  const quota = await checkQuotaForUser(userId);
  if (!quota.success) return { success: false as const, message: quota.message, data: null };
  const response = await openai.chat.completions.create({
    model: "gpt-4o-mini",
    messages: [{ role: "system", content: buildGetAiResponsePrompt() }, ...messages],
    response_format: { type: "json_object" },
    max_tokens: MAXIMUM_TOKENS_IN_AI_RESPONSE,
  });
  await recordAIUsage(userId, 1);
  const content = response.choices[0]?.message.content;
  if (!content) throw new Error("No response from AI");
  return { success: true as const, data: JSON.parse(content) };
}
