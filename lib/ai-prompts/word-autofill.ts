import type { User } from "@prisma/client";

export function buildWordAutofillPrompt(
  word: string,
  user: Pick<User, "level" | "topics">,
  pos?: string,
  avoidMeanings?: string[],
  relatedTo?: string,
): string {
  let userInfo;
  if (user.topics && user.topics.length > 0) {
    userInfo = `The user is a ${user.level} learner interested in topics: ${user.topics}.`;
  } else {
    userInfo = `The user is a ${user.level} learner.`;
  }

  let refinementInstructions = "";
  if (pos) {
    refinementInstructions += `Focus on generating meanings for the part of speech: "${pos}". `;
  }
  if (relatedTo) {
    refinementInstructions += `Generate meanings and examples specifically related to: "${relatedTo}". `;
  }
  if (avoidMeanings && avoidMeanings.length > 0) {
    refinementInstructions += `Avoid generating meanings that are identical or very similar to these existing definitions: [${avoidMeanings.join(" | ")}]. `;
  }

  return `
    You are an English learning assistant.
    ${userInfo}
    ${refinementInstructions}
    Given the word or phrase "${word}", return complete learning information in JSON format.
    (If the word or phrase is invalid or does not exist, return null instead)

    Respond ONLY with valid JSON that matches this structure:
    {
    "word": "",
    "meanings": [
        {
        "pronunciation": "",
        "cefrLevel": "",
        "definition": "",
        "partOfSpeech": "",
        "examples": ["example_1", "example_2", "example_3"],
        "synonyms": "",
        "antonyms": ""
        }
    ]
    }

    Rules:
    - If the input is a phrase (multiple words):
        - "pronunciation" and "partOfSpeech" should be empty strings. "cefrLevel" should be null.
    - If the input is a single word:
        - "pronunciation" should be in International Phonetic Alphabet (IPA) format, enclosed in slashes (e.g., /prəˌnʌnsiˈeɪʃn/).
        - "cefrLevel" must be one of: A1, A2, B1, B2, C1, C2 (or null).
    - "examples" should be an array of strings.
    - For each meaning, include only synonyms and antonyms that match its specific sense and part of speech.
    - Keep both fields as strings. For each field independently, return up to three comma-separated entries, or an empty string if there are no suitable entries. Never invent entries to reach a fixed count.
    - Keep definitions and examples suitable for the user’s level.
    - No explanations outside JSON.
`;
}
