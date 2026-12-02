import { mobilePreflight, mobileResponse, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { requireWord, requireWordUser, wordId } from "@/lib/words/mobile-words";
import { readWordReview } from "@/lib/words/review-info";

type Context = { params: Promise<{ id: string }> };

export const OPTIONS = mobilePreflight;

export function GET(request: Request, context: Context) {
  return mobileResponse(request, async () => {
    const userId = await requireWordUser(request);
    const id = wordId.safeParse((await context.params).id);
    if (!id.success) rejectMobileRequest(422, "INVALID_INPUT");
    return requireWord(await readWordReview(userId, id.data));
  });
}
