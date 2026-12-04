import type { FilterFn } from "@tanstack/react-table";
import type { WordWithMeanings } from "../add-word/add-word-form";

export const filterWordCefr: FilterFn<WordWithMeanings> = (row, _columnId, values: string[]) => {
  const { meanings } = row.original;
  return !values?.length ||
    (!meanings.length && values.includes("none")) ||
    meanings.some(({ cefrLevel }) => values.includes(cefrLevel || "none"));
};

export const filterWordPartOfSpeech: FilterFn<WordWithMeanings> = (row, _columnId, values: string[]) =>
  !values?.length || row.original.meanings.some(({ partOfSpeech }) => values.includes(partOfSpeech ?? ""));

export const filterWordMastery: FilterFn<WordWithMeanings> = (row, _columnId, values: string[]) =>
  !values?.length || values.includes(row.original.masteryLevel);

export const filterWordCreationMethod: FilterFn<WordWithMeanings> = (row, _columnId, values?: string[]) =>
  !values?.length || values.includes(row.original.creationMethod);
