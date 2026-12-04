import assert from "node:assert/strict";
import test from "node:test";
import { QueryClient } from "@tanstack/react-query";
import { GET as getDictionary } from "../../app/api/dictionary/route";
import { INITIAL_MEANING } from "../constants/initial-values";
import { saveWordSchema } from "../validators/word.validators";
import { dictionaryMeaningFields, normalizeDictionaryResponse } from "./dictionary-data";
import { lookupSelectedDictionaryWord } from "./dictionary-lookup";
import { fetchDictionaryEntry } from "./dictionary-provider";
import { pronunciationFilenameHints, pronunciationKey } from "./dictionary-pronunciation";
import {
  dictionarySelectAllState,
  dictionarySelectionPronunciation,
  planDictionaryImport,
  selectedDictionaryFields,
  updateDictionarySelection,
} from "./dictionary-selection";

const audioUrl = (filename: string) => `https://api.dictionaryapi.dev/media/pronunciations/en/${filename}.mp3`;
const noun = (...definitions: string[]) => ({
  partOfSpeech: "noun",
  definitions: definitions.map((definition) => ({ definition })),
});

test("normalizes a single definition with its example, IPA, recording and attribution", () => {
  const url = audioUrl("sample-us");
  const sourceUrl = "https://en.wiktionary.org/wiki/sample";
  const result = normalizeDictionaryResponse([{
    word: "sample",
    phonetics: [{
      text: " /ˈsæmpəl/ ",
      audio: url.replace("https:", ""),
      sourceUrl: "https://commons.wikimedia.org/wiki/File:Sample.ogg",
      license: { name: "CC BY 3.0" },
    }],
    meanings: [{
      partOfSpeech: " N. ",
      synonyms: ["specimen"],
      definitions: [{
        definition: " A representative part. ",
        example: " A sample of the product. ",
        synonyms: ["example"],
        antonyms: ["whole"],
      }],
    }],
    sourceUrls: [sourceUrl],
    license: { name: "CC BY-SA 3.0", url: "https://creativecommons.org/licenses/by-sa/3.0" },
  }], "sample");

  assert.equal(result.word, "sample");
  assert.equal(result.meanings.length, 1);
  const [meaning] = result.meanings;
  const fields = dictionaryMeaningFields(meaning);
  assert.equal(fields.partOfSpeech, "noun");
  assert.equal(fields.definition, "A representative part.");
  assert.equal(fields.pronunciation, "/ˈsæmpəl/");
  assert.deepEqual(fields.examples, ["A sample of the product."]);
  assert.equal(fields.synonyms, "example, specimen");
  assert.equal(fields.antonyms, "whole");
  assert.equal(meaning.preferredPronunciation?.audio, url);
  assert.equal(meaning.preferredPronunciation?.license?.name, "CC BY 3.0");
  assert.deepEqual(meaning.sources[0].urls, [sourceUrl]);
  assert.equal(meaning.sources[0].license?.name, "CC BY-SA 3.0");
  assert.equal(fields.cefrLevel, undefined);
  assert.equal(saveWordSchema.safeParse({ word: result.word, meanings: [fields] }).success, true);
});

test("processes every entry, keeps same-POS senses distinct and merges duplicate definitions", () => {
  const result = normalizeDictionaryResponse([
    { meanings: [noun("A written account.", "A musical release.")] },
    { meanings: [
      { partOfSpeech: "n", definitions: [{ definition: "a  written account", example: "Keep a record." }] },
      { partOfSpeech: "verb", definitions: [{ definition: "To make a record." }] },
    ] },
  ], "record");

  assert.deepEqual(result.meanings.map(({ partOfSpeech, definition }) => [partOfSpeech, definition]), [
    ["noun", "A written account."],
    ["noun", "A musical release."],
    ["verb", "To make a record."],
  ]);
  assert.deepEqual(result.meanings[0].examples, ["Keep a record."]);
});

test("handles missing definitions, examples, audio, phonetics and text", () => {
  const result = normalizeDictionaryResponse([
    null,
    { meanings: [null, {
      definitions: [null, {}, { definition: " " }, { definition: "An entry without pronunciation." }],
    }] },
    { phonetic: "/wɪnd/", phonetics: [{ audio: "javascript:alert(0)" }], meanings: [noun("Moving air.")] },
    { phonetics: [{ audio: audioUrl("wind-2-us") }], meanings: [noun("A winding action.")] },
  ], "wind");

  const [missing, transcription, audio] = result.meanings.map((meaning) => dictionaryMeaningFields(meaning));
  assert.equal(missing.partOfSpeech, null);
  assert.equal(missing.pronunciation, null);
  assert.deepEqual(missing.examples, [""]);
  assert.equal(transcription.pronunciation, "/wɪnd/");
  assert.equal(result.meanings[1].preferredPronunciation?.audio, "");
  assert.equal(audio.pronunciation, null);
  assert.equal(result.meanings[2].preferredPronunciation?.audio, audioUrl("wind-2-us"));
  assert.deepEqual(normalizeDictionaryResponse({ meanings: [] }, "wind").meanings, []);
});

test("uses a later complete phonetic object ahead of partial objects and entry-level IPA", () => {
  const recording = audioUrl("sample-uk");
  const partialRecording = audioUrl("sample-us");
  const { meanings: [meaning] } = normalizeDictionaryResponse([{
    phonetic: "/entry/",
    phonetics: [
      { audio: partialRecording },
      { text: "/partial/", audio: " " },
      { text: " /complete/ ", audio: recording },
    ],
    meanings: [noun("One sense.")],
  }], "sample");

  assert.equal(meaning.preferredPronunciation?.text, "/complete/");
  assert.equal(meaning.preferredPronunciation?.audio, recording);
  assert.equal(meaning.pronunciations.length, 3);
});

test("prefers text-only to audio-only without combining fields or using entry IPA", () => {
  const recording = audioUrl("sample-uk");
  const normalize = (phonetics: unknown) => normalizeDictionaryResponse([{
    phonetic: " /entry/ ",
    phonetics,
    meanings: [noun("One sense.")],
  }], "sample").meanings[0];

  const audioOnly = { audio: recording, text: "   " };
  const withText = normalize([audioOnly, { text: "/text/", audio: "invalid-url" }]);
  assert.equal(withText.preferredPronunciation?.text, "/text/");
  assert.equal(withText.preferredPronunciation?.audio, "");

  const withoutText = normalize([undefined, {}, audioOnly]);
  assert.equal(withoutText.preferredPronunciation?.text, "");
  assert.equal(withoutText.preferredPronunciation?.audio, recording);
  assert.equal(withoutText.pronunciations.length, 1);

  for (const empty of [undefined, [], [null, {}, { text: "  ", audio: "" }]]) {
    const fallback = normalize(empty);
    assert.equal(fallback.preferredPronunciation?.text, "/entry/");
    assert.equal(fallback.preferredPronunciation?.audio, "");
  }
});

test("applies part-of-speech matching before ranking across entries for the same sense", () => {
  const sense = noun("A sample sense.");
  const matchingAudio = audioUrl("sample-noun-us");
  const { meanings: [meaning] } = normalizeDictionaryResponse([
    { phonetic: "/entry/", meanings: [sense] },
    { phonetics: [{ text: "/unlabeled/", audio: audioUrl("sample-uk") }], meanings: [sense] },
    {
      phonetics: [
        { text: "/verb/", audio: audioUrl("sample-verb-us") },
        { audio: matchingAudio },
      ],
      meanings: [sense],
    },
  ], "sample");

  assert.equal(meaning.preferredPronunciation?.audio, matchingAudio);
  assert.equal(meaning.preferredPronunciation?.text, "");
  assert.deepEqual(meaning.pronunciations.map((option) => option.audio), [
    audioUrl("sample-uk"), matchingAudio,
  ]);
});

test("uses whole filename tokens for explicit POS and preserves each recording's IPA", () => {
  for (const word of ["present", "record", "object"]) {
    const result = normalizeDictionaryResponse([{
      phonetics: [
        { text: "/initial/", audio: audioUrl(`en-${word}-noun-adj-uk`) },
        { text: "/final/", audio: audioUrl(`${word}-v-us`) },
      ],
      meanings: [
        noun("A noun sense."),
        { partOfSpeech: "ADJ.", definitions: [{ definition: "An adjective sense." }] },
        { partOfSpeech: "verb", definitions: [{ definition: "A verb sense." }] },
      ],
    }], word);
    assert.deepEqual(result.meanings.map((meaning) => meaning.preferredPronunciation?.text), [
      "/initial/", "/initial/", "/final/",
    ]);
    assert.equal(result.meanings[2].preferredPronunciation?.audio, audioUrl(`${word}-v-us`));
  }
  assert.deepEqual(pronunciationFilenameHints(audioUrl("noun-us"), "noun").partsOfSpeech, []);
});

test("keeps same-POS heteronyms separate from regional variants and allows a manual pairing", () => {
  const verb = { partOfSpeech: "verb", definitions: [{ definition: "To interpret writing." }] };
  const result = normalizeDictionaryResponse([
    { phonetics: [
      { text: "/ɹiːd/", audio: audioUrl("read-1-uk") },
      { text: "/ɹid/", audio: audioUrl("read-1-us") },
    ], meanings: [noun("An act of reading."), verb] },
    { phonetics: [{ text: "/ɹɛd/", audio: audioUrl("read-2-us") }], meanings: [verb] },
  ], "read");
  const [reading, read] = result.meanings;
  assert.equal(reading.preferredPronunciation?.text, "/ɹiːd/");
  assert.equal(reading.pronunciations.length, 2);
  assert.equal(read.preferredPronunciation, undefined);
  assert.equal(read.pronunciations.length, 3);
  assert.equal(dictionaryMeaningFields(read).pronunciation, null);
  assert.equal(dictionarySelectionPronunciation(read, undefined, false), undefined);
  assert.equal(dictionarySelectionPronunciation(read, undefined, true)?.audio, audioUrl("read-1-uk"));
  assert.equal(
    selectedDictionaryFields(result.meanings, new Set([read.id]), {})[0].pronunciation,
    read.pronunciations[0].text,
  );
  assert.equal(selectedDictionaryFields(result.meanings, new Set([read.id]), { [read.id]: "" })[0].pronunciation, null);
  assert.equal(selectedDictionaryFields(result.meanings, new Set([read.id]), {}, false)[0].pronunciation, null);
  assert.doesNotMatch(dictionaryMeaningFields(read).usageNotes!, /Pronunciation audio/);
  const [chosen] = selectedDictionaryFields(result.meanings, new Set([read.id]), {
    [read.id]: pronunciationKey(read.pronunciations[2]),
  });
  assert.equal(chosen.pronunciation, "/ɹɛd/");
  assert.equal(read.pronunciations[2].audio, audioUrl("read-2-us"));
});

test("same-POS senses in distinct entries use each entry's own pronunciation", () => {
  const { meanings } = normalizeDictionaryResponse([
    { phonetics: [{ text: "/lɛd/", audio: audioUrl("lead-us") }], meanings: [noun("A metal.")] },
    { phonetics: [{ text: "/liːd/", audio: audioUrl("lead-uk") }], meanings: [noun("A clue.")] },
  ], "lead");
  assert.deepEqual(meanings.map((meaning) => meaning.preferredPronunciation?.text), ["/lɛd/", "/liːd/"]);
  const ambiguous = normalizeDictionaryResponse([{
    phonetics: [
      { text: "/wɪnd/", audio: audioUrl("wind-verb-uk") },
      { text: "/waɪnd/", audio: audioUrl("wind-verb-us") },
    ],
    meanings: [{ partOfSpeech: "verb", definitions: [{ definition: "A sense." }] }],
  }], "wind");
  assert.equal(ambiguous.meanings[0].preferredPronunciation, undefined);
});

test("handles none, partial, all and cleared selection; imports only checked definitions", () => {
  const { meanings } = normalizeDictionaryResponse([{ meanings: [noun("First.", "Second.")] }], "sample");
  const ids = meanings.map((meaning) => meaning.id);
  const none = new Set<string>();
  assert.equal(dictionarySelectAllState(none.size, ids.length), false);
  assert.deepEqual(selectedDictionaryFields(meanings, none, {}), []);

  const partial = updateDictionarySelection(none, [ids[1]], true);
  assert.equal(dictionarySelectAllState(partial.size, ids.length), "indeterminate");
  assert.deepEqual(selectedDictionaryFields(meanings, partial, {}).map((meaning) => meaning.definition), ["Second."]);
  const all = updateDictionarySelection(partial, ids, true);
  assert.equal(dictionarySelectAllState(all.size, ids.length), true);
  assert.equal(dictionarySelectAllState(updateDictionarySelection(all, ids, false).size, ids.length), false);
  assert.equal(none.size, 0);
});

test("replaces only the default blank meaning and preserves manual, AI and Cambridge drafts", () => {
  const fields = { definition: "Imported.", partOfSpeech: "noun", examples: [""] };
  assert.deepEqual(planDictionaryImport([INITIAL_MEANING], [fields]), { additions: [fields], replace: true });
  const manual = { ...INITIAL_MEANING, examples: ["A draft example."] };
  const ai = { ...INITIAL_MEANING, definition: "AI definition.", cefrLevel: "B2" } as const;
  const cambridge = { ...INITIAL_MEANING, definition: "Cambridge definition.", guideWord: "guide" };
  for (const draft of [manual, ai, cambridge]) {
    assert.deepEqual(planDictionaryImport([draft], [fields]), { additions: [fields], replace: false });
  }
  const duplicate = { ...INITIAL_MEANING, definition: " imported ", partOfSpeech: "n" };
  assert.deepEqual(planDictionaryImport([duplicate], [fields]), { additions: [], replace: false });
});

test("handles API not found, HTTP errors, invalid JSON and a network failure", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 404 }));
  assert.deepEqual(await fetchDictionaryEntry("absent"), { word: "absent", meanings: [] });
  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  await assert.rejects(fetchDictionaryEntry("absent"), /503/);
  fetch.mock.mockImplementation(async () => Response.json({ unexpected: true }));
  await assert.rejects(fetchDictionaryEntry("absent"), /Invalid dictionary response/);
  fetch.mock.mockImplementation(async () => new Response("<html>"));
  await assert.rejects(fetchDictionaryEntry("absent"), SyntaxError);
  fetch.mock.mockImplementation(async () => { throw new TypeError("Network failure"); });
  await assert.rejects(fetchDictionaryEntry("absent"), /Network failure/);
});

test("serves normalized responses from the same-origin route and maps provider failures", async (t) => {
  const fetch = t.mock.method(globalThis, "fetch", async () =>
    Response.json([{ meanings: [noun("An entrance.")] }]),
  );
  const request = new Request("https://ancore.test/api/dictionary?w=%20ENTRY%20");
  const blank = await getDictionary(new Request("https://ancore.test/api/dictionary?w=%20"));
  assert.equal(blank.status, 400);
  assert.equal(fetch.mock.callCount(), 0);

  const success = await getDictionary(request);
  const result = await success.json();
  assert.equal(result.word, "entry");
  assert.equal(result.meanings[0].definition, "An entrance.");
  assert.equal(fetch.mock.calls[0].arguments[0], "https://api.dictionaryapi.dev/api/v2/entries/en/entry");

  fetch.mock.mockImplementation(async () => new Response(null, { status: 404 }));
  assert.deepEqual(await (await getDictionary(request)).json(), { word: "entry", meanings: [] });
  fetch.mock.mockImplementation(async () => new Response(null, { status: 503 }));
  assert.equal((await getDictionary(request)).status, 502);
});

test("caches previous lookups while ignoring stale responses and stale errors", async (t) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
  t.after(() => client.clear());
  const waiting = new Map<string, { resolve: (response: Response) => void; reject: (error: Error) => void }>();
  const fetch = t.mock.method(globalThis, "fetch", (url: string) =>
    new Promise<Response>((resolve, reject) => {
      const word = new URL(url, "https://ancore.test").searchParams.get("w")!;
      waiting.set(word, { resolve, reject });
    }),
  );
  const original = new AbortController();
  const stale = lookupSelectedDictionaryWord(client, "record", original.signal);
  original.abort();
  const current = lookupSelectedDictionaryWord(client, "lead", new AbortController().signal);
  waiting.get("lead")!.resolve(Response.json(normalizeDictionaryResponse([{ meanings: [noun("A clue.")] }], "lead")));
  assert.equal((await current)?.result?.word, "lead");
  waiting.get("record")!.resolve(Response.json(normalizeDictionaryResponse([{ meanings: [noun("A written account.")] }], "record")));
  assert.equal(await stale, undefined);
  const cached = await lookupSelectedDictionaryWord(client, " RECORD ", new AbortController().signal);
  assert.equal(cached?.result?.meanings[0].definition, "A written account.");
  assert.equal(fetch.mock.callCount(), 2);

  const draft = new AbortController();
  const staleError = lookupSelectedDictionaryWord(client, "wind", draft.signal);
  draft.abort();
  waiting.get("wind")!.reject(new TypeError("Network failure"));
  assert.equal(await staleError, undefined);

  const failure = lookupSelectedDictionaryWord(client, "wind", new AbortController().signal);
  waiting.get("wind")!.reject(new TypeError("Network failure"));
  assert.deepEqual(await failure, { failed: true });
});
