import type { AICreditShortfall } from "./contract";

const errors = {
  AI_INSUFFICIENT_CREDITS: [429, "Your AI credits for today are used up."],
  AI_SPEND_LIMIT: [429, "Ancore has reached its AI spending limit. Try again later."],
  AI_RATE_LIMIT: [429, "Too many AI requests. Try again in a few minutes."],
  AI_BUSY: [409, "An AI request is still running. Try again shortly."],
  AI_KEY_CONFLICT: [409, "This request key was already used for different inputs."],
  AI_REQUEST_EXPIRED: [409, "This AI request expired. Start a new request to try again."],
  AI_INVALID_INPUT: [422, "The AI request contains invalid or oversized input."],
  AI_GENERATION_FAILED: [502, "The AI service could not generate a usable result."],
  AI_AUDIO_TOO_LONG: [422, "This recording is too long. Record a shorter message."],
  AI_NO_SPEECH: [422, "No speech was detected. Record your message again."],
} as const;

type AIErrorCode = keyof typeof errors;

export class AIError extends Error {
  readonly status: number;

  constructor(readonly code: AIErrorCode, readonly details?: AICreditShortfall) {
    const [status, message] = errors[code];
    super(message);
    this.status = status;
  }
}

export const isAIErrorCode = (value: string): value is AIErrorCode => Object.hasOwn(errors, value);
