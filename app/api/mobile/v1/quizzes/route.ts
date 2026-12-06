import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCachedUserSettings } from "@/lib/actions/_helpers";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { generateQuiz, selectQuizWords } from "@/lib/quiz/generation";
import {
  latestIncompleteQuiz, presentQuiz, quizPreferences, readQuiz, readQuizHistory,
  recordQuizAnswer, removeQuiz, retryQuiz, saveQuizProgress,
} from "@/lib/quiz/sessions";

export const OPTIONS = mobilePreflight;
const id = z.string().min(1).max(100);
const duration = z.number().int().min(0).max(2147483647);
const words = z.array(z.string().trim().min(1).max(255)).min(1).max(20);
const query = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("overview"),
    words: z.string().max(12000).transform((value, ctx) => {
      try { return JSON.parse(value) as unknown; } catch {
        ctx.addIssue({ code: "custom", message: "Invalid word list" });
        return z.NEVER;
      }
    }).pipe(words).optional() }),
  z.object({ mode: z.literal("history"), quizId: id.optional() }),
  z.object({ mode: z.literal("session"), quizId: id }),
]);
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("start"), words: words.optional(), enhanced: z.boolean().optional() }),
  z.object({ action: z.literal("answer"), quizId: id, answerId: id, value: z.string().max(24000).nullable(), duration, retry: z.boolean().optional() }),
  z.object({ action: z.literal("pause"), quizId: id, duration }),
  z.object({ action: z.literal("finish"), quizId: id, duration }),
  z.object({ action: z.literal("retry"), quizId: id }),
  z.object({ action: z.literal("delete"), quizId: id }),
]);

async function authenticate(request: Request) {
  const user = await getMobileUser(request);
  if (!user) rejectMobileRequest(401, "INVALID_SESSION");
  const settings = await getCachedUserSettings(user.id);
  if (!settings) rejectMobileRequest(409, "QUIZ_SETTINGS_MISSING");
  return { userId: user.id, settings };
}

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const { userId, settings } = await authenticate(request);
    const input = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
    switch (input.data.mode) {
      case "overview": {
        const [candidates, incomplete] = await Promise.all([
          selectQuizWords(userId, settings, { wordList: input.data.words }), latestIncompleteQuiz(userId),
        ]);
        return { count: candidates.words.length, estimatedMinutes: candidates.estimatedTimeInMinutes, incomplete };
      }
      case "history": {
        const history = await readQuizHistory(userId, input.data.quizId);
        const preferences = quizPreferences(settings);
        return history.map((quiz) => quiz.status === "InProgress" && !preferences.showFeedback
          ? { ...quiz, correctAnswers: 0, wrongAnswers: 0 } : quiz);
      }
      case "session": {
        const quiz = await readQuiz(userId, input.data.quizId);
        if (!quiz?.quizAnswers.length) rejectMobileRequest(404, "QUIZ_NOT_FOUND");
        return presentQuiz(quiz, settings);
      }
    }
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const { userId, settings } = await authenticate(request);
    const input = await readMobileInput(request, action, 96 * 1024);
    switch (input.action) {
      case "start": {
        const result = await generateQuiz(userId, settings, { wordList: input.words },
          input.enhanced ? { requestKey: request.headers.get("Idempotency-Key") } : undefined);
        if (!result.quizId) rejectMobileRequest(409, "QUIZ_NO_QUESTIONS");
        return { id: result.quizId, usage: result.usage };
      }
      case "retry": {
        const quiz = await retryQuiz(userId, input.quizId);
        if (!quiz) rejectMobileRequest(404, "QUIZ_NOT_FOUND");
        revalidatePath("/quizzes");
        return { id: quiz.id };
      }
      case "delete": {
        if (!await removeQuiz(userId, input.quizId)) rejectMobileRequest(404, "QUIZ_NOT_FOUND");
        revalidatePath("/quizzes");
        return;
      }
      case "answer": {
        if (input.retry && !settings.allowRetry) rejectMobileRequest(409, "QUIZ_ANSWER_UNAVAILABLE");
        const quiz = await recordQuizAnswer(userId, input);
        if (!quiz) rejectMobileRequest(404, "QUIZ_NOT_FOUND");
        if (quiz === "conflict") rejectMobileRequest(409, "QUIZ_ANSWER_UNAVAILABLE");
        revalidatePath("/words");
        revalidatePath("/quizzes");
        return presentQuiz(quiz, settings);
      }
      case "pause":
      case "finish": {
        const quiz = await saveQuizProgress(userId, input.quizId, input.duration, input.action === "finish");
        if (!quiz) rejectMobileRequest(404, "QUIZ_NOT_FOUND");
        revalidatePath("/quizzes");
        return presentQuiz(quiz, settings);
      }
    }
  });
}
