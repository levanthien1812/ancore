import { z } from "zod";
import { activitiesDateRange, dailyActivities } from "@/lib/activities/history";
import { mobilePreflight, mobileResponse, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";

export const OPTIONS = mobilePreflight;

const timezone = z.string().min(1).max(100).refine((value) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
});
const query = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("day"), date: z.iso.date(), timezone }),
  z.object({ mode: z.literal("range"), timezone }),
]);

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
    if (!input.success) rejectMobileRequest(422, "INVALID_INPUT");
    return input.data.mode === "day"
      ? dailyActivities(user.id, input.data.date, input.data.timezone)
      : activitiesDateRange(user.id, input.data.timezone);
  });
}
