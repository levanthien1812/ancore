import { z } from "zod";
import { getAIUsage } from "@/lib/ai-usage/service";
import { getAIUsageStatistics } from "@/lib/ai-usage/statistics";
import { enrichMeaning, reviewHint, standaloneDistractors } from "@/lib/ai-usage/vocabulary";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";

export const OPTIONS = mobilePreflight;
const id = z.string().min(1).max(100);
const statisticsRange = z.enum(["7", "30"]).transform((value) => value === "7" ? 7 : 30);
const operation = z.discriminatedUnion("action", [
  z.object({ action: z.literal("hint"), wordId: id }),
  z.object({ action: z.literal("enrich"), wordId: id, meaningId: id }),
  z.object({ action: z.literal("distractors"), wordId: id }),
]);

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const days = new URL(request.url).searchParams.get("days");
    if (days === null) return getAIUsage(user.id);
    const range = statisticsRange.safeParse(days);
    if (!range.success) rejectMobileRequest(422, "INVALID_INPUT");
    return getAIUsageStatistics(user.id, range.data);
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = await readMobileInput(request, operation);
    const key = request.headers.get("Idempotency-Key");
    switch (input.action) {
      case "hint": return reviewHint(user.id, input.wordId, key);
      case "enrich": return enrichMeaning(user.id, input.wordId, input.meaningId, key);
      case "distractors": return standaloneDistractors(user.id, input.wordId, key);
    }
  });
}
