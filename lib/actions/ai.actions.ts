"use server";

import { checkQuotaForUser, recordAIUsage } from "@/lib/words/ai-quota";
import { getTalkSessionsForUser, saveWebTalkSession, type TranscriptMessage } from "@/lib/talk/sessions";
import { generateTutorReply, transcribeTalkAudio, type TutorTurn } from "@/lib/talk/tutor";
import { authenticationAction } from "./_helpers";

export const transcribeAudio = async (formData: FormData) => {
  const file = formData.get("file");
  if (!(file instanceof File)) return { success: false, message: "No audio file provided.", text: null };
  return authenticationAction(async (userId) => {
    const result = await transcribeTalkAudio(userId, file);
    return result.success ? result : { success: false, message: result.message, text: null };
  }, { success: false, message: "Daily or monthly AI request limit reached.", text: null });
};

export const saveTalkSession = async (messages: TranscriptMessage[], sessionId?: string) =>
  authenticationAction((userId) => saveWebTalkSession(userId, messages, sessionId));

export const getChatResponse = async (messages: TutorTurn[]) =>
  authenticationAction((userId) => generateTutorReply(userId, messages), null);

export const getTalkSessions = async (sessionId?: string) =>
  authenticationAction((userId) => getTalkSessionsForUser(userId, sessionId), []);

export const updateAIUsage = async (amount: number) =>
  authenticationAction((userId) => recordAIUsage(userId, amount), null);

export const checkAIRequestLimit = async () =>
  authenticationAction(checkQuotaForUser, {
    success: false, message: "Daily or monthly AI request limit reached.",
  });
