"use server";
import { changeWord, changeWords, findOwnedWord, findWordByText, findWords, listWords, removeWords, storeWord } from "@/lib/words/library";
import { autofillWord } from "@/lib/words/autofill";
import { aiAction } from "@/lib/ai-usage/web-action";
import { prisma } from "@/db/prisma";
import { dailyWord } from "@/lib/dashboard/daily-word";
import { recentWords, notableWords, learningStreak, wordCountsByPeriod, learnedWordsCount, wordsThisWeek, wordsLastWeek, weekComparison, bestDay, wordsAddedToday, wordProgress } from "@/lib/dashboard/words";
import { saveWordSchema } from "../validators";
import type { MasteryLevel } from "../constants/enums";
import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { publishNotification } from "@/lib/notifications/inbox";
import { WordFitler, WordsCountByPeriod, Period } from "../type";
import { Word, WordMeaning } from "@prisma/client";
import { toBoolean } from "../utils/to-boolean";
import { authenticationAction, settingsAction } from "./_helpers";
import {
  DEFAULT_WORDS_PER_REVIEW,
} from "../constants/constant";
import { countByMastery, countDueWords, selectReviewWords } from "@/lib/review/queue";

export const getWordListByFilter = async (filter: WordFitler) =>
  authenticationAction((userId) => listWords(userId, filter), { words: [], totalCount: 0 });

export const getAllWords = async (filter?: Partial<WordFitler>) =>
  authenticationAction((userId) => findWords(userId, {
    masteryLevel: filter?.masteryLevel, tags: filter?.tags, creationMethods: filter?.creationMethods,
  }), []);

export const getRecentWords = async () =>
  authenticationAction(recentWords, []);

export const getNotableWords = async () =>
  authenticationAction(notableWords, []);

export const getWord = async (id: string) =>
  authenticationAction((userId) => findOwnedWord(userId, id));

export const updateWord = async (id: string, data: Omit<Partial<Word>, "creationMethod">) =>
  authenticationAction(async (userId) => {
    const word = await changeWord(userId, id, data);
    if (word) revalidatePath("/words");
    return word;
  });

export const saveWord = async (prevState: unknown, formData: FormData) =>
  authenticationAction(async (userId) => {
    const wordId = formData.get("id") as string | null;

    const validatedFields = saveWordSchema.safeParse({
      word: formData.get("word")?.toString()?.toLowerCase(),
      type: formData.get("type"),
      creationMethod: formData.get("creationMethod") ?? undefined,
      masteryLevel: formData.get("masteryLevel"),
      tags: formData.get("tags"),
      meanings: formData.get("meanings"),
      highlighted: toBoolean(formData.get("highlighted") as string),
    });

    if (!validatedFields.success) {
      return {
        success: false,
        message: "Validation failed.",
        errors: validatedFields.error.flatten().fieldErrors,
      };
    }

    const saved = await storeWord(userId, wordId, validatedFields.data);
    if (!saved) {
      return { success: false, message: "Word not found or permission denied." };
    }
    const { notification } = saved;
    if (notification) after(() => publishNotification(notification));
    revalidatePath("/words");

    return { success: true, message: "Word saved successfully.", goalReached: Boolean(notification) };
  });

export const saveMeaning = async (meaning: WordMeaning) =>
  authenticationAction(async () => {
    return await prisma.wordMeaning.create({
      data: meaning,
    });
  });

export const getWordsCountPerMasteryLevel = async () => authenticationAction(countByMastery);

export const getLearnStreak = async () =>
  authenticationAction(learningStreak, 0);

export const getWordsCountByPeriod: (
  period: Period,
  periodCount: number,
) => Promise<WordsCountByPeriod[] | null> = async (period, periodCount) =>
  authenticationAction((userId) => wordCountsByPeriod(userId, period, periodCount));

export const getWordCountLearned = async () =>
  authenticationAction(learnedWordsCount);

export const getWordsThisWeek = async () =>
  authenticationAction(wordsThisWeek);

export const getWordsLastWeek = async () =>
  authenticationAction(wordsLastWeek);

export const getWeekComparison = async () =>
  authenticationAction(weekComparison);

export const getBestDay = async () =>
  authenticationAction(bestDay);

export const getWordsToReview = async (limit: number = DEFAULT_WORDS_PER_REVIEW) =>
  settingsAction((userId, settings) => selectReviewWords(userId, settings, limit));

export const getWordsToReviewCount = async () => settingsAction(countDueWords);

export const deleteWords = async (prevState: unknown, formData: FormData) =>
  authenticationAction(async (userId) => {
    const wordIds = formData.getAll("ids") as string[];

    await removeWords(userId, wordIds);

    revalidatePath("/words");

    return { success: true, message: "Words deleted successfully." };
  });

export const bulkUpdateWords = async (prevState: unknown, formData: FormData) =>
  authenticationAction(async (userId) => {
    const wordIds = formData.getAll("ids") as string[];
    const masteryLevel = formData.get("masteryLevel") as MasteryLevel | null;
    const highlightedStr = formData.get("highlighted") as string | null;

    const data: Partial<Word> = {};
    if (masteryLevel) data.masteryLevel = masteryLevel;
    if (highlightedStr !== null) {
      data.highlighted = toBoolean(highlightedStr);
    }

    if (Object.keys(data).length === 0) {
      return { success: false, message: "No updates provided." };
    }

    await changeWords(userId, wordIds, data);

    revalidatePath("/words");

    return { success: true, message: "Words updated successfully." };
  });

export const checkWordExists = async (word: string) =>
  authenticationAction((userId) => word?.trim() ? findWordByText(userId, word) : Promise.resolve(null), null);

export const fillWithAI = async (
  word: string,
  additionalInfo?: Parameters<typeof autofillWord>[2],
  requestKey?: string,
) => aiAction((userId) => autofillWord(userId, word, additionalInfo, requestKey));

export const getWordOfTheDay = async () =>
  settingsAction(async (userId, settings) => (await dailyWord(userId, settings)).word);

export const getWordsAddedToday = async () =>
  settingsAction(wordsAddedToday);

export const getCurrentUser = async (userId: string) => {
  const user = await prisma.user.findUnique({
    where: { id: userId },
  });
  return user;
};

export const getWordProgressChartData = async () =>
  authenticationAction(wordProgress, []);
