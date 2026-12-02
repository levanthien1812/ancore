import { Prisma } from "@prisma/client";
import { z } from "zod";

import { getMobileUser } from "@/lib/auth/mobile-session";
import { rejectMobileRequest } from "@/lib/auth/mobile-http";
import { CEFRLevel, MasteryLevel } from "@/lib/constants/enums";
import { saveWordMeaningSchema } from "@/lib/validators/word.validators";

export const wordId = z.string().min(1).max(100);
export const wordText = z.string().trim().min(1).max(255);
export const wordPatch = z.object({
  masteryLevel: z.enum(MasteryLevel).optional(),
  highlighted: z.boolean().optional(),
}).refine((value) => value.highlighted !== undefined || value.masteryLevel !== undefined);

export async function requireWordUser(request: Request) {
  const user = await getMobileUser(request);
  if (!user) rejectMobileRequest(401, "INVALID_SESSION");
  return user.id;
}

export function requireWord<T>(value: T | null): T {
  if (value === null) rejectMobileRequest(404, "WORD_NOT_FOUND");
  return value;
}

export async function withWordConflict<T>(run: () => Promise<T>) {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      rejectMobileRequest(409, "WORD_CONFLICT");
    }
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      rejectMobileRequest(404, "WORD_NOT_FOUND");
    }
    throw error;
  }
}

export function editableMeanings(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.flatMap((meaning: unknown) => {
    if (!meaning || typeof meaning !== "object") return [];
    const source = meaning as Record<string, unknown>;
    const cefr = z.enum(CEFRLevel).safeParse(source.cefrLevel);
    const result = saveWordMeaningSchema.safeParse({
      ...source, examples: source.examples ?? [],
      cefrLevel: cefr.success ? cefr.data : null,
    });
    return result.success ? [result.data] : [];
  });
}
