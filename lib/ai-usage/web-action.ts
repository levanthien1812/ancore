import { auth } from "@/auth";
import { AIError } from "./errors";

export async function aiAction<T>(run: (userId: string) => Promise<T>) {
  const session = await auth();
  if (!session?.user?.id) return { success: false as const, code: "UNAUTHORIZED", message: "Sign in to use AI." };
  try {
    return { success: true as const, data: await run(session.user.id) };
  } catch (error) {
    if (error instanceof AIError) {
      return { success: false as const, code: error.code, message: error.message, details: error.details };
    }
    console.error("AI action failed", error instanceof Error ? error.name : "UnknownError");
    return { success: false as const, code: "AI_UNAVAILABLE", message: "AI is temporarily unavailable. Try again." };
  }
}
