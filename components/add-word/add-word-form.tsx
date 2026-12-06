"use client";
import {
  startTransition,
  useActionState,
  useEffect,
  useState,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { AICreditBadge } from "@/components/shared/ai-credit-badge";
import { Button } from "../ui/button";
import { Label } from "../ui/label";
import { Input } from "../ui/input";
import type { Word, WordMeaning } from "@prisma/client";
import { WordCreationMethod, WordType } from "@prisma/client";
import { useSession } from "next-auth/react";
import { Controller, useFieldArray, useForm } from "react-hook-form";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import {
  INITIAL_MEANING,
  INITIAL_WORD,
  INITIAL_ACTION_STATE,
} from "@/lib/constants/initial-values";
import Meaning from "./meaning";
import WordSuggest from "./word-suggest";
import AiMeaningSuggest from "./ai-meaning-suggest";
import {
  checkWordExists,
  fillWithAI,
  saveWord,
} from "@/lib/actions/word.actions";
import { debounce } from "@/lib/utils/debounce";
import {
  CEFR_LEVELS,
  CEFRLevel,
  MASTERY_LEVELS,
  PartOfSpeech,
  PARTS_OF_SPEECH_WORDS,
} from "@/lib/constants/enums";
import FieldError from "../shared/field-error";
import { WordOfTheDay } from "../home/word-of-the-day";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Checkbox } from "../ui/checkbox";
import { QUERY_KEY } from "@/lib/constants/queryKey";
import {
  BookOpen,
  Info,
  Layers2,
  Plus,
  X,
  AlertCircle,
  Eye,
  Loader2,
} from "lucide-react";
import { Badge } from "../ui/badge";
import { toast } from "sonner";
import type { WordDefinitionOutput } from "@/lib/words/autofill";
import { aiUsageStatisticsKey, useAIOperation } from "@/lib/hooks/use-ai-usage";
import { suggestMissingMeaningFields } from "@/lib/actions/ai-usage.actions";
import { parseWordFromCambridge } from "@/lib/utils/word-parser-from-cambridge";
import PasteWordTips from "./paste-word-tips";
import WordDialog from "../word-card/word-dialog";
import { cn } from "@/lib/utils";
import { MotionButton } from "../shared/motion-button";
import { handlePlayAudio } from "@/lib/utils/handlePlayAudio";
import { dictionaryMeaningFields } from "@/lib/words/dictionary-data";
import { planDictionaryImport } from "@/lib/words/dictionary-selection";
import type { SaveWordMeaningFormData } from "@/lib/validators/word.validators";
import { DictionaryMeaningDialog } from "./dictionary-meaning-dialog";
import { useDictionaryAutofill } from "./use-dictionary-autofill";

export type WordWithMeanings = Word & {
  meanings: WordMeaning[];
};

interface AddOrEditWordFormProps {
  word?: WordWithMeanings;
  onClose: () => void;
  wordOfTheDay?: WordOfTheDay;
  initialWord?: string;
}

const AddOrEditWordForm = ({
  word,
  onClose,
  wordOfTheDay,
  initialWord,
}: AddOrEditWordFormProps) => {
  const processedSuccessRef = useRef(false);
  const wordInputRef = useRef<HTMLInputElement>(null);
  const [enteredWord, setEnteredWord] = useState(
    word?.word || wordOfTheDay?.word || initialWord || "",
  );
  const queryClient = useQueryClient();
  const autofill = useAIOperation("WORD_AUTOFILL");
  const enrichment = useAIOperation("WORD_ENRICHMENT");
  const [entryType, setEntryType] = useState<WordType>(
    word?.type || WordType.Word,
  );
  const [wordExistsError, setWordExistsError] = useState<string | null>(null);
  const [existingWord, setExistingWord] = useState<WordWithMeanings | null>(
    null,
  );
  const [showWordDetail, setShowWordDetail] = useState(false);
  const session = useSession();
  const userId = session.data?.user.id;
  const [generated, setGenerated] = useState(false);
  const [isPasted, setIsPasted] = useState(false);
  const [state, formAction, isLoading] = useActionState(
    saveWord,
    INITIAL_ACTION_STATE,
  );

  const defaultValues = (): WordWithMeanings => {
    const existingWord = word || wordOfTheDay;
    if (existingWord) {
      return {
        ...INITIAL_WORD,
        ...existingWord,
        meanings: existingWord.meanings.map((meaning) => ({
          ...INITIAL_MEANING,
          ...meaning,
        })),
      } as WordWithMeanings;
    }
    return { ...INITIAL_WORD, meanings: [INITIAL_MEANING] };
  };

  // Memoize default values to prevent re-calculation on every keystroke
  const initialValues = useMemo(() => defaultValues(), [word, wordOfTheDay]);

  const { register, getValues, setValue, handleSubmit, reset, control, watch } =
    useForm<WordWithMeanings>({
      defaultValues: initialValues,
    });
  const { fields, append, remove, replace } = useFieldArray({
    control,
    name: "meanings",
  });

  const setCreationMethod = useCallback(
    (method: WordCreationMethod) => {
      if (!word) setValue("creationMethod", method);
    },
    [word, setValue],
  );

  const markCambridgeImport = useCallback(() => {
    setCreationMethod(WordCreationMethod.CAMBRIDGE_IMPORT);
  }, [setCreationMethod]);

  const importDictionaryMeanings = (
    lookupWord: string,
    imported: SaveWordMeaningFormData[],
  ) => {
    if (getValues("word").trim().toLowerCase() !== lookupWord.toLowerCase())
      return;
    const plan = planDictionaryImport(getValues("meanings"), imported);
    const newMeanings = plan.additions.map((meaning) => ({
      ...INITIAL_MEANING,
      id: "temp-" + Math.random(),
      wordId: word?.id ?? "",
      ...meaning,
    }));
    if (!newMeanings.length) {
      toast.info("The selected dictionary meanings are already in the form.");
      return;
    }

    setValue("word", lookupWord, { shouldDirty: true });
    setEnteredWord(lookupWord);
    if (plan.replace) replace(newMeanings);
    else append(newMeanings, { shouldFocus: false });
    setCreationMethod(WordCreationMethod.DICTIONARY_API);
    toast.success(
      `Added ${newMeanings.length} dictionary ${newMeanings.length === 1 ? "meaning" : "meanings"}.`,
    );
    return newMeanings[0];
  };

  const { dictionary, dismissDictionary, isLookingUp, selectDictionaryWord } =
    useDictionaryAutofill((result) => {
      const draft = importDictionaryMeanings(result.word, [
        dictionaryMeaningFields(result.meanings[0]),
      ]);
      if (!draft) return;

      return (chosen) => {
        const current = getValues("meanings");
        const index = current.findIndex((meaning) => meaning.id === draft.id);
        const meaning = current[index];
        if (
          !meaning ||
          meaning.pronunciation !== draft.pronunciation ||
          meaning.usageNotes !== draft.usageNotes
        )
          return;
        setValue(
          `meanings.${index}.pronunciation`,
          chosen.pronunciation ?? null,
          { shouldDirty: true },
        );
        setValue(`meanings.${index}.usageNotes`, chosen.usageNotes ?? null, {
          shouldDirty: true,
        });
      };
    });

  const highlighted = watch("highlighted");
  const watchedTags = watch("tags"); // Watch the tags field from react-hook-form
  const meanings = watch("meanings"); // Watch the tags field from react-hook-form
  const [currentTagInput, setCurrentTagInput] = useState(""); // Local state for the tag input field

  const parsedTags = useMemo(() => {
    if (!watchedTags) return [];
    return watchedTags
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean);
  }, [watchedTags]);

  const { mutate: checkWordExistsMutate } = useMutation({
    mutationKey: ["checkWordExists"],
    mutationFn: async (wordToCheck: string) => {
      const exists = await checkWordExists(wordToCheck);
      return exists;
    },
    onSuccess: (existing, checkedWord) => {
      if (
        getValues("word").trim().toLowerCase() !== checkedWord.toLowerCase() &&
        enteredWord.trim().toLowerCase() !== checkedWord.toLowerCase()
      )
        return;
      if (existing) {
        setWordExistsError(
          `The word "${existing.word}" already exists in your vocabulary.`,
        );
        setExistingWord(existing);
      } else {
        setWordExistsError(null);
        setExistingWord(null);
      }
    },
  });

  const checkWord = useCallback(
    async (wordToCheck: string) => {
      // Don't check if we are editing the same word
      if (word && word.word.toLowerCase() === wordToCheck.toLowerCase()) {
        setWordExistsError(null);
        setExistingWord(null);
        return;
      }
      checkWordExistsMutate(wordToCheck);
    },
    [word, checkWordExistsMutate],
  );

  const debouncedCheckWord = useMemo(
    () => debounce(checkWord, 500),
    [checkWord],
  );

  const handleAiSuccess = useCallback(
    (data: WordDefinitionOutput, mode: "append" | "replace") => {
      if (!data.meanings.length) return;
      dismissDictionary();
      setValue("word", data.word.toLowerCase());

      const mappedMeanings = data.meanings.map((meaning) => ({
        ...INITIAL_MEANING,
        id: "temp-" + Math.random(),
        wordId: word?.id ?? "",
        definition: meaning.definition,
        pronunciation: meaning.pronunciation ?? null,
        cefrLevel:
          meaning.cefrLevel &&
          CEFR_LEVELS.includes(meaning.cefrLevel as CEFRLevel)
            ? (meaning.cefrLevel as CEFRLevel)
            : null,
        partOfSpeech: meaning.partOfSpeech ?? null,
        examples: meaning.examples ?? [""],
        synonyms: meaning.synonyms ?? null,
        antonyms: meaning.antonyms ?? null,
        usageNotes: meaning.usageNotes ?? null,
      }));

      if (mode === "replace") {
        replace(mappedMeanings);
        toast.success("Meanings replaced by AI suggestion");
      } else {
        append(mappedMeanings);
        toast.success("New meanings added to existing list");
      }
      setCreationMethod(WordCreationMethod.AI_GENERATED);
    },
    [dismissDictionary, setValue, word?.id, replace, append, setCreationMethod],
  );

  const { mutate: fillWithAIMutate, isPending: isFillingWithAi } = useMutation({
    mutationKey: ["fillWithAI"], // Stabilize mutation key to avoid overhead during typing
    mutationFn: async (requestedWord: string) => {
      const { data } = await autofill.run(requestedWord, (key) =>
        fillWithAI(requestedWord, undefined, key),
      );
      return data;
    },
    onSuccess: (data, requestedWord) => {
      if (requestedWord !== enteredWord) return;
      dismissDictionary();
      if (!data?.meanings.length) {
        setWordExistsError(`Could not find information for "${enteredWord}".`);
        return;
      }

      setValue("word", data.word.toLowerCase());

      const mappedMeanings = data.meanings.map((meaning, index) => ({
        id: `${index}`,
        wordId: word?.id ?? "",
        definition: meaning.definition,
        guideWord: meaning.guideWord?.toLowerCase() || null,
        pronunciation: meaning.pronunciation ?? null,
        cefrLevel:
          meaning.cefrLevel &&
          CEFR_LEVELS.includes(meaning.cefrLevel as CEFRLevel)
            ? (meaning.cefrLevel as CEFRLevel)
            : null,
        partOfSpeech: meaning.partOfSpeech ?? null,
        examples: meaning.examples ?? [""],
        synonyms: meaning.synonyms ?? null,
        antonyms: meaning.antonyms ?? null,
        usageNotes: meaning.usageNotes ?? null,
      }));

      setGenerated(true);
      replace(mappedMeanings);
      setCreationMethod(WordCreationMethod.AI_GENERATED);
    },
    onError: (error) => toast.error(error.message),
  });

  const enrich = useMutation({
    mutationFn: (meaningId: string) =>
      enrichment.run([word?.id, meaningId], (key) =>
        suggestMissingMeaningFields(word!.id, meaningId, key),
      ),
    onSuccess: ({ data }, meaningId) => {
      const current = getValues("meanings");
      const index = current.findIndex((meaning) => meaning.id === meaningId);
      const meaning = current[index];
      if (
        !meaning ||
        meaning.definition !== data.definition ||
        (meaning.partOfSpeech || null) !== (data.partOfSpeech || null)
      ) {
        toast.info(
          "The meaning changed. Save the current definition before enriching it.",
        );
        return;
      }
      if (!meaning.cefrLevel && data.fields.cefrLevel)
        setValue(`meanings.${index}.cefrLevel`, data.fields.cefrLevel);
      if (
        !meaning.examples.some((example) => example.trim()) &&
        data.fields.examples?.length
      ) {
        setValue(`meanings.${index}.examples`, data.fields.examples);
      }
      if (!meaning.synonyms?.trim() && data.fields.synonyms)
        setValue(`meanings.${index}.synonyms`, data.fields.synonyms);
      toast.success(
        Object.keys(data.fields).length
          ? "Suggestions added to the draft. Save to keep them."
          : "This meaning has no missing fields to fill.",
      );
    },
    onError: (error) => toast.error(error.message),
  });

  const handleClickFillWithAi = async () => {
    if (enteredWord.trim().length === 0 || !session.data) return;
    dismissDictionary();
    fillWithAIMutate(enteredWord);
  };

  const handleClickAddMeaning = () => {
    append(INITIAL_MEANING);
  };

  const handleRemoveMeaning = (index: number) => {
    remove(index);
  };

  const handleWordChange = useCallback(
    (value: string) => {
      dismissDictionary();
      const trimmedValue = value.trim();
      setEnteredWord(value);
      setValue("word", value);
      if (
        existingWord &&
        existingWord.word.toLowerCase() !== trimmedValue.toLowerCase()
      ) {
        setWordExistsError(null);
        setExistingWord(null);
      }
      if (trimmedValue.length > 0) {
        debouncedCheckWord(trimmedValue);
      } else {
        if (word) {
          reset({
            ...INITIAL_WORD,
            id: word.id,
            creationMethod: word.creationMethod,
            meanings: [INITIAL_MEANING],
          });
        } else {
          reset({ ...INITIAL_WORD, meanings: [INITIAL_MEANING] });
        }
        setWordExistsError(null);
        setExistingWord(null);
        setIsPasted(false);
        setGenerated(false);
      }
    },
    [
      debouncedCheckWord,
      dismissDictionary,
      reset,
      setValue,
      setEnteredWord,
      word,
      existingWord,
    ],
  );

  const onSubmit = (data: WordWithMeanings) => {
    dismissDictionary();
    const formData = new FormData();

    formData.append("type", entryType);

    // Manually append all fields to FormData
    Object.entries(data).forEach(([key, value]) => {
      if (key === "meanings") {
        // The 'id' field from prisma is not needed for create/update of meanings
        const meaningsWithoutId = (value as WordMeaning[]).map(
          ({ id, ...rest }) => rest,
        );
        formData.append(key, JSON.stringify(meaningsWithoutId));
      } else if (key === "id" && value) {
        formData.append(key, value as string);
      } else if (value !== null && value !== undefined) {
        formData.append(key, String(value));
      }
    });

    startTransition(() => {
      formAction(formData);
    });
  };

  const handleAddTag = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" && currentTagInput.trim()) {
      e.preventDefault();
      const newTag = currentTagInput.trim();
      if (!parsedTags.includes(newTag)) {
        const updatedTags = [...parsedTags, newTag];
        setValue("tags", updatedTags.join(", "));
      }
      setCurrentTagInput("");
    }
  };

  const handleRemoveTag = (tagToRemove: string) => {
    const updatedTags = parsedTags.filter((tag) => tag !== tagToRemove);
    setValue("tags", updatedTags.join(", "));
  };

  const handlePasteWord = (e: React.ClipboardEvent) => {
    e.preventDefault();
    if (enteredWord.trim().length > 0) {
      toast.info("Please clear the word input before pasting new content");
      return;
    }
    const parsedContent = parseWordFromCambridge(
      e.clipboardData.getData("text/html"),
    );

    if (!parsedContent) {
      return;
    }

    const {
      word: parsedWord,
      definition,
      pronunciation,
      pos,
      cefr,
      examples,
      synonyms,
      antonyms,
      guideWord,
      usages,
      tags,
    } = parsedContent;

    const type =
      parsedWord.trim().split(/\s+/).length > 1 &&
      !PARTS_OF_SPEECH_WORDS.includes(pos as PartOfSpeech)
        ? WordType.Phrase
        : WordType.Word;

    handleWordChange(parsedWord);
    setEntryType(type);
    replace([
      {
        ...INITIAL_MEANING,
        id: "temp-" + Math.random(),
        definition,
        guideWord: guideWord ?? null,
        pronunciation: pronunciation || null,
        partOfSpeech: pos || null,
        cefrLevel:
          cefr && CEFR_LEVELS.includes(cefr as CEFRLevel)
            ? (cefr as CEFRLevel)
            : null,
        examples: examples.length > 0 ? examples : [""],
        synonyms: synonyms || null,
        antonyms: antonyms || null,
        usageNotes: usages || null,
      },
    ]);

    if (tags) {
      const currentTags = (getValues("tags") || "")
        .split(", ")
        .filter((tag) => tag !== "");
      const newTags = tags
        .split(", ")
        .filter((tag) => !currentTags.includes(tag));
      setValue("tags", [...currentTags, ...newTags].join(", "));
    }
    markCambridgeImport();
    setIsPasted(true);
    toast.success("Imported details from Cambridge Dictionary");
  };

  useEffect(() => {
    if (initialWord && !word && !wordOfTheDay) {
      checkWord(initialWord);
    }
  }, [initialWord, word, wordOfTheDay, checkWord]);

  useEffect(() => {
    if (state && state.success && !processedSuccessRef.current) {
      const audio = new Audio("/sounds/get-coin.m4a");
      handlePlayAudio(audio);

      processedSuccessRef.current = true;
      queryClient.invalidateQueries({
        predicate: (query) =>
          [
            QUERY_KEY.GET_WORDS,
            QUERY_KEY.GET_RECENT_WORDS,
            QUERY_KEY.GET_WORDS_COUNT_BY_PERIOD,
            QUERY_KEY.GET_WORDS_COUNT_BY_MASTERY_LEVEL,
            QUERY_KEY.GET_WORD_PROGRESS_CHART_DATA,
            QUERY_KEY.GET_MONTHLY_ACTIVITY,
            QUERY_KEY.GET_WORDS_ADDED_TODAY,
          ].includes(query.queryKey[0] as string),
      });

      queryClient.invalidateQueries({
        queryKey: [QUERY_KEY.GET_WORD, word?.id],
      });
      if (!word && userId) {
        void queryClient.invalidateQueries({ queryKey: aiUsageStatisticsKey(userId) });
      }

      if ("goalReached" in state && state.goalReached === true) {
        void queryClient.invalidateQueries({ queryKey: ["notifications"] });
        const audio = new Audio("/sounds/tada.mp3");
        setTimeout(() => handlePlayAudio(audio), 500);
      }

      if (word?.id) {
        queryClient.invalidateQueries({
          queryKey: ["review-info", word.id],
        });
      }

      onClose();
    }
  }, [state, onClose, queryClient, userId, word]);

  return (
    <>
      <form
        onSubmit={handleSubmit(onSubmit)}
        className="max-h-[70vh] no-scrollbar overflow-y-auto"
      >
        {/* Add a hidden input for the word ID if it exists */}
        {word?.id && (
          <input type="hidden" {...register("id")} value={word.id} />
        )}
        <div className="">
          <div className="sticky top-0 z-20 w-full px-2 sm:px-4 py-2 flex items-center justify-between gap-2 bg-gray-50 rounded-t-lg border border-gray-200">
            <div className="flex gap-2">
              <Info
                width={20}
                height={20}
                className="text-blue-600 my-auto hidden md:block"
              />
              <div>
                <p className="text-lg font-bold">1. Basic information</p>
                <p className="text-xs text-muted-foreground">
                  Core details about this word
                </p>
              </div>
            </div>
            <div className="flex gap-1">
              <Button
                type="button"
                variant={entryType === WordType.Word ? "default" : "outline"}
                className="py-1 px-2 sm:px-4 rounded-full h-fit"
                onClick={() => setEntryType(WordType.Word)}
              >
                Word
              </Button>
              <Button
                type="button"
                variant={entryType === WordType.Phrase ? "default" : "outline"}
                className="py-1 px-2 sm:px-4 rounded-full h-fit"
                onClick={() => {
                  dismissDictionary();
                  setEntryType(WordType.Phrase);
                }}
              >
                Phrase
              </Button>
            </div>
          </div>
          <div className="w-full p-2 sm:p-4 border border-gray-200 rounded-b-lg">
            <div className="grid grid-cols-1 md:grid-cols-12">
              <div className="col-span-7 pe-0 border-e-0 md:pe-4 md:border-e">
                <div className="flex flex-wrap items-end gap-2">
                  <WordSuggest
                    enteredWord={enteredWord}
                    setEnteredWord={handleWordChange}
                    inputRef={wordInputRef}
                    onWordSelect={word ? undefined : selectDictionaryWord}
                    existingWord={word?.word || wordOfTheDay?.word}
                    entryType={entryType}
                    onPaste={handlePasteWord}
                  />
                  <Button
                    type="button"
                    variant={"magic"}
                    className="h-auto min-h-9 max-w-full flex-wrap whitespace-normal"
                    onClick={handleClickFillWithAi}
                    aria-label={isPasted ? "Autofill with AI" : undefined}
                    disabled={
                      enteredWord.trim().length === 0 ||
                      isFillingWithAi ||
                      !!wordExistsError ||
                      generated
                    }
                  >
                    {isPasted
                      ? "✨"
                      : isFillingWithAi
                        ? "✨ Generating..."
                        : generated
                          ? "Generated by AI"
                          : "✨ Autofill with AI"}
                    {!isPasted && !isFillingWithAi && !generated && (
                      <AICreditBadge kind="cost" credits={autofill.cost} />
                    )}
                  </Button>
                </div>
                <div className="flex justify-end">
                  <AICreditBadge
                    kind="balance"
                    credits={autofill.remaining}
                    warning={autofill.warning}
                    className="mt-2"
                  />
                </div>
                {isLookingUp && (
                  <p
                    role="status"
                    className="mt-2 flex items-center gap-1.5 text-sm text-muted-foreground"
                  >
                    <Loader2
                      aria-hidden="true"
                      className="size-4 animate-spin"
                    />
                    Looking up dictionary meanings…
                  </p>
                )}
              </div>
              <div className="col-span-5 flex gap-2 ps-0 mt-3 md:ps-4 md:mt-0">
                <div className="grid gap-1 w-full">
                  <Label htmlFor="masteryLevel" className="text-right">
                    Mastery Level
                  </Label>
                  <Controller
                    control={control}
                    name="masteryLevel"
                    render={({ field }) => (
                      <Select
                        onValueChange={field.onChange}
                        value={field.value || undefined}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder="Select mastery level" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectGroup>
                            {MASTERY_LEVELS.map((level) => (
                              <SelectItem key={level} value={level}>
                                {level}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
              </div>
              <FieldError error={state?.errors?.masteryLevel?.join(", ")} />
            </div>
            {wordExistsError && (
              <div
                className={cn(
                  "flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 mt-2 p-2.5 px-3 rounded-lg text-sm",
                  existingWord
                    ? "bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-400"
                    : "bg-red-500/10 border border-red-500/30 text-red-600 dark:text-red-400",
                )}
              >
                <div className="flex items-center gap-1.5">
                  <AlertCircle
                    className={cn(
                      "w-4 h-4 shrink-0",
                      existingWord ? "text-amber-500" : "text-red-500",
                    )}
                  />
                  <span>{wordExistsError}</span>
                </div>
                {existingWord && (
                  <div className="self-end sm:self-auto flex gap-1 items-center">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setShowWordDetail(true)}
                      className="h-7 text-xs font-semibold gap-1.5 border-amber-500/40 hover:bg-amber-500/20 hover:text-amber-900 dark:hover:text-amber-200 cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View word
                    </Button>
                    <Button
                      variant={"outline"}
                      size={"sm"}
                      type="button"
                      className="h-7 text-xs font-semibold gap-1.5 border-amber-500/40 hover:bg-amber-500/20 hover:text-amber-900 dark:hover:text-amber-200 cursor-pointer"
                      onClick={() => {
                        handleWordChange("");
                      }}
                    >
                      <X width={18} height={18} />
                      Clear
                    </Button>
                  </div>
                )}
              </div>
            )}
            {!wordExistsError && !state?.success && state?.message && (
              <FieldError error={state.message} />
            )}
            <div className="flex justify-between gap-2 items-end">
              <div className="flex gap-2 mt-4">
                <Checkbox
                  id="highlighted"
                  {...register("highlighted")}
                  checked={highlighted}
                  onCheckedChange={(value) => setValue("highlighted", !!value)}
                />
                <div>
                  <Label htmlFor="highlighted" className="text-right">
                    Highlighed
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Mark this word as highlighted in your content
                  </p>
                </div>
              </div>
              <PasteWordTips />
            </div>
          </div>
        </div>
        <div className="mt-2">
          <div className="sticky top-0 z-20 w-full px-2 sm:px-4 py-2 flex items-center justify-between gap-2 bg-gray-50 rounded-t-lg border border-gray-200">
            <div className="flex gap-2">
              <BookOpen
                width={20}
                height={20}
                className="text-blue-600 my-auto hidden md:block"
              />
              <div>
                <p className="text-lg font-bold">
                  2. Meaning ({fields.length})
                </p>
                <p className="text-xs text-muted-foreground">
                  A word can have multiple meanings. Each meaning has its own
                  pronunication and CEFR level.
                </p>
              </div>
            </div>
            <div className="flex gap-1">
              <Button
                variant={"outline"}
                type="button"
                size={"sm"}
                onClick={handleClickAddMeaning}
              >
                <Plus width={14} height={14} className="text-blue-600" />
                Add meaning
              </Button>
            </div>
          </div>
          <div className="w-full border border-gray-200 rounded-b-lg">
            <div className="flex justify-end">
              <AiMeaningSuggest
                enteredWord={enteredWord}
                existingMeanings={meanings}
                onSuccess={handleAiSuccess}
              />
            </div>
            <div>
              {fields.map((field, index) => (
                <Meaning
                  key={field.id}
                  index={index}
                  onRemove={handleRemoveMeaning}
                  onCambridgeImport={markCambridgeImport}
                  register={register}
                  setValue={setValue}
                  getValues={getValues}
                  control={control}
                  errors={state?.errors?.meanings}
                  entryType={entryType}
                  count={fields.length}
                  onEnrich={
                    word?.meanings.some(
                      (meaning) => meaning.id === meanings[index]?.id,
                    )
                      ? enrich.mutate
                      : undefined
                  }
                  enrichmentCost={enrichment.cost}
                  enrichmentRemaining={enrichment.remaining}
                  enrichmentWarning={enrichment.warning}
                  isEnriching={enrich.isPending}
                />
              ))}
            </div>
          </div>
        </div>
        <div className="mt-2">
          <div className="sticky top-0 z-20 w-full px-2 sm:px-4 py-2 flex items-center justify-between gap-2 bg-gray-50 rounded-t-lg border border-gray-200">
            <div className="flex gap-2">
              <Layers2
                width={20}
                height={20}
                className="text-blue-600 my-auto hidden md:block"
              />
              <div>
                <p className="text-lg font-bold">3. Additional Infomation</p>
                <p className="text-xs text-muted-foreground">
                  Related tags for this words
                </p>
              </div>
            </div>
          </div>
          <div className="w-full p-2 sm:p-4 border border-gray-200 rounded-b-lg">
            <div className="grid gap-1">
              <Label htmlFor="tags" className="text-right">
                Tags
              </Label>
              <Input
                id="tags"
                placeholder="Add tags ..."
                value={currentTagInput}
                onChange={(e) => setCurrentTagInput(e.target.value)}
                onKeyDown={handleAddTag}
              />
              <FieldError error={state?.errors?.tags?.join(", ")} />
              <p className="text-xs text-muted-foreground">
                Press Enter to add a tag
              </p>
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              {parsedTags.map((tag) => (
                <Badge
                  key={tag}
                  variant="secondary"
                  className="flex items-center gap-1 tracking-normal uppercase"
                >
                  {tag}
                  <button
                    type="button"
                    onClick={() => handleRemoveTag(tag)}
                    className="ml-1 text-muted-foreground hover:text-foreground"
                  >
                    <X width={12} height={12} />
                  </button>
                </Badge>
              ))}
            </div>
          </div>
        </div>
        <div className="flex gap-2 mt-2 p-2 w-full rounded-md border sticky bottom-0 z-30 bg-blue-200 bg-diagonal-stripes">
          {word && (
            <Button
              variant={"secondary"}
              type="button"
              onClick={onClose}
              className="text-red-600"
            >
              Delete
            </Button>
          )}
          <Button
            variant={"secondary"}
            type="button"
            onClick={onClose}
            className="ms-auto"
          >
            Cancel
          </Button>
          <MotionButton
            type="submit"
            disabled={isLoading || !!wordExistsError}
            isLoading={isLoading}
          >
            {!isLoading ? "Save changes" : "Saving changes..."}
          </MotionButton>
        </div>
      </form>

      {dictionary && (
        <DictionaryMeaningDialog
          dictionary={dictionary.result}
          onClose={dismissDictionary}
          onConfirm={importDictionaryMeanings}
          onPronunciationSelected={dictionary.applyPronunciation}
          restoreFocus={() => wordInputRef.current?.focus()}
        />
      )}

      {existingWord && (
        <WordDialog
          word={existingWord}
          open={showWordDetail}
          onOpenChange={(open) => {
            setShowWordDetail(open);
            if (!open && enteredWord.trim()) {
              checkWord(enteredWord.trim());
            }
          }}
        />
      )}
    </>
  );
};

export default AddOrEditWordForm;
