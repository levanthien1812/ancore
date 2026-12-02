import { revalidatePath } from "next/cache";

import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { changeWord } from "@/lib/words/library";
import { requireWord, requireWordUser, withWordConflict, wordId, wordPatch } from "@/lib/words/mobile-words";

type Context = { params: Promise<{ id: string }> };

export const OPTIONS = mobilePreflight;

export function PATCH(request: Request, context: Context) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const id = wordId.safeParse((await context.params).id);
    if (!id.success) rejectMobileRequest(422, "INVALID_INPUT");
    const input = await readMobileInput(request, wordPatch);
    const word = requireWord(await withWordConflict(() => changeWord(userId, id.data, input)));
    revalidatePath("/words");
    revalidatePath("/");
    return word;
  });
}
