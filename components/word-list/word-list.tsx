"use client";
import React, { useEffect } from "react";
import { WordWithMeanings } from "../add-word/add-word-form";
import WordTable from "./word-table";
import WordDialog from "../word-card/word-dialog";
import { LayoutGrid, Rows4 } from "lucide-react";
import WordGrid from "./word-grid";
import { useLayoutStore } from "@/lib/stores/layout-store";
import { handlePlayPronunciation } from "@/lib/utils/handlePlayAudio";

const WordList = ({
  words,
  totalCount,
  hasNextPage = false,
  onFetchNextPage,
  onFetchAllWords,
  isFetchingNextPage = false,
  isFetchingAll = false,
}: {
  words: WordWithMeanings[];
  totalCount: number;
  hasNextPage?: boolean;
  onFetchNextPage?: () => void;
  onFetchAllWords?: () => void;
  isFetchingNextPage?: boolean;
  isFetchingAll?: boolean;
}) => {
  const [selectedIndex, setSelectedIndex] = React.useState<number | null>(null);
  const [globalFilter, setGlobalFilter] = React.useState("");
  const [debouncedGlobalFilter, setDebouncedGlobalFilter] = React.useState("");
  const [searchFields, setSearchFields] = React.useState({
    word: true,
    definitions: true,
    usageNotes: false,
    examples: false,
  });

  const word = selectedIndex !== null ? words[selectedIndex] : undefined;
  const { mode, setMode } = useLayoutStore();

  const handleTitleClick = React.useCallback((index: number) => {
    setSelectedIndex(index);
  }, []);

  useEffect(() => {
    if (selectedIndex !== null && words[selectedIndex]) {
      handlePlayPronunciation(words[selectedIndex].word);
    }
  }, [selectedIndex, words]);

  // Debounce search input - wait 800ms after user stops typing
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedGlobalFilter(globalFilter);
    }, 800);

    return () => clearTimeout(timer);
  }, [globalFilter]);

  useEffect(() => {
    if (
      !isFetchingNextPage &&
      !isFetchingAll &&
      (onFetchAllWords || onFetchNextPage)
    ) {
      // Count how many words match the current search
      const filteredCount = words.filter((word) => {
        const searchLower = debouncedGlobalFilter.toLowerCase();
        if (!searchLower) return true;

        const matchWord =
          searchFields.word && word.word.toLowerCase().includes(searchLower);
        const matchDefinition =
          searchFields.definitions &&
          word.meanings.some((m) =>
            m.definition.toLowerCase().includes(searchLower),
          );
        const matchUsage =
          searchFields.usageNotes &&
          word.meanings.some((m) =>
            m.usageNotes?.toLowerCase().includes(searchLower),
          );
        const matchExamples =
          searchFields.examples &&
          word.meanings.some((m) =>
            m.examples?.some((e) => e.toLowerCase().includes(searchLower)),
          );

        return matchWord || matchDefinition || matchUsage || matchExamples;
      }).length;

      // If no results found but there are more pages, fetch all words directly
      if (filteredCount === 0 && hasNextPage && debouncedGlobalFilter.trim()) {
        if (onFetchAllWords) {
          onFetchAllWords();
        } else if (onFetchNextPage) {
          onFetchNextPage();
        }
      }
    }
  }, [
    debouncedGlobalFilter,
    hasNextPage,
    isFetchingNextPage,
    isFetchingAll,
    onFetchNextPage,
    onFetchAllWords,
    words,
    searchFields,
  ]);

  const isLoadingAll = isFetchingNextPage || isFetchingAll;

  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-4 text-sm text-muted-foreground">
          <p>
            Loaded:{" "}
            <span className="text-primary-2 font-bold text-lg">
              {words.length}
            </span>
          </p>
          <p>
            Total:{" "}
            <span className="text-primary-2 font-bold text-lg">
              {totalCount}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-gray-100 rounded-sm bg-opacity-30">
          <button
            className="cursor-pointer p-1 rounded hover:bg-gray-200 group"
            onClick={() => setMode("list")}
            title="Table view"
          >
            <Rows4
              width={18}
              height={18}
              color={mode === "list" ? "#3b82f6" : "#000"}
              className={`group-hover:text-primary`}
            />
          </button>
          <button
            className="cursor-pointer p-1 rounded hover:bg-gray-200 group"
            onClick={() => setMode("grid")}
            title="Grid view"
          >
            <LayoutGrid
              width={18}
              height={18}
              color={mode === "grid" ? "#3b82f6" : "#000"}
              className={`group-hover:text-primary`}
            />
          </button>
        </div>
      </div>
      {mode === "grid" && (
        <WordGrid
          words={words}
          onClickTitle={handleTitleClick}
          globalFilter={globalFilter}
          onGlobalFilterChange={setGlobalFilter}
          isLoadingAll={isLoadingAll}
          searchFields={searchFields}
          onSearchFieldsChange={setSearchFields}
        />
      )}
      {mode === "list" && (
        <WordTable
          words={words}
          onClickTitle={handleTitleClick}
          globalFilter={globalFilter}
          onGlobalFilterChange={setGlobalFilter}
          isLoadingAll={isLoadingAll}
          searchFields={searchFields}
          onSearchFieldsChange={setSearchFields}
        />
      )}
      {word && (
        <WordDialog
          selectedIndex={selectedIndex}
          setSelectedIndex={setSelectedIndex}
          totalWord={words.length}
          word={word}
        />
      )}
    </div>
  );
};

export default WordList;
