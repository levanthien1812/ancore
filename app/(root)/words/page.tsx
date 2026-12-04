"use client";

import WordList from "@/components/word-list/word-list";
import { getWordListByFilter, getAllWords } from "@/lib/actions/word.actions";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { QUERY_KEY } from "@/lib/constants/queryKey";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_WORDS_PER_FETCH,
  LIMIT_WORDS_COUNT_STOP_EXPLORING,
} from "@/lib/constants/constant";
import { useState } from "react";
import WordSuggestion from "@/components/word-list/word-suggestion";
import AddOrEditWord from "@/components/add-word/add-word";
import { MotionButton } from "@/components/shared/motion-button";
import { useLayoutStore } from "@/lib/stores/layout-store";
import { ArrowBigDownDash, ArrowDownFromLine } from "lucide-react";

const WordsPage = () => {
  const [isExploring, setIsExploring] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = [QUERY_KEY.GET_WORDS];

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    error,
  } = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam = 1 }: { pageParam?: number | "all" }) => {
      try {
        if (pageParam === "all") {
          const allWords = await getAllWords();
          return {
            words: allWords,
            totalCount: allWords.length,
            isAll: true,
          };
        }

        const result = await getWordListByFilter({
          page: pageParam as number,
          limit: DEFAULT_WORDS_PER_FETCH,
        });
        return {
          ...result,
          isAll: false,
        };
      } catch (err) {
        console.error("Failed to fetch words:", err);
        throw err;
      }
    },
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.isAll) return undefined;

      const currentFetchedCount = allPages.reduce(
        (acc, page) => acc + page.words.length,
        0,
      );
      if (currentFetchedCount >= lastPage.totalCount) return undefined;
      return lastPage.words.length === DEFAULT_WORDS_PER_FETCH
        ? allPages.length + 1
        : undefined;
    },
    initialPageParam: 1 as number | "all",
  });

  const [isFetchingAll, setIsFetchingAll] = useState(false);

  const handleFetchAll = async () => {
    setIsFetchingAll(true);
    try {
      const allWords = await getAllWords();
      queryClient.setQueryData(queryKey, {
        pages: [
          {
            words: allWords,
            totalCount: allWords.length,
            isAll: true,
          },
        ],
        pageParams: ["all"],
      });
    } catch (err) {
      console.error("Failed to fetch all words:", err);
    } finally {
      setIsFetchingAll(false);
    }
  };

  const allWords = data?.pages.flatMap((page) => page.words) || [];
  const totalCount = data?.pages[0]?.totalCount || 0;
  const { mode } = useLayoutStore();

  if (isLoading) {
    return (
      <div className="container mx-auto space-y-2 p-4">
        <h2 className="text-3xl">Word list</h2>
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <Skeleton className="h-7 w-20" />
            <Skeleton className="h-7 w-20" />
          </div>
          <Skeleton className="h-8 w-16" />
        </div>
        <div className="flex items-center justify-between">
          <Skeleton className="h-10 w-48" />
          <div className="flex items-center space-x-2">
            <Skeleton className="h-10 w-24" />
            <Skeleton className="h-10 w-52" />
            <Skeleton className="h-10 w-28" />
          </div>
        </div>

        <div className="mt-4">
          {mode === "list" && (
            <div className="space-y-2">
              {Array.from({ length: 10 }).map((_, index) => (
                <Skeleton className="h-12 w-full" key={index} />
              ))}
            </div>
          )}
          {mode === "grid" && (
            <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-2">
              {Array.from({ length: 20 }).map((_, index) => (
                <Skeleton className="h-36 sm:h-32 w-full" key={index} />
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="container mx-auto space-y-2 p-4">
        <h2 className="text-3xl">Word list</h2>
        <p className="text-red-500">
          Failed to load word list:{" "}
          {error instanceof Error ? error.message : "Unknown error"}
        </p>
      </div>
    );
  }

  if (allWords.length === 0) {
    return (
      <div className="container mx-auto space-y-2 p-4">
        <h2 className="text-3xl">Word list</h2>
        <div className="flex flex-col justify-center items-center gap-4 h-full border rounded-lg p-4 text-center">
          <p className="text-muted-foreground text-2xl">No words found.</p>
          <p className="text-muted-foreground">
            Try adding some new words or adjusting your search/filter to find
            what you&apos;re looking for.
          </p>
          <AddOrEditWord />
          <WordSuggestion />
        </div>
      </div>
    );
  }

  return (
    <div className="container mx-auto space-y-2 p-4">
      <h2 className="text-3xl">Word list</h2>
      <WordList
        words={allWords}
        totalCount={totalCount}
        hasNextPage={hasNextPage}
        onFetchNextPage={fetchNextPage}
        onFetchAllWords={handleFetchAll}
        isFetchingNextPage={isFetchingNextPage}
        isFetchingAll={isFetchingAll}
      />
      {hasNextPage && (
        <div className="mt-4 flex flex-col sm:flex-row gap-2">
          <Button
            variant={"outline"}
            onClick={() => fetchNextPage()}
            className="w-full sm:w-auto"
            isLoading={isFetchingNextPage}
            disabled={isFetchingAll || isFetchingNextPage}
          >
            <ArrowDownFromLine width={16} />
            {isFetchingNextPage ? "Loading..." : "Load more words"}
          </Button>
          {/* Fetch all words button */}
          <Button
            variant={"outline"}
            onClick={handleFetchAll}
            className="w-full sm:w-auto"
            isLoading={isFetchingAll}
            disabled={isFetchingNextPage || isFetchingAll}
          >
            <ArrowBigDownDash width={16} />
            {isFetchingAll ? "Loading all..." : "Fetch all words"}
          </Button>
        </div>
      )}
      {totalCount <= LIMIT_WORDS_COUNT_STOP_EXPLORING && (
        <MotionButton
          onClick={() => setIsExploring(!isExploring)}
          size="lg"
          variant={"magic"}
        >
          {isExploring ? " ❌ Close" : "🌍 Explore words"}
        </MotionButton>
      )}
      {isExploring && (
        <WordSuggestion existingWords={allWords.map((word) => word.word)} />
      )}
    </div>
  );
};

export default WordsPage;
