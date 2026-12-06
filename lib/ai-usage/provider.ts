import OpenAI from "openai";
import type { ChatCompletionMessageParam } from "openai/resources/chat/completions";
import { z } from "zod";
import { aiConfig, textPricing, transcriptionPricing } from "./config";
import { AIError } from "./errors";

export type ProviderUsage = {
  model: string;
  inputTokens?: number;
  cachedInputTokens?: number;
  outputTokens?: number;
  audioSeconds?: number;
  estimatedCostMicros: number;
  costUncertain?: boolean;
};

export type Generation<T> = {
  model: string;
  estimatedMaximumMicros: number;
  parameters: unknown;
  execute: (record: (usage: ProviderUsage) => void) => Promise<T>;
};

function client() {
  return new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: aiConfig.providerTimeoutMs, maxRetries: 0 });
}

export function knownUnbilled(error: unknown) {
  return error instanceof OpenAI.APIError && !!error.status &&
    [400, 401, 403, 404, 413, 415, 422, 429].includes(error.status);
}

type TextModel = keyof typeof textPricing;
const defaultModel: TextModel = "gpt-4o-2024-08-06";

export function jsonGeneration<S extends z.ZodType>(
  messages: ChatCompletionMessageParam[], schema: S, maxTokens: number, model: TextModel = defaultModel,
): Generation<z.output<S>> {
  const bytes = Buffer.byteLength(JSON.stringify(messages)) + messages.length * 16 + 128;
  if (bytes > aiConfig.maxPromptBytes) throw new AIError("AI_INVALID_INPUT");
  const price = textPricing[model];
  const estimatedMaximumMicros = Math.ceil(bytes * price.input + maxTokens * price.output);
  return {
    model, estimatedMaximumMicros, parameters: { messages, maxTokens },
    async execute(record) {
      const completion = await client().chat.completions.create({
        model, messages, max_completion_tokens: maxTokens, response_format: { type: "json_object" },
      });
      const usage = completion.usage;
      if (usage) {
        const inputTokens = usage.prompt_tokens;
        const cachedInputTokens = Math.min(inputTokens, usage.prompt_tokens_details?.cached_tokens ?? 0);
        const outputTokens = usage.completion_tokens;
        record({
          model: completion.model, inputTokens, cachedInputTokens, outputTokens,
          estimatedCostMicros: Math.ceil((inputTokens - cachedInputTokens) * price.input +
            cachedInputTokens * price.cachedInput + outputTokens * price.output),
        });
      } else {
        record({ model: completion.model, estimatedCostMicros: estimatedMaximumMicros, costUncertain: true });
      }
      const choice = completion.choices[0];
      if (!choice?.message.content || choice.finish_reason !== "stop" || choice.message.refusal) {
        throw new AIError("AI_GENERATION_FAILED");
      }
      return schema.parse(JSON.parse(choice.message.content));
    },
  };
}

export function transcriptionGeneration(file: File, hash: string, maximumSeconds: number): Generation<string> {
  const { model, microsPerSecond, reservationMicros } = transcriptionPricing;
  return {
    model, estimatedMaximumMicros: Math.max(reservationMicros, maximumSeconds * microsPerSecond), parameters: { hash, maximumSeconds },
    async execute(record) {
      const output = await client().audio.transcriptions.create({
        file, model, language: "en", response_format: "verbose_json",
      });
      const seconds = output.usage?.seconds ?? output.duration;
      record({ model, audioSeconds: seconds, estimatedCostMicros: Math.ceil(seconds * microsPerSecond) });
      if (seconds > maximumSeconds) throw new AIError("AI_AUDIO_TOO_LONG");
      const transcript = output.text.trim();
      if (!transcript) throw new AIError("AI_NO_SPEECH");
      return transcript;
    },
  };
}
