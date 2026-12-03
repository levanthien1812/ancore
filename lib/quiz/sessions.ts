import { MasteryLevel, QuestionType, QuizStatus, type Prisma, type UserSettings } from "@prisma/client";
import { prisma } from "@/db/prisma";
import { QUIZ_CORRECT_SCORE, QUIZ_INCORRECT_SCORE } from "@/lib/constants/constant";
import { clampTo100 } from "@/lib/utils/contrains";

const include = {
  quizAnswers: {
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    include: { quizQuestion: { include: { words: { include: { meanings: true } } } } },
  },
} satisfies Prisma.QuizInclude;
type QuizDetails = Prisma.QuizGetPayload<{ include: typeof include }>;
type QuizAnswer = QuizDetails["quizAnswers"][number];

export const quizPreferences = (settings: UserSettings) => ({
  timeLimit: settings.timeLimitPerQuestion,
  showFeedback: settings.showResultsMode === "AfterEachQuestion",
  allowRetry: settings.allowRetry,
  showIpa: settings.showIpaPronunciation,
  includeAudioQuestions: settings.includeAudioQuestions,
});

export function readQuiz(userId: string, id: string, db: Prisma.TransactionClient = prisma) {
  return db.quiz.findUnique({ where: { id, userId }, include });
}

export function readQuizHistory(userId: string, id?: string) {
  return prisma.quiz.findMany({ where: { userId, id }, orderBy: { createdAt: "desc" } });
}

export async function latestIncompleteQuiz(userId: string) {
  const quiz = await prisma.quiz.findFirst({
    where: { userId, status: "InProgress", quizAnswers: { some: {} } },
    orderBy: { createdAt: "desc" },
    include: { quizAnswers: { select: { isUnreached: true } } },
  });
  if (!quiz) return null;
  return { id: quiz.id, createdAt: quiz.createdAt, totalQuestions: quiz.quizAnswers.length,
    answeredCount: quiz.quizAnswers.filter((answer) => answer.isUnreached === false).length };
}

export function gradeAnswer(question: Pick<QuizAnswer["quizQuestion"], "answer" | "type">, value: string | null) {
  if (!value || !question.answer) return false;
  if (question.type !== QuestionType.Matching) return value.trim().toLowerCase() === question.answer.trim().toLowerCase();
  try {
    const submitted = JSON.parse(value);
    const expected = JSON.parse(question.answer);
    if (!submitted || !expected || typeof submitted !== "object" || typeof expected !== "object" ||
        Array.isArray(submitted) || Array.isArray(expected)) return false;
    const keys = Object.keys(expected);
    return keys.length > 0 && keys.length === Object.keys(submitted).length &&
      keys.every((key) => Object.hasOwn(submitted, key) && submitted[key] === expected[key]);
  } catch {
    return false;
  }
}

const levels = [MasteryLevel.New, MasteryLevel.Learning, MasteryLevel.Familiar, MasteryLevel.Mastered] as const;

async function applyProficiency(tx: Prisma.TransactionClient, userId: string, answer: QuizAnswer, correct: boolean, skipped: boolean) {
  const ids = answer.quizQuestion.words.filter((word) => word.userId === userId).map(({ id }) => id).sort();
  const results = [];
  for (const id of ids) {
    await tx.$queryRaw`SELECT id FROM "Word" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
    const word = await tx.word.findUnique({ where: { id, userId } });
    if (!word) continue;
    const before = word.masteryLevel;
    const level = levels.indexOf(before);
    const after = skipped ? before : correct ? levels[Math.min(level + 1, levels.length - 1)]
      : level >= 2 ? levels[level - 1] : before;
    const proficiencyScore = skipped ? word.proficiencyScore : clampTo100(
      word.proficiencyScore + (correct ? QUIZ_CORRECT_SCORE : QUIZ_INCORRECT_SCORE),
    );
    if (after !== before || proficiencyScore !== word.proficiencyScore) {
      const now = new Date();
      await tx.word.update({ where: { id, userId }, data: { masteryLevel: after, proficiencyScore, lastReviewedAt: now, updatedAt: now } });
    }
    results.push({ id, word: word.word, before, after });
  }
  return { recordedAt: new Date().toISOString(), results };
}

async function lockQuiz(tx: Prisma.TransactionClient, userId: string, id: string) {
  await tx.$queryRaw`SELECT id FROM "Quiz" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
  return readQuiz(userId, id, tx);
}

function tally(answers: QuizDetails["quizAnswers"]) {
  const totalQuestions = answers.length;
  const unreachedQuestions = answers.filter((answer) => answer.isUnreached !== false).length;
  return {
    totalQuestions, unreachedQuestions, completedQuestions: totalQuestions - unreachedQuestions,
    correctAnswers: answers.filter((a) => a.isCorrect).length,
    wrongAnswers: answers.filter((a) => a.isWrong).length,
    skippedQuestions: answers.filter((a) => a.isSkipped).length,
  };
}

type AnswerInput = { quizId?: string; answerId: string; value: string | null; retry?: boolean; duration?: number };

export async function recordQuizAnswer(userId: string, input: AnswerInput) {
  const quizId = input.quizId ?? (await prisma.quizAnswer.findFirst({
    where: { id: input.answerId, quiz: { userId } }, select: { quizId: true },
  }))?.quizId;
  if (!quizId) return null;
  return prisma.$transaction(async (tx) => {
    const quiz = await lockQuiz(tx, userId, quizId);
    const answer = quiz?.quizAnswers.find(({ id }) => id === input.answerId);
    if (!quiz || !answer) return null;
    const finished = quiz.status !== QuizStatus.InProgress;
    const correct = gradeAnswer(answer.quizQuestion, input.value);
    if (input.retry) {
      if (answer.retried) return quiz;
      if (!finished || (!answer.isWrong && !answer.isSkipped)) return "conflict" as const;
      await tx.quizAnswer.update({ where: { id: answer.id }, data: {
        retried: true, userAnswerRetry: input.value, isCorrectAfterRetry: correct,
      } });
    } else {
      if (answer.isUnreached === false) return quiz;
      if (finished) return "conflict" as const;
      const isSkipped = input.value === null;
      const proficiencyResults = await applyProficiency(tx, userId, answer, correct, isSkipped);
      const outcome = { userAnswer: input.value, isCorrect: correct, isSkipped, isWrong: !isSkipped && !correct,
        isUnreached: false, proficiencyResults };
      await tx.quizAnswer.update({ where: { id: answer.id }, data: outcome });
      await tx.quiz.update({ where: { id: quizId, userId }, data: {
        ...tally(quiz.quizAnswers.map((entry) => entry.id === answer.id ? { ...entry, ...outcome } : entry)),
        durationSeconds: Math.max(quiz.durationSeconds, input.duration ?? 0),
      } });
    }
    return readQuiz(userId, quizId, tx);
  });
}

export function saveQuizProgress(userId: string, id: string, duration: number, finish: boolean) {
  return prisma.$transaction(async (tx) => {
    const quiz = await lockQuiz(tx, userId, id);
    if (!quiz || quiz.status !== QuizStatus.InProgress) return quiz;
    const counts = tally(quiz.quizAnswers);
    const complete = finish && counts.totalQuestions > 0 && counts.unreachedQuestions === 0;
    const status = !complete ? QuizStatus.InProgress : counts.correctAnswers === counts.totalQuestions ? QuizStatus.Perfect
      : counts.correctAnswers / counts.totalQuestions >= 0.8 ? QuizStatus.Excellent : QuizStatus.NeedsReview;
    return tx.quiz.update({ where: { id, userId }, data: {
      ...counts, status, completedAt: complete ? new Date() : null,
      durationSeconds: Math.max(duration, quiz.durationSeconds),
    }, include });
  });
}

export async function retryQuiz(userId: string, id: string) {
  const original = await readQuiz(userId, id);
  if (!original?.quizAnswers.length) return null;
  return prisma.quiz.create({ data: {
    userId, durationSeconds: 0, totalWords: original.totalWords,
    totalQuestions: original.quizAnswers.length, unreachedQuestions: original.quizAnswers.length,
    quizAnswers: { create: original.quizAnswers.map(({ quizQuestionId }) => ({ quizQuestionId })) },
  } });
}

export function removeQuiz(userId: string, id: string) {
  return prisma.$transaction(async (tx) => {
    const quiz = await lockQuiz(tx, userId, id);
    if (!quiz) return false;
    await tx.quizAnswer.deleteMany({ where: { quizId: id } });
    await tx.quiz.delete({ where: { id, userId } });
    return true;
  });
}

export function presentQuiz(quiz: QuizDetails, settings: UserSettings) {
  const preferences = quizPreferences(settings);
  const complete = quiz.status !== QuizStatus.InProgress;
  return {
    ...quiz, complete, preferences,
    ...(!complete && !preferences.showFeedback ? { correctAnswers: 0, wrongAnswers: 0 } : {}),
    quizAnswers: quiz.quizAnswers.map(({ quizQuestion, ...answer }) => {
      const revealed = complete || (preferences.showFeedback && answer.isUnreached === false);
      // The saved right column is in solution order. The answer ID determines a stable display order.
      const rightItems = [...quizQuestion.rightItems].sort((left, right) =>
        optionOrder(answer.id, left) - optionOrder(answer.id, right));
      if (rightItems.length > 1 && rightItems.every((value, index) => value === quizQuestion.rightItems[index])) {
        rightItems.push(rightItems.shift()!);
      }
      return { ...answer, isCorrect: revealed ? answer.isCorrect : null, isWrong: revealed ? answer.isWrong : null,
        proficiencyResults: revealed ? answer.proficiencyResults : null,
        quizQuestion: { ...quizQuestion, rightItems, answer: revealed ? quizQuestion.answer : null,
          words: revealed ? quizQuestion.words.filter((word) => word.userId === quiz.userId) : [] } };
    }),
  };
}

function optionOrder(id: string, option: string) {
  let hash = 2166136261;
  for (const character of id + option) hash = Math.imul(hash ^ character.charCodeAt(0), 16777619);
  return hash >>> 0;
}
