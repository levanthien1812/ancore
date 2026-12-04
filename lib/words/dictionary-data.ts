import type { SaveWordMeaningFormData } from "../validators/word.validators";
import {
  normalizeDictionaryPartOfSpeech,
  rankPronunciations,
  pronunciationFilenameHints,
  pronunciationKey,
  pronunciationOptions,
  type DictionaryLicense,
  type DictionaryPronunciation,
} from "./dictionary-pronunciation";

type DictionarySource = { urls: string[]; license?: DictionaryLicense };

export type DictionaryMeaning = {
  id: string;
  partOfSpeech: string;
  definition: string;
  examples: string[];
  synonyms: string[];
  antonyms: string[];
  pronunciations: DictionaryPronunciation[];
  preferredPronunciation?: DictionaryPronunciation;
  suggestedPronunciation?: DictionaryPronunciation;
  sources: DictionarySource[];
};

export type DictionaryResult = { word: string; meanings: DictionaryMeaning[] };

const text = (value: unknown) =>
  typeof value === "string" ? value.trim() : "";
const asRecord = (value: unknown) =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const records = (value: unknown) =>
  Array.isArray(value)
    ? value.map(asRecord).filter((item) => item !== undefined)
    : [];
const strings = (value: unknown) =>
  Array.isArray(value) ? value.map(text).filter(Boolean) : [];
const unique = (values: string[]) => [...new Set(values)];

function webUrl(value: unknown) {
  const raw = text(value);
  try {
    const url = new URL(raw.startsWith("//") ? `https:${raw}` : raw);
    return ["http:", "https:"].includes(url.protocol) &&
      !url.username &&
      !url.password
      ? url.href
      : "";
  } catch {
    return "";
  }
}

function readLicense(value: unknown): DictionaryLicense | undefined {
  const license = asRecord(value);
  const name = text(license?.name);
  const url = webUrl(license?.url);
  if (name || url) return { name, url };
}

function readPronunciations(
  entry: Record<string, unknown>,
  word: string,
  entryIndex: number,
) {
  const pronunciations: DictionaryPronunciation[] = [];
  for (const phonetic of records(entry.phonetics)) {
    const transcription = text(phonetic.text);
    const audio = webUrl(phonetic.audio);
    if (!transcription && !audio) continue;
    pronunciations.push({
      text: transcription,
      audio,
      sourceUrl: webUrl(phonetic.sourceUrl),
      license: readLicense(phonetic.license),
      entryIndex,
      ...pronunciationFilenameHints(audio, word),
    });
  }

  return pronunciations;
}

export const dictionaryMeaningKey = (
  partOfSpeech: string,
  definition: string,
) =>
  JSON.stringify([
    normalizeDictionaryPartOfSpeech(partOfSpeech),
    definition.trim().toLowerCase().replace(/\s+/g, " ").replace(/\.$/, ""),
  ]);

export function normalizeDictionaryResponse(
  payload: unknown,
  requestedWord: string,
): DictionaryResult {
  const meanings = new Map<string, DictionaryMeaning & {
    fallbacks: Map<string, DictionaryPronunciation>;
  }>();
  let word = requestedWord.trim();

  for (const [entryIndex, entry] of records(payload).entries()) {
    const entryWord = text(entry.word) || word;
    if (entryWord.toLowerCase() === requestedWord.trim().toLowerCase())
      word = entryWord;
    const source = {
      urls: unique(strings(entry.sourceUrls).map(webUrl).filter(Boolean)),
      license: readLicense(entry.license),
    };
    const entryPronunciations = readPronunciations(
      entry,
      entryWord,
      entryIndex,
    );
    const entryPhonetic = text(entry.phonetic);

    for (const group of records(entry.meanings)) {
      const partOfSpeech = normalizeDictionaryPartOfSpeech(
        text(group.partOfSpeech),
      );
      const definitions = records(group.definitions).filter((sense) =>
        text(sense.definition),
      );
      const senses = new Set(
        definitions.map((sense) =>
          dictionaryMeaningKey(partOfSpeech, text(sense.definition)),
        ),
      );
      const pronunciations = pronunciationOptions(
        entryPronunciations,
        partOfSpeech,
      );

      for (const sense of definitions) {
        const definition = text(sense.definition);
        const id = dictionaryMeaningKey(partOfSpeech, definition);
        const meaning = meanings.get(id) ?? {
          id,
          partOfSpeech,
          definition,
          examples: [],
          synonyms: [],
          antonyms: [],
          pronunciations: [],
          sources: [],
          fallbacks: new Map<string, DictionaryPronunciation>(),
        };
        meaning.examples = unique(
          meaning.examples.concat(
            [text(sense.example), ...strings(sense.examples)].filter(Boolean),
          ),
        );
        // Group-level relations describe the whole group. They belong to an
        // individual definition only when the group has a single distinct sense.
        const groupSynonyms = senses.size === 1 ? strings(group.synonyms) : [];
        const groupAntonyms = senses.size === 1 ? strings(group.antonyms) : [];
        meaning.synonyms = unique(
          meaning.synonyms.concat(strings(sense.synonyms), groupSynonyms),
        );
        meaning.antonyms = unique(
          meaning.antonyms.concat(strings(sense.antonyms), groupAntonyms),
        );
        for (const option of pronunciations) {
          const existing = meaning.pronunciations.find(
            (item) => pronunciationKey(item) === pronunciationKey(option),
          );
          if (existing) {
            existing.license ??= option.license;
            existing.sourceUrl ||= option.sourceUrl;
          } else {
            meaning.pronunciations.push({ ...option });
          }
        }
        if (!pronunciations.length && entryPhonetic) {
          meaning.fallbacks.set(entryPhonetic, {
            text: entryPhonetic,
            audio: "",
            sourceUrl: "",
            entryIndex,
            ...pronunciationFilenameHints("", entryWord),
          });
        }
        if (
          !meaning.sources.some(
            (item) => JSON.stringify(item) === JSON.stringify(source),
          )
        ) {
          meaning.sources.push(source);
        }
        meanings.set(id, meaning);
      }
    }
  }

  return {
    word,
    meanings: Array.from(meanings.values(), ({ fallbacks, ...meaning }) => {
      const pronunciations = meaning.pronunciations.length
        ? meaning.pronunciations
        : Array.from(fallbacks.values());
      return {
        ...meaning,
        pronunciations,
        ...rankPronunciations(
          pronunciationOptions(pronunciations, meaning.partOfSpeech),
        ),
      };
    }),
  };
}

// function attribution(label: string, source: DictionarySource) {
//   const details = unique(
//     [...source.urls, source.license?.name, source.license?.url].filter(
//       (value): value is string => !!value,
//     ),
//   );
//   return details.length ? `${label}: ${details.join(" · ")}` : "";
// }

export function dictionaryMeaningFields(
  meaning: DictionaryMeaning,
  pronunciation: DictionaryPronunciation | null | undefined = meaning.preferredPronunciation,
): SaveWordMeaningFormData {
  const notes: string[] = [];
  //   unique([
  //   "Imported from Free Dictionary API.",
  //   ...meaning.sources.map((source) => attribution("Dictionary source", source)),
  //   pronunciation?.audio ? `Pronunciation audio: ${pronunciation.audio}` : "",
  //   pronunciation ? attribution("Audio credit", {
  //     urls: [pronunciation.sourceUrl].filter(Boolean),
  //     license: pronunciation.license,
  //   }) : "",
  // ].filter(Boolean));

  return {
    definition: meaning.definition,
    partOfSpeech: meaning.partOfSpeech || null,
    pronunciation: pronunciation?.text || null,
    examples: meaning.examples.length ? meaning.examples : [""],
    synonyms: meaning.synonyms.join(", ") || null,
    antonyms: meaning.antonyms.join(", ") || null,
    usageNotes: notes.join("\n"),
  };
}
