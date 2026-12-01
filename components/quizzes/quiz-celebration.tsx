"use client";

import CompletionCelebration from "@/components/shared/completion-celebration";
import ProficiencyResults, {
  type ProficiencyResult,
} from "@/components/shared/proficiency-results";

export default function QuizCelebration({
  correctAnswers,
  totalQuestions,
  results,
  isPartial,
  onDone,
}: {
  correctAnswers: number;
  totalQuestions: number;
  results: ProficiencyResult[];
  isPartial: boolean;
  onDone: () => void;
}) {
  const isPerfect = totalQuestions > 0 && correctAnswers === totalQuestions;
  const needsPractice = correctAnswers * 2 < totalQuestions;

  return (
    <CompletionCelebration
      gentle={needsPractice}
      onDone={onDone}
      steps={[
        {
          title: isPerfect
            ? "Perfect score!"
            : needsPractice
              ? "You finished the quiz!"
              : "Nice work!",
          message: isPerfect
            ? "You got every question right. Your practice is paying off!"
            : needsPractice
              ? "Finishing is progress. Every missed question gives you something to practice."
              : "Take a moment to celebrate what you remembered today.",
        },
        {
          title: "Your quiz score",
          message: `${correctAnswers} of ${totalQuestions} correct`,
          content: (
            <progress
              aria-label="Quiz score"
              className="h-3 w-full overflow-hidden rounded-full accent-violet-600"
              value={correctAnswers}
              max={totalQuestions || 1}
            />
          ),
        },
        {
          title: "Word proficiency",
          message: results.length === 0
            ? "No proficiency levels were recorded for this quiz."
            : isPartial
              ? "These levels reflect the questions with recorded proficiency results."
              : "See each word’s level from its first to its last question.",
          content: results.length > 0 && <ProficiencyResults results={results} />,
        },
      ]}
    />
  );
}
