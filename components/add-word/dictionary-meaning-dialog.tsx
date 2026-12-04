"use client";

import { useCallback, useId, useRef, useState } from "react";
import { Volume2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { handlePlayAudio } from "@/lib/utils/handlePlayAudio";
import type { DictionaryResult } from "@/lib/words/dictionary-data";
import { pronunciationKey } from "@/lib/words/dictionary-pronunciation";
import {
  dictionarySelectAllState,
  dictionarySelectionPronunciation,
  selectedDictionaryFields,
  updateDictionarySelection,
} from "@/lib/words/dictionary-selection";
import type { SaveWordMeaningFormData } from "@/lib/validators/word.validators";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Label } from "../ui/label";

interface DictionaryMeaningDialogProps {
  dictionary: DictionaryResult;
  onClose: () => void;
  onConfirm: (word: string, meanings: SaveWordMeaningFormData[]) => void;
  onPronunciationSelected?: (meaning: SaveWordMeaningFormData) => void;
  restoreFocus: () => void;
}

export function DictionaryMeaningDialog({
  dictionary,
  onClose,
  onConfirm,
  onPronunciationSelected,
  restoreFocus,
}: DictionaryMeaningDialogProps) {
  const { word, meanings } = dictionary;
  const [selected, setSelected] = useState(() =>
    new Set(meanings.length === 1 ? [meanings[0].id] : []),
  );
  const [pronunciations, setPronunciations] = useState<Record<string, string>>({});
  const id = useId();
  const audioRef = useRef<HTMLAudioElement>(null);

  const attachAudio = useCallback((audio: HTMLAudioElement | null) => {
    audioRef.current = audio;
    if (!audio) return;
    return () => {
      audio.pause();
      audioRef.current = null;
    };
  }, []);

  const groups = new Map<string, typeof meanings>();
  for (const meaning of meanings) {
    const group = groups.get(meaning.partOfSpeech) ?? [];
    group.push(meaning);
    groups.set(meaning.partOfSpeech, group);
  }

  function confirm() {
    const fields = selectedDictionaryFields(meanings, selected, pronunciations, !onPronunciationSelected);
    if (onPronunciationSelected) onPronunciationSelected(fields[0]);
    else onConfirm(word, fields);
    onClose();
  }

  function clearPronunciation(meaningId: string) {
    setPronunciations((current) => ({ ...current, [meaningId]: "" }));
  }

  function play(url: string) {
    const audio = audioRef.current;
    if (!audio) return;
    audio.pause();
    audio.src = url;
    handlePlayAudio(audio);
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        className={cn(
          "max-h-[calc(100dvh-2rem)] sm:max-w-2xl",
          onPronunciationSelected ? "grid-rows-[auto_minmax(0,1fr)_auto]" : "grid-rows-[auto_auto_minmax(0,1fr)_auto]",
        )}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          restoreFocus();
        }}
      >
        <DialogHeader className="pr-6">
          <DialogTitle className="break-words">
            {onPronunciationSelected ? "Choose a pronunciation for" : "Dictionary meanings for"} {word}
          </DialogTitle>
          <DialogDescription>
            {onPronunciationSelected
              ? "The meaning has been added. Preview the recordings to choose a pronunciation."
              : `${meanings.length} meanings available from Free Dictionary API. Choose which meanings to add to the form.`}
          </DialogDescription>
        </DialogHeader>
        {!onPronunciationSelected && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${id}-all`}
                checked={dictionarySelectAllState(selected.size, meanings.length)}
                onCheckedChange={(checked) => setSelected((current) =>
                  updateDictionarySelection(current, meanings.map((meaning) => meaning.id), checked === true),
                )}
              />
              <Label htmlFor={`${id}-all`}>Select all</Label>
            </div>
            <span role="status" className="text-sm text-muted-foreground">{selected.size} selected</span>
          </div>
        )}
        <div className="overflow-y-auto overscroll-contain pr-1">
          <audio
            ref={attachAudio}
            preload="none"
            onError={() => toast.error("This pronunciation recording could not be played.")}
          />
          {Array.from(groups, ([partOfSpeech, group], groupIndex) => (
            <section key={partOfSpeech} className="space-y-2 pb-4">
              <h3 className="text-sm font-semibold capitalize">{partOfSpeech || "Part of speech unavailable"}</h3>
              {group.map((meaning, meaningIndex) => {
                const meaningId = `${id}-${groupIndex}-${meaningIndex}`;
                const chosen = dictionarySelectionPronunciation(
                  meaning, pronunciations[meaning.id], !onPronunciationSelected && selected.has(meaning.id),
                );
                const canChoosePronunciation = meaning.pronunciations.length > 1;
                return (
                  <div key={meaning.id} className="rounded-lg border p-3">
                    {onPronunciationSelected ? <p className="text-sm">{meaning.definition}</p> : (
                      <div className="flex items-start gap-2">
                        <Checkbox
                          id={meaningId}
                          className="mt-0.5"
                          checked={selected.has(meaning.id)}
                          onCheckedChange={(checked) => setSelected((current) =>
                            updateDictionarySelection(current, [meaning.id], checked === true),
                          )}
                        />
                        <Label htmlFor={meaningId} className="leading-normal">{meaning.definition}</Label>
                      </div>
                    )}
                    <div className={cn("space-y-1", !onPronunciationSelected && "ml-6")}>
                      {meaning.examples.map((example) => (
                        <p key={example} className="text-sm italic text-muted-foreground">{example}</p>
                      ))}
                      {canChoosePronunciation && (
                        <p className="mt-2 text-xs font-medium">
                          {chosen === meaning.suggestedPronunciation && chosen
                            ? "Suggested pronunciation · preview to verify"
                            : "Pronunciation variants"}
                        </p>
                      )}
                      {meaning.pronunciations.map((option, index) => {
                        const key = pronunciationKey(option);
                        const optionId = `${meaningId}-pronunciation-${index}`;
                        const label = [option.text, option.region].filter(Boolean).join(" · ") || `Recording ${index + 1}`;
                        return (
                          <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
                            {canChoosePronunciation && (
                              <input
                                id={optionId}
                                type="radio"
                                name={`${meaningId}-pronunciation`}
                                checked={!!chosen && pronunciationKey(chosen) === key}
                                onChange={() => setPronunciations((current) => ({ ...current, [meaning.id]: key }))}
                              />
                            )}
                            {canChoosePronunciation ? <Label htmlFor={optionId}>{label}</Label> : <span>{label}</span>}
                            {option.audio && (
                              <Button type="button" variant="ghost" size="icon" className="size-7"
                                aria-label={`Play pronunciation ${label}`} onClick={() => play(option.audio)}>
                                <Volume2 />
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      {canChoosePronunciation && chosen && (
                        <Button type="button" size="sm" variant="link" className="h-auto p-0"
                          onClick={() => clearPronunciation(meaning.id)}>
                          Clear pronunciation choice
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </section>
          ))}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button
            type="button"
            disabled={onPronunciationSelected ? !pronunciations[meanings[0].id] : !selected.size}
            onClick={confirm}
          >
            {onPronunciationSelected ? "Use pronunciation" : "Add selected meanings"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
