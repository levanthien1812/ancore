"use server";
import { prisma } from "@/db/prisma";
import { generateQuiz, selectQuizWords, type QuizSelection } from "@/lib/quiz/generation";
import { latestIncompleteQuiz, readQuiz, readQuizHistory, recordQuizAnswer, removeQuiz, retryQuiz, saveQuizProgress } from "@/lib/quiz/sessions";
import { shuffleArray } from "../utils/shuffle-array";
import { authenticationAction, settingsAction } from "./_helpers";
import { revalidatePath } from "next/cache";
import { aiAction } from "@/lib/ai-usage/web-action";

export const createQuizSession = async (wordCount?: number, specificWords?: string[]) =>
  settingsAction((userId, settings) => generateQuiz(userId, settings, { wordCount, wordList: specificWords }));

export const createAIQuizSession = async (requestKey: string, wordCount?: number, specificWords?: string[]) =>
  aiAction(async (userId) => {
    const settings = await prisma.userSettings.findUniqueOrThrow({ where: { userId } });
    return generateQuiz(userId, settings, { wordCount, wordList: specificWords }, { requestKey });
  });

export const getWordsToQuiz = async (selection: QuizSelection) =>
  settingsAction((userId, settings) => selectQuizWords(userId, settings, selection));


/**
 * Deletes old, incomplete quiz sessions.
 * This is intended to be called by a scheduled cron job.
 */
export const cleanupAbandonedQuizzes = async () =>
  authenticationAction(async () => {
    const twentyFourHoursAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);

    const abandonedQuizzes = await prisma.quiz.findMany({
      where: {
        completedAt: null, // The quiz was never finished
        createdAt: {
          lt: twentyFourHoursAgo, // It was created more than 24 hours ago
        },
      },
      select: {
        id: true,
      },
    });

    if (abandonedQuizzes.length === 0) {
      return { success: true, message: "No abandoned quizzes to clean up." };
    }

    const { count } = await prisma.quiz.deleteMany({
      where: {
        id: {
          in: abandonedQuizzes.map((q) => q.id),
        },
      },
    });

    return {
      success: true,
      message: `Cleaned up ${count} abandoned quizzes.`,
    };
  });

export const updateQuizAnswer = async (answerId: string, userAnswer: string | null) =>
  authenticationAction(async (userId) => {
    const result = await recordQuizAnswer(userId, { answerId, value: userAnswer });
    const answer = result && result !== "conflict" ? result.quizAnswers.find(({ id }) => id === answerId) : undefined;
    if (!answer) throw new Error("Quiz answer is unavailable.");
    return { value: answer.userAnswer, correct: !!answer.isCorrect };
  });

export const logQuizResult = async (quizId: string, durationSeconds: number) =>
  authenticationAction((userId) => saveQuizProgress(userId, quizId, durationSeconds, true));

export const getQuiz = async (quizId: string) =>
  authenticationAction(async (userId) => {
    const quiz = await readQuiz(userId, quizId);
    if (quiz) {
      const shuffled = shuffleArray(quiz.quizAnswers);
      quiz.quizAnswers = [...shuffled.filter((answer) => !answer.isUnreached), ...shuffled.filter((answer) => answer.isUnreached)];
    }
    return quiz;
  });

export const getRecentQuizzes = async (quizId?: string) =>
  authenticationAction((userId) => readQuizHistory(userId, quizId), []);

export const retryQuizSession = async (quizId: string) =>
  authenticationAction(async (userId) => {
    const quiz = await retryQuiz(userId, quizId);
    return quiz ? { success: true, quizId: quiz.id } : { success: false, message: "Original quiz session not found." };
  });

export const getLatestIncompleteQuiz = async () => authenticationAction(latestIncompleteQuiz);

export const updateQuizAnswerRetry = async (answerId: string, userAnswer: string | null) =>
  authenticationAction(async (userId) => {
    const result = await recordQuizAnswer(userId, { answerId, value: userAnswer, retry: true });
    const answer = result && result !== "conflict" ? result.quizAnswers.find(({ id }) => id === answerId) : undefined;
    if (!answer) throw new Error("Quiz retry is unavailable.");
    return { value: answer.userAnswerRetry, correct: !!answer.isCorrectAfterRetry };
  });

export const deleteQuiz = async (quizId: string) =>
  authenticationAction(async (userId) => {
    const success = await removeQuiz(userId, quizId);
    revalidatePath("/quizzes");
    return { success };
  });
