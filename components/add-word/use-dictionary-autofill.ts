"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import type { DictionaryResult } from "@/lib/words/dictionary-data";
import { lookupSelectedDictionaryWord } from "@/lib/words/dictionary-lookup";
import type { SaveWordMeaningFormData } from "@/lib/validators/word.validators";

export function useDictionaryAutofill(
  onSingleMeaning: (result: DictionaryResult) => ((meaning: SaveWordMeaningFormData) => void) | undefined,
) {
  const queryClient = useQueryClient();
  const selection = useRef<AbortController | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [dictionary, setDictionary] = useState<{
    result: DictionaryResult;
    applyPronunciation?: (meaning: SaveWordMeaningFormData) => void;
  } | null>(null);

  useEffect(() => () => selection.current?.abort(), []);

  const dismissDictionary = useCallback(() => {
    selection.current?.abort();
    setIsLookingUp(false);
    setDictionary(null);
  }, []);

  async function selectDictionaryWord(word: string) {
    selection.current?.abort();
    const controller = new AbortController();
    selection.current = controller;
    setDictionary(null);
    setIsLookingUp(true);

    const lookup = await lookupSelectedDictionaryWord(queryClient, word, controller.signal);
    if (!lookup || controller.signal.aborted) return;
    setIsLookingUp(false);

    if ("failed" in lookup) {
      toast.error("Dictionary lookup failed. You can still enter details manually or use another autofill option.");
      return;
    }

    const { result } = lookup;
    const [meaning] = result.meanings;
    if (!meaning) {
      toast.info(`No dictionary definitions found for “${word}”.`);
    } else if (result.meanings.length === 1) {
      const applyPronunciation = onSingleMeaning(result);
      if (applyPronunciation && meaning.pronunciations.length && !meaning.preferredPronunciation) {
        setDictionary({ result, applyPronunciation });
      }
    } else {
      setDictionary({ result });
    }
  }

  return { dictionary, dismissDictionary, isLookingUp, selectDictionaryWord };
}
