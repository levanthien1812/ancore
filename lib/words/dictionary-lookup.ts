import { queryOptions, type QueryClient } from "@tanstack/react-query";
import type { DictionaryResult } from "./dictionary-data";

export function dictionaryLookupOptions(word: string) {
  const headword = word.trim().toLowerCase();
  return queryOptions({
    queryKey: ["free-dictionary", headword],
    queryFn: async ({ signal }): Promise<DictionaryResult> => {
      const params = new URLSearchParams({ w: headword });
      const response = await fetch(`/api/dictionary?${params}`, { signal });
      if (!response.ok) throw new Error(`Dictionary lookup failed (${response.status})`);
      return response.json();
    },
    staleTime: 30 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
    retry: false,
  });
}

export async function lookupSelectedDictionaryWord(
  queryClient: QueryClient,
  word: string,
  selection: AbortSignal,
) {
  try {
    const result = await queryClient.fetchQuery(dictionaryLookupOptions(word));
    if (!selection.aborted) return { result };
  } catch {
    if (!selection.aborted) return { failed: true } as const;
  }
}
