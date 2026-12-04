import { PartOfSpeech } from "../constants/enums";

const partOfSpeechAliases: ReadonlyMap<string, string> = new Map([
  ["n", PartOfSpeech.Noun],
  ["v", PartOfSpeech.Verb],
  ["adj", PartOfSpeech.Adjective],
  ["adv", PartOfSpeech.Adverb],
  ["prep", PartOfSpeech.Preposition],
  ["conj", PartOfSpeech.Conjunction],
  ["interj", "interjection"],
  ["exclamation", "interjection"],
  ["pron", "pronoun"],
  ["det", "determiner"],
]);

export function normalizeDictionaryPartOfSpeech(value: string) {
  const normalized = value.toLowerCase().replace(/[.\s]+$/, "").replace(/[-_\s]+/g, " ").trim();
  return partOfSpeechAliases.get(normalized) ?? normalized;
}

export type DictionaryLicense = { name: string; url: string };

export type DictionaryPronunciation = {
  text: string;
  audio: string;
  sourceUrl: string;
  license?: DictionaryLicense;
  partsOfSpeech: string[];
  region: string;
  recordingFamily: string;
  entryIndex: number;
};

const regions: ReadonlyMap<string, string> = new Map([
  ["gb", "UK"], ["uk", "UK"], ["us", "US"], ["au", "Australia"],
  ["ca", "Canada"], ["nz", "New Zealand"], ["ie", "Ireland"],
]);
const filenamePartsOfSpeech = new Set([
  ...Object.values(PartOfSpeech),
  "interjection", "pronoun", "determiner", "article", "numeral", "particle",
]);
const filenameTokens = (value: string) => value.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export function pronunciationFilenameHints(audio: string, word: string) {
  const empty = { partsOfSpeech: [], region: "", recordingFamily: "" };
  if (!audio) return empty;

  let filename: string;
  try {
    filename = decodeURIComponent(new URL(audio).pathname.split("/").pop() ?? "");
  } catch {
    return empty;
  }

  const tokens = filenameTokens(filename.replace(/\.[^.]+$/, ""));
  if (tokens[0] === "en") tokens.shift();
  const headword = filenameTokens(word);
  const wordIndex = tokens.findIndex((_, index) =>
    headword.every((token, offset) => token === tokens[index + offset]),
  );
  if (!headword.length || wordIndex === -1) return empty;

  const hints = tokens.slice(0, wordIndex).concat(tokens.slice(wordIndex + headword.length));
  const partsOfSpeech: string[] = [];
  let region = "";
  const family: string[] = [];
  for (let index = 0; index < hints.length; index++) {
    const token = hints[index];
    const combined = `${token} ${hints[index + 1] ?? ""}`;
    if (filenamePartsOfSpeech.has(combined)) {
      partsOfSpeech.push(combined);
      family.push(combined);
      index++;
      continue;
    }
    const part = normalizeDictionaryPartOfSpeech(token);
    const regionName = regions.get(token);
    if (regionName) {
      region = regionName;
    } else {
      if (filenamePartsOfSpeech.has(part)) partsOfSpeech.push(part);
      family.push(part);
    }
  }

  return { partsOfSpeech, region, recordingFamily: headword.concat(family).join("-") };
}

export function pronunciationOptions(
  pronunciations: DictionaryPronunciation[],
  partOfSpeech: string,
) {
  const matching = pronunciations.filter((option) => option.partsOfSpeech.includes(partOfSpeech));
  return matching.length ? matching : pronunciations.filter((option) => !option.partsOfSpeech.length);
}

export function pronunciationKey(option: DictionaryPronunciation) {
  return JSON.stringify([option.text, option.audio]);
}

const phoneticKey = (text: string) => text.replace(/^(?:\/|\[)|(?:\/|\])$/g, "").trim().normalize("NFC");

export function rankPronunciations(options: DictionaryPronunciation[]) {
  const complete = options.filter((option) => option.text && option.audio);
  const withText = options.filter((option) => option.text);
  const candidates = complete.length ? complete : withText.length ? withText : options;

  // A regional label is supporting evidence. Keep contrasting IPA ambiguous
  // when the best candidates share a filename stem (for example, two verb pronunciations).
  const samePronunciation = candidates.every((option, index) =>
    candidates.slice(0, index).every((other) => {
      const ipa = phoneticKey(option.text);
      const otherIpa = phoneticKey(other.text);
      if (pronunciationKey(option) === pronunciationKey(other) || (ipa && ipa === otherIpa)) return true;

      const regionalPair = option.entryIndex === other.entryIndex && option.recordingFamily &&
        option.recordingFamily === other.recordingFamily &&
        option.region && other.region && option.region !== other.region;
      return regionalPair && (!ipa || !otherIpa ||
        ipa.replace(/ː/g, "") === otherIpa.replace(/ː/g, ""));
    }),
  );

  return samePronunciation
    ? { preferredPronunciation: candidates[0] }
    : { suggestedPronunciation: candidates[0] };
}
