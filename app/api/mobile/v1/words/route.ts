import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { z } from "zod";

import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { publishNotification } from "@/lib/notifications/inbox";
import { saveWordSchema } from "@/lib/validators/word.validators";
import { listWords, storeWord, vocabularyPageSize } from "@/lib/words/library";
import { requireWord, requireWordUser, withWordConflict, wordId } from "@/lib/words/mobile-words";

export const OPTIONS = mobilePreflight;

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const params = new URL(request.url).searchParams;
    const page = z.coerce.number().int().min(1).max(100000).safeParse(params.get("page") ?? 1);
    if (!page.success) rejectMobileRequest(422, "INVALID_INPUT");
    return listWords(userId, { page: page.data, limit: vocabularyPageSize });
  });
}

export function POST(request: Request) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const { id, ...input } = await readMobileInput(request, saveWordSchema.extend({
      id: wordId.nullish(),
    }), 128 * 1024);
    const { word, notification } = requireWord(await withWordConflict(() => storeWord(userId, id ?? null, input)));
    if (notification) after(() => publishNotification(notification));
    revalidatePath("/words");
    revalidatePath("/");
    return word;
  });
}
