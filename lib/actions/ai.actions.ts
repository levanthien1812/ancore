"use server";

import { aiAction } from "@/lib/ai-usage/web-action";
import { AIError } from "@/lib/ai-usage/errors";
import { getTalkSessionsForUser, saveWebTalkSession, type TranscriptMessage } from "@/lib/talk/sessions";
import { generateTutorReply, transcribeTalkAudio, type TutorTurn } from "@/lib/talk/tutor";
import { authenticationAction } from "./_helpers";

export const transcribeAudio = async (formData: FormData, requestKey?: string) =>
  aiAction(async (userId) => {
    const file = formData.get("file");
    if (!(file instanceof File)) throw new AIError("AI_INVALID_INPUT");
    return transcribeTalkAudio(userId, file, requestKey);
  });

export const saveTalkSession = async (messages: TranscriptMessage[], sessionId?: string) =>
  authenticationAction((userId) => saveWebTalkSession(userId, messages, sessionId));

export const getChatResponse = async (messages: TutorTurn[], requestKey?: string) =>
  aiAction((userId) => generateTutorReply(userId, messages, requestKey));

export const getTalkSessions = async (sessionId?: string) =>
  authenticationAction((userId) => getTalkSessionsForUser(userId, sessionId), []);
