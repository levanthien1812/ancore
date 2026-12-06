"use client";
import { useEffect, useState, useRef, useTransition, useCallback } from "react";
import { Mic, Send, Trash, Square, Loader2, Check } from "lucide-react";
import IconDisplay from "../shared/icon-display";
import { transcribeAudio } from "@/lib/actions/ai.actions";
import { MAXIMUM_RECORDING_TIME } from "@/lib/constants/constant";
import { useAIOperation } from "@/lib/hooks/use-ai-usage";

const Recording = ({
  onTranscriptionComplete,
  isProcessing,
  isLimitReached,
}: {
  onTranscriptionComplete: (text: string) => void;
  isProcessing: boolean;
  isLimitReached?: boolean;
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [recordingBlob, setRecordingBlob] = useState<Blob | null>(null);
  const [isPending, startTransition] = useTransition();
  const { run: runAI } = useAIOperation("TALK_TRANSCRIPTION");
  const [transcriptionError, setTranscriptionError] = useState<string | null>(
    null,
  );

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const timerIntervalRef = useRef<NodeJS.Timeout | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordingRevision = useRef(0);

  const stopRecording = () => {
    const recorder = mediaRecorderRef.current;
    if (recorder?.state !== "recording") return;
    recorder.stop();
    setIsRecording(false);
    if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
  };

  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;
      chunksRef.current = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      mediaRecorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mediaRecorder.mimeType || "audio/webm" });
        setRecordingBlob(blob); // Keep blob to enable discard if transcription fails
        transcribeAndSend(blob); // Directly transcribe and send
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorder.start();
      recordingRevision.current++;
      setIsRecording(true);
      setRecordingTime(0);
      setTranscriptionError(null);

      let seconds = 0;
      timerIntervalRef.current = setInterval(() => {
        seconds++;
        setRecordingTime(seconds);
        if (seconds >= MAXIMUM_RECORDING_TIME) stopRecording();
      }, 1000);
    } catch (err) {
      console.error("Error accessing microphone:", err);
    }
  };

  const handleToggleRecording = () => {
    if (isRecording) {
      stopRecording();
      // Transcription will be handled in mediaRecorder.onstop
    } else {
      startRecording();
    }
  };

  const handleDiscard = useCallback(() => {
    setRecordingBlob(null);
    setRecordingTime(0);
    setTranscriptionError(null);
  }, []);

  const transcribeAndSend = useCallback(
    async (blob: Blob) => {
      startTransition(async () => {
        const formData = new FormData();
        const extension = blob.type.includes("mp4") ? "m4a" : blob.type.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `recording.${extension}`, { type: blob.type });
        formData.append("file", file);

        try {
          const { data: text } = await runAI(recordingRevision.current, (key) => transcribeAudio(formData, key));
          onTranscriptionComplete(text);
          handleDiscard(); // Clear recorder for next turn
        } catch (error) {
          setTranscriptionError(error instanceof Error ? error.message : "Failed to transcribe audio.");
        }
      });
    },
    [onTranscriptionComplete, handleDiscard, runAI],
  );

  useEffect(() => {
    return () => {
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.stream.getTracks().forEach((track) => track.stop());
      }
    };
  }, []);

  return (
    <div className="flex flex-col border rounded-md bg-muted/30 p-4 gap-4">
      {isRecording && (
        <div className="flex flex-col items-center gap-4">
          <div className="w-20 h-20 bg-red-100 rounded-full flex items-center justify-center animate-pulse">
            <div className="w-6 h-6 bg-red-500 rounded-full" />
          </div>
          <p className="text-3xl font-mono font-bold text-red-500">
            00:{recordingTime.toString().padStart(2, "0")} / 00:
            {MAXIMUM_RECORDING_TIME}
          </p>
        </div>
      )}
      {!isRecording &&
        isPending && ( // Only show transcribing when it's actually pending
          <div className="flex flex-col items-center gap-4 w-full">
            {isPending && (
              <div className="flex items-center gap-2 text-muted-foreground animate-pulse">
                <Loader2 className="animate-spin" />
                <span>Transcribing...</span>
              </div>
            )}
          </div>
        )}
      {transcriptionError && !isRecording && (
        <p className="text-red-500 text-sm text-center">{transcriptionError}</p>
      )}

      <div className="flex flex-col justify-center items-center gap-4">
        <div className="flex justify-center items-center gap-8">
          <IconDisplay
            asButton
            icon={Trash}
            bgClass="bg-red-500"
            iconSize={20}
            onClick={handleDiscard} // Discard is still useful if transcription fails or before sending
            disabled={
              isRecording ||
              isProcessing ||
              (!recordingBlob && !transcriptionError)
            }
          />
          <IconDisplay
            asButton
            icon={isRecording ? Square : Mic}
            bgClass={isRecording ? "bg-red-500" : "bg-green-500"}
            iconSize={isRecording ? 20 : 36}
            additionalClasses="p-3"
            onClick={handleToggleRecording}
            disabled={isProcessing || isLimitReached}
          />
        </div>
        <p className="text-center text-muted-foreground text-sm">
          {isRecording
            ? "Recording..."
            : isLimitReached
              ? "Message limit reached. Save this session to start a new one!"
              : isPending
                ? "Transcribing audio..."
                : recordingBlob && !transcriptionError
                  ? "Audio recorded, sending..." // This state should be very brief
                  : transcriptionError
                    ? "Transcription failed."
                    : "Say anything in English with AI"}
        </p>
      </div>
    </div>
  );
};

export default Recording;
