import { authenticateCronJobs } from "@/lib/actions/_helpers";
import { sendEmailRemindReviewSessions } from "@/lib/actions/review.actions";
import { NextResponse } from "next/server";
import { maintainAIUsage } from "@/lib/ai-usage/service";

export async function GET(request: Request) {
  if (!process.env.CRON_SECRET) return new Response("Unauthorized", { status: 401 });
  const authError = await authenticateCronJobs(request);
  if (authError) return authError;

  try {
    const [result] = await Promise.all([
      sendEmailRemindReviewSessions(),
      maintainAIUsage().catch((error: unknown) => {
        console.error("AI usage maintenance failed", error instanceof Error ? error.name : "UnknownError");
      }),
    ]);
    return NextResponse.json(result);
  } catch (error) {
    console.error("Reminder cron failed:", error);
    return NextResponse.json(
      {
        success: false,
        message: "Internal server error during reminder cron.",
      },
      { status: 500 },
    );
  }
}
