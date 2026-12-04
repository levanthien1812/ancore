import { WordCreationMethod } from "@prisma/client";

export const wordCreationMethodLabels: Record<WordCreationMethod, string> = {
  MANUAL: "Manual",
  AI_GENERATED: "AI Autofill",
  DICTIONARY_API: "Free Dictionary API",
  CAMBRIDGE_IMPORT: "Cambridge Dictionary",
};

export const wordCreationMethods = Object.values(WordCreationMethod);
