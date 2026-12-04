import type { WordMeaning } from "@prisma/client";
import type { SaveWordMeaningFormData } from "../validators/word.validators";
import {
  dictionaryMeaningFields,
  dictionaryMeaningKey,
  type DictionaryMeaning,
} from "./dictionary-data";
import { pronunciationKey } from "./dictionary-pronunciation";

export function dictionarySelectAllState(selected: number, available: number) {
  if (!selected) return false;
  return selected === available ? true : "indeterminate";
}

export function updateDictionarySelection(
  current: ReadonlySet<string>,
  ids: string[],
  checked: boolean,
) {
  const next = new Set(current);
  for (const id of ids) {
    if (checked) next.add(id);
    else next.delete(id);
  }
  return next;
}
export function selectedDictionaryFields(
  meanings: DictionaryMeaning[],
  selected: ReadonlySet<string>,
  pronunciations: Readonly<Record<string, string>>,
  suggestPronunciations = true,
) {
  return meanings.filter((meaning) => selected.has(meaning.id)).map((meaning) => {
    const chosen = dictionarySelectionPronunciation(meaning, pronunciations[meaning.id], suggestPronunciations);
    return dictionaryMeaningFields(meaning, chosen ?? null);
  });
}

export function dictionarySelectionPronunciation(
  meaning: DictionaryMeaning,
  override: string | undefined,
  selected: boolean,
) {
  if (override !== undefined) {
    return meaning.pronunciations.find((option) => pronunciationKey(option) === override);
  }
  if (selected) return meaning.preferredPronunciation ?? meaning.suggestedPronunciation;
}

export function planDictionaryImport(current: WordMeaning[], imported: SaveWordMeaningFormData[]) {
  const existing = new Set(current.map((meaning) =>
    dictionaryMeaningKey(meaning.partOfSpeech ?? "", meaning.definition),
  ));
  const additions = imported.filter((meaning) =>
    !existing.has(dictionaryMeaningKey(meaning.partOfSpeech ?? "", meaning.definition)),
  );
  const [firstMeaning] = current;
  const placeholder = current.length === 1 && Object.values(firstMeaning).every((value) =>
    Array.isArray(value) ? value.every((item) => !item.trim()) : !value?.trim(),
  );
  return { additions, replace: !current.length || placeholder };
}
