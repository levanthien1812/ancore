"use client";
import { useTransition, useState, useEffect, useId } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AICreditBadge } from "@/components/shared/ai-credit-badge";
import { Info } from "lucide-react";
import {
  createQuizSession,
  createAIQuizSession,
  getLatestIncompleteQuiz,
} from "@/lib/actions/quiz.actions";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import quizIllustration from "@/public/images/quiz-illustration.jpg";
import { useQuery } from "@tanstack/react-query";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

import { deleteQuiz } from "@/lib/actions/quiz.actions";
import { format } from "date-fns";
import { MotionButton } from "../shared/motion-button";
import { toast } from "sonner";
import { handlePlayAudio } from "@/lib/utils/handlePlayAudio";
import { useAIOperation } from "@/lib/hooks/use-ai-usage";
import { quizCreditUnits } from "@/lib/ai-usage/contract";

const QuizIntro = ({
  wordsToQuizCount,
  estimatedTime,
  specificWords,
}: {
  wordsToQuizCount: number;
  estimatedTime: number;
  specificWords?: string[];
}) => {
  const [isPending, startTransition] = useTransition();
  const router = useRouter();
  const [progress, setProgress] = useState(0);
  const [showIncompleteDialog, setShowIncompleteDialog] = useState(false);
  const quizModesTitleId = useId();
  const ai = useAIOperation("QUIZ_GENERATION");
  const requiredCredits =
    ai.cost === undefined
      ? undefined
      : ai.cost * quizCreditUnits(wordsToQuizCount);

  // Simulated progress logic
  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (isPending) {
      setProgress(0);
      interval = setInterval(() => {
        setProgress((prev) => {
          if (prev >= 96) return prev; // Hold at 92% until the server actually responds
          const increment = prev < 40 ? 8 : prev < 70 ? 6 : 2;
          return prev + increment;
        });
      }, 400);
    } else {
      setProgress(0);
    }
    return () => clearInterval(interval);
  }, [isPending]);

  const handleStartQuiz = (enhanced = false) => {
    const audio = new Audio("/sounds/loading.mp3");
    handlePlayAudio(audio, {
      loop: true,
    });
    startTransition(async () => {
      try {
        const result = enhanced
          ? await ai.run([wordsToQuizCount, specificWords], (key) =>
              createAIQuizSession(key, wordsToQuizCount, specificWords),
            )
          : await createQuizSession(wordsToQuizCount, specificWords);
        if (result.success && result.quizId) {
          router.push(`/quizzes/${result.quizId}`);
          localStorage.removeItem("incompleteQuizId");
        } else {
          toast.error(result.message || "Failed to start quiz session.");
        }
      } catch (error) {
        toast.error(
          error instanceof Error
            ? error.message
            : "Failed to start quiz session.",
        );
      } finally {
        audio.pause();
      }
    });
  };

  const { data: incompleteQuiz } = useQuery({
    queryKey: ["latestIncompleteQuiz"],
    queryFn: async () => {
      const quiz = await getLatestIncompleteQuiz();
      const storedQuizId = localStorage.getItem("incompleteQuizId");
      if (quiz && quiz.id !== storedQuizId) {
        setShowIncompleteDialog(true);
      }
      return quiz;
    },
    enabled: true,
  });

  const handleContinue = () => {
    if (incompleteQuiz) {
      router.push(`/quizzes/${incompleteQuiz.id}`);
      localStorage.removeItem("incompleteQuizId");
    }
  };

  const handleStartNew = async () => {
    if (incompleteQuiz && incompleteQuiz.answeredCount === 0) {
      await deleteQuiz(incompleteQuiz.id);
    }
    localStorage.setItem(
      "incompleteQuizId",
      incompleteQuiz ? incompleteQuiz.id : "",
    );
    setShowIncompleteDialog(false);
  };

  if (wordsToQuizCount === 0) {
    return (
      <div className="flex flex-col justify-center items-center gap-4 h-full rounded-[24px] shadow-[0px_4px_20px_0px_rgba(0,0,0,0.1)] p-4 text-center">
        <p className="text-2xl font-semibold">No words to quiz!</p>
        <p className="text-muted-foreground">
          Add some new words or start learning existing ones to generate a quiz.
        </p>
        <Button asChild>
          <Link href="/words">Go to Word List</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col justify-center items-center gap-4 h-full rounded-[24px] shadow-[0px_4px_20px_0px_rgba(0,0,0,0.1)] p-4 text-center">
      <h1 className="text-2xl font-bold">Ready for a Quiz?</h1>
      <Image
        src={quizIllustration}
        alt="illustratioin"
        className="w-full rounded-2xl"
      />
      <div className="text-muted-foreground text-center">
        <p>You have {wordsToQuizCount} words ready to be quizzed.</p>
        <p className="text-sm">
          (Approx. {estimatedTime} {estimatedTime > 1 ? "minutes" : "minute"})
        </p>
      </div>
      <div className="w-full gap-2 flex flex-col items-center">
        <MotionButton
          onClick={() => handleStartQuiz()}
          size="lg"
          isLoading={isPending}
          className="relative overflow-hidden"
          variant={"magic"}
        >
          {isPending
            ? `Preparing quiz (${Math.floor(progress)}%)...`
            : "Start Standard Quiz"}
        </MotionButton>
        {wordsToQuizCount <= 20 && (
          <div className="flex max-w-full items-center justify-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-auto min-h-10 min-w-0 shrink flex-wrap gap-x-3 gap-y-1 py-2 whitespace-normal"
              disabled={isPending}
              onClick={() => handleStartQuiz(true)}
            >
              <span>Generate AI Quiz</span>
              <AICreditBadge kind="cost" credits={requiredCredits} />
            </Button>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="rounded-full text-muted-foreground"
                  aria-label="Compare Standard and AI quizzes"
                >
                  <Info aria-hidden="true" className="size-4" />
                </Button>
              </PopoverTrigger>
              <PopoverContent
                aria-labelledby={quizModesTitleId}
                align="end"
                collisionPadding={12}
                sideOffset={8}
                className="w-80 max-w-[calc(100vw-2rem)] space-y-3 text-start text-sm"
              >
                <h2 id={quizModesTitleId} className="font-semibold">
                  Compare quiz modes
                </h2>
                <dl className="space-y-2">
                  <div>
                    <dt className="font-medium">Standard Quiz · Free</dt>
                    <dd className="text-muted-foreground">
                      Builds questions from your saved definitions, examples,
                      and vocabulary.
                    </dd>
                  </div>
                  <div>
                    <dt className="font-medium">AI Quiz · Up to 20 words</dt>
                    <dd className="text-muted-foreground">
                      Rephrases typing clues and can suggest different wrong choices
                      for multiple-choice questions. The credit cost is shown before
                      you start.
                    </dd>
                  </div>
                </dl>
                <p className="text-muted-foreground">
                  Both modes use the same rules for matching questions and scoring.
                </p>
              </PopoverContent>
            </Popover>
          </div>
        )}
        {ai.remaining !== undefined && (
          <div role="status">
            <AICreditBadge kind="balance" credits={ai.remaining} warning={ai.warning} />
          </div>
        )}
        {isPending && (
          <div className="bg-muted h-1.5 rounded-full overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-500 ease-out"
              style={{ width: `${progress}%` }}
            />
          </div>
        )}
      </div>

      <AlertDialog
        open={showIncompleteDialog}
        onOpenChange={setShowIncompleteDialog}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Incomplete Quiz Found</AlertDialogTitle>
            <AlertDialogDescription>
              You have an unfinished quiz from{" "}
              {incompleteQuiz &&
                format(new Date(incompleteQuiz.createdAt), "PPP")}
              . Would you like to continue it or start a new one?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={handleStartNew}>
              Start New Quiz
            </AlertDialogCancel>
            <AlertDialogAction onClick={handleContinue}>
              Continue Quiz
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default QuizIntro;
