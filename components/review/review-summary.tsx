"use client";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import CompletionCelebration from "@/components/shared/completion-celebration";
import ProficiencyResults from "@/components/shared/proficiency-results";
import { getCurrentReviewStreak } from "@/lib/actions/review.actions";
import ReviewSummaryDetail from "./review-summary-detail";
import { StudySessionWithWordReviews } from "@/lib/type";
import { ArrowLeft, ArrowRight, Flame } from "lucide-react";

const ReviewSummary = ({
  studySession,
  onReviewMore,
}: {
  studySession: StudySessionWithWordReviews;
  onReviewMore: () => void;
}) => {
  const [celebrating, setCelebrating] = useState(true);
  const { data: streak = 0, isPending: isLoadingStreak } = useQuery({
    queryKey: ["currentReviewStreak", studySession.id],
    queryFn: () => getCurrentReviewStreak(),
    enabled: celebrating,
  });
  const reviewedWords = new Set(studySession.reviews.map(({ wordId }) => wordId));
  const proficiencyResults = studySession.reviews.flatMap(
    ({ id, word, wordLevelBefore, wordLevelAfter }) =>
      wordLevelBefore && wordLevelAfter
        ? [{ id, word: word.word, before: wordLevelBefore, after: wordLevelAfter }]
        : [],
  );

  return (
    <div className="flex flex-col items-center justify-center h-full">
      {celebrating && (
        <CompletionCelebration
          onDone={() => setCelebrating(false)}
          steps={[
            {
              title: "Review complete!",
              message: `You reviewed ${reviewedWords.size} ${reviewedWords.size === 1 ? "word" : "words"}. Every review helps your vocabulary stick.`,
            },
            {
              title: "Word proficiency",
              message: proficiencyResults.length
                ? "See the level recorded before and after each word review."
                : "No proficiency levels were recorded for this review.",
              content: proficiencyResults.length > 0 && (
                <ProficiencyResults results={proficiencyResults} />
              ),
            },
            {
              title: streak > 0 ? `${streak}-day review streak` : "Keep showing up",
              message: isLoadingStreak
                ? "Checking your review streak…"
                : streak > 1
                  ? "You’re building a habit. Come back tomorrow to keep your streak going."
                  : streak === 1
                    ? "Your streak starts today. Come back tomorrow for day two!"
                    : "Make time for another review tomorrow to build your streak.",
              content: <Flame aria-hidden="true" className="mx-auto size-14 fill-amber-100 text-orange-500 motion-safe:animate-bounce" />,
            },
          ]}
        />
      )}
      <div className="flex justify-between w-full">
        <Link href="/review">
          <Button variant="link" size="sm">
            <ArrowLeft width={16} />
            New session
          </Button>
        </Link>
        <Link href="/review?tab=history">
          <Button variant="link" size="sm">
            History
            <ArrowRight width={16} />
          </Button>
        </Link>
      </div>
      <Card className="w-full h-full">
        <CardHeader>
          <CardTitle className="text-center">Session Complete!</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <ReviewSummaryDetail studySession={studySession} />
          <div className="flex gap-4 justify-center pt-4">
            <Button onClick={onReviewMore}>Review more</Button>
            <Button variant="outline" asChild>
              <Link href="/">Go to Dashboard</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};

export default ReviewSummary;
