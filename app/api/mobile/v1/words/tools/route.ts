import { revalidatePath } from "next/cache";
import { DOMParser } from "linkedom";
import { z } from "zod";

import { allowAuthAttempt } from "@/lib/auth/auth-rate-limit";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { parseCambridgeDocument } from "@/lib/utils/cambridge-document";
import { autofillWord } from "@/lib/words/autofill";
import { suggestWords } from "@/lib/words/datamuse";
import { dictionaryMeaningFields } from "@/lib/words/dictionary-data";
import { fetchDictionaryEntry } from "@/lib/words/dictionary-provider";
import { pronunciationKey } from "@/lib/words/dictionary-pronunciation";
import { changeWords, findWordByText, removeWords } from "@/lib/words/library";
import { editableMeanings, requireWordUser, wordId, wordPatch, wordText } from "@/lib/words/mobile-words";
import { wordCollections } from "@/lib/words/suggestions";

const ids = z.array(wordId).min(1).max(10000);
const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("delete"), ids }),
  z.object({ action: z.literal("update"), ids, patch: wordPatch }),
  z.object({
    action: z.literal("autofill"),
    word: wordText,
    pos: z.string().max(50).optional(),
    avoidMeanings: z.array(z.string().max(2000)).max(30).optional(),
  }),
  z.object({ action: z.literal("cambridge"), html: z.string().min(1).max(100000) }),
]);

export const OPTIONS = mobilePreflight;

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const query = new URL(request.url).searchParams;
    if (query.get("mode") === "collections") return wordCollections(userId);
    const word = wordText.safeParse(query.get("word"));
    if (!word.success) rejectMobileRequest(422, "INVALID_INPUT");
    if (query.get("mode") === "exists") return findWordByText(userId, word.data);
    if (query.get("mode") === "suggest") return (await suggestWords(word.data)).slice(0, 8);
    if (query.get("mode") === "dictionary") {
      const result = await fetchDictionaryEntry(word.data.toLowerCase(), request.signal).catch(() =>
        rejectMobileRequest(502, "DICTIONARY_UNAVAILABLE"),
      );
      return {
        word: result.word,
        meanings: result.meanings.map((meaning) => ({
          id: meaning.id,
          fields: dictionaryMeaningFields(meaning),
          sources: meaning.sources,
          pronunciations: meaning.pronunciations.map((option) => ({
            id: pronunciationKey(option),
            text: option.text,
            audio: option.audio,
            region: option.region,
            sourceUrl: option.sourceUrl,
            license: option.license,
          })),
          preferredPronunciationId: meaning.preferredPronunciation && pronunciationKey(meaning.preferredPronunciation),
          suggestedPronunciationId: meaning.suggestedPronunciation && pronunciationKey(meaning.suggestedPronunciation),
        })),
      };
    }
    rejectMobileRequest(404, "UNKNOWN_OPERATION");
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const input = await readMobileInput(request, actionSchema, 512 * 1024);
    switch (input.action) {
      case "autofill": {
        if (!(await allowAuthAttempt("word-autofill", userId, 20))) rejectMobileRequest(429, "TOO_MANY_ATTEMPTS");
        const extra = input.pos || input.avoidMeanings?.length
          ? { pos: input.pos, avoidMeanings: input.avoidMeanings }
          : undefined;
        const result = await autofillWord(userId, input.word, extra);
        const meanings = editableMeanings(result?.meanings);
        if (!meanings.length) rejectMobileRequest(422, "NO_MEANINGS_GENERATED");
        return { word: result?.word ?? input.word, meanings };
      }
      case "cambridge": {
        const parsed = parseCambridgeDocument(new DOMParser().parseFromString(input.html, "text/html"));
        if (!parsed) rejectMobileRequest(422, "INVALID_DICTIONARY_CONTENT");
        const meanings = editableMeanings([{
          ...parsed, cefrLevel: parsed.cefr, partOfSpeech: parsed.pos, usageNotes: parsed.usages,
        }]);
        return { word: parsed.word, tags: parsed.tags, meanings };
      }
      case "delete":
        await removeWords(userId, input.ids);
        break;
      case "update":
        await changeWords(userId, input.ids, input.patch);
        break;
    }
    revalidatePath("/words");
    revalidatePath("/");
  });
}
