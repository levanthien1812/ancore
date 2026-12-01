"use client";
import ReviewWordCard from "@/components/review/review-word-card";
import {
  Carousel,
  CarouselContent,
  CarouselItem,
} from "@/components/ui/carousel";
import type { CarouselApi } from "@/components/ui/carousel";
import { WordWithMeanings } from "../add-word/add-word-form";
import { useEffect, useRef, useState, useTransition } from "react";
import { cn } from "@/lib/utils";
import { updateReviewSession } from "@/lib/actions/review.actions";
import { handlePlayPronunciation } from "@/lib/utils/handlePlayAudio";
import { Button } from "../ui/button";
import ReviewSummary from "./review-summary";
import { StudySessionWithWordReviews } from "@/lib/type";
import { ReviewPerformance } from "@prisma/client";
import { useCurrentUser } from "@/lib/hooks/use-current-user";
import { useIsMutating } from "@tanstack/react-query";

const ReviewCarousel = ({
  words,
  onReviewMore,
  studySessionId,
}: {
  words: WordWithMeanings[];
  onReviewMore: () => void;
  studySessionId: string | null;
}) => {
  const [api, setApi] = useState<CarouselApi>();
  const [current, setCurrent] = useState(0);
  const [startTime] = useState(new Date());
  const [isPending, startTransition] = useTransition();
  const isSavingWord =
    useIsMutating({ mutationKey: ["updateWordReview"] }) > 0;
  const [sessionFinished, setSessionFinished] = useState(false);
  const [studySession, setStudySession] =
    useState<StudySessionWithWordReviews | null>(null);
  const { data: user } = useCurrentUser();
  const [reviewQueue, setReviewQueue] = useState(words);
  const reviewedWordIdsRef = useRef<Set<string>>(new Set());
  const [reviewedCount, setReviewedCount] = useState(0);

  useEffect(() => {
    if (!api) {
      return;
    }

    // Set initial value
    const updateCurrent = () => {
      setCurrent(api.selectedScrollSnap());
    };

    updateCurrent();

    // Listen for slide changes
    const onSelect = () => {
      setCurrent(api.selectedScrollSnap());
    };

    api.on("select", onSelect);

    // Cleanup listener on component unmount
    return () => {
      api.off("select", onSelect);
    };
  }, [api]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!sessionFinished) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    const handleInternalNavigation = (e: MouseEvent) => {
      if (sessionFinished) return;

      const target = e.target as HTMLElement;
      const anchor = target.closest("a");
      const tabTrigger = target.closest('[role="tab"]');

      if (anchor || tabTrigger) {
        const isConfirmed = window.confirm(
          "You have a review in progress. Are you sure you want to leave?",
        );
        if (!isConfirmed) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };

    window.addEventListener("beforeunload", handleBeforeUnload);
    document.addEventListener("click", handleInternalNavigation, true);

    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
      document.removeEventListener("click", handleInternalNavigation, true);
    };
  }, [sessionFinished]);

  // Play pronunciation audio whenever the current word changes
  useEffect(() => {
    if (reviewQueue[current] && !sessionFinished) {
      handlePlayPronunciation(reviewQueue[current].word);
    }
  }, [current, reviewQueue, sessionFinished]);

  const handlePerformanceUpdate = (performance: ReviewPerformance) => {
    const currentWord = reviewQueue[current];
    if (!currentWord) return;

    reviewedWordIdsRef.current.add(currentWord.id);
    const wordsReviewedCount = reviewedWordIdsRef.current.size;
    setReviewedCount(wordsReviewedCount);

    const isForgotten = performance === ReviewPerformance.Forgot;
    // Only allow words from the original batch to be re-queued.
    // This ensures that "extra" words are only shown once, even if forgotten again.
    const isOriginalWord = current < words.length;
    const shouldRepeat =
      isForgotten && user?.settings?.autoRepeatForgottenWords && isOriginalWord;

    if (shouldRepeat) {
      setReviewQueue((prev) => [...prev, currentWord]);
    }

    // Update session progress after each word to handle mid-session exits
    const durationSeconds = Math.floor(
      (new Date().getTime() - startTime.getTime()) / 1000,
    );
    if (studySessionId) {
      updateReviewSession(studySessionId, {
        durationSeconds,
        wordsReviewedCount,
      });
    }
  };

  const handleFinishSession = () => {
    const durationSeconds = Math.floor(
      (new Date().getTime() - startTime.getTime()) / 1000,
    );
    const wordsReviewedCount = reviewedWordIdsRef.current.size;

    startTransition(async () => {
      if (studySessionId) {
        const studySession = await updateReviewSession(studySessionId, {
          durationSeconds,
          wordsReviewedCount,
        });
        setStudySession(studySession);
      } else {
        onReviewMore();
        return;
      }

      setSessionFinished(true);
    });
  };

  const canViewSummary =
    reviewedCount === words.length &&
    (reviewQueue.length === words.length || current === reviewQueue.length - 1);
  const canFinishEarly = reviewedCount > 0 && !canViewSummary;

  if (sessionFinished && studySession) {
    return (
      <ReviewSummary studySession={studySession} onReviewMore={onReviewMore} />
    );
  }
  if (sessionFinished) return null;
  if (words.length === 0) return null;

  return (
    <div className="relative h-full">
      <div className="flex gap-1">
        {reviewQueue.map((word, index) => (
          <div
            key={`${word.id}-${index}`}
            className={cn("h-1 rounded-full flex-1", {
              "bg-primary/90": index === current,
              "bg-muted": index !== current,
            })}
          ></div>
        ))}
      </div>
      <Carousel
        className="mt-1 h-full"
        setApi={setApi}
        opts={{ watchDrag: false }}
      >
        <CarouselContent className="h-full">
          {reviewQueue.map((word, index) => (
            <CarouselItem key={`${word.id}-${index}`} className="h-full">
              <ReviewWordCard
                word={word}
                onPerformanceUpdate={handlePerformanceUpdate}
                studySessionId={studySessionId ?? undefined}
                isRepeated={index + 1 > words.length}
              />
            </CarouselItem>
          ))}
        </CarouselContent>
        {/* <CarouselNext />
        <CarouselPrevious /> */}
      </Carousel>
      <div className="mt-4 px-8 flex justify-center absolute top-0 right-0 gap-2 items-center w-full">
        <p className="text-white text-sm">
          {current + 1} of {reviewQueue.length}
        </p>
        {(canFinishEarly || canViewSummary) && (
          <Button
            onClick={handleFinishSession}
            isLoading={isPending}
            disabled={isPending || isSavingWord}
            variant="outline"
            size={"sm"}
          >
            {isPending
              ? "Saving..."
              : canViewSummary
                ? "View Summary"
                : "Finish Session"}
          </Button>
        )}
      </div>
    </div>
  );
};

export default ReviewCarousel;
