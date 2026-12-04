import { normalizeDictionaryResponse } from "./dictionary-data";

export async function fetchDictionaryEntry(word: string, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(8000);
  const response = await fetch(
    `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
    { signal: signal ? AbortSignal.any([signal, timeout]) : timeout },
  );
  if (response.status === 404) return { word, meanings: [] };
  if (!response.ok) throw new Error(`Dictionary lookup failed (${response.status})`);

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new Error("Invalid dictionary response");
  return normalizeDictionaryResponse(payload, word);
}
