import { WordWithMeanings } from "@/components/add-word/add-word-form";
import {
  MasteryLevel,
  QuizAnswer,
  QuizQuestion,
  Quiz,
  TalkSession,
  TalkMessage,
  StudySession,
  WordReview,
  WordCreationMethod,
  User,
} from "@prisma/client";

export type WordsCountByMasteryLevel = {
  [key in MasteryLevel]: number;
};

export type Day = "Mon" | "Tue" | "Wed" | "Thu" | "Fri" | "Sat" | "Sun";

export interface WordFitler {
  masteryLevel?: MasteryLevel;
  creationMethods?: WordCreationMethod[];
  tags?: string[];
  page: number;
  limit: number;
  search?: string;
}

export type Period = "day" | "week" | "month";
export type WordsCountByPeriod = {
  periodStart: Date;
} & {
  [key in MasteryLevel]: number;
};

export type ActionState = {
  success: boolean;
  message: string;
  errors?: Record<string, string[]>;
};

export type QuizQuestionWithWords = Omit<QuizQuestion, "answer"> & {
  words: WordWithMeanings[];
  answer: string | null;
};

export type QuizAnswerWithQuestion = QuizAnswer & {
  quizQuestion: QuizQuestionWithWords;
};

export type QuizWithAnswers = Quiz & {
  quizAnswers: QuizAnswerWithQuestion[];
};

export type TalkSessionWithMessages = TalkSession & {
  messages: TalkMessage[];
};

export type Message = Omit<TalkMessage, "id" | "sessionId">;

export type WordReviewWithWord = WordReview & {
  word: WordWithMeanings;
};

export type StudySessionWithWordReviews = StudySession & {
  reviews: WordReviewWithWord[];
};

export type UserProfile = Pick<
  User,
  | "name"
  | "email"
  | "level"
  | "topics"
  | "nativeLanguage"
  | "dailyGoal"
  | "password"
> & {
  image?: string | FileList | null;
  newPassword?: string;
  confirmNewPassword?: string;
};
