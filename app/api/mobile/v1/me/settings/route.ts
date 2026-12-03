import { defaultIntervals, getAccountSettings, updateAccountSettings } from "@/lib/account/settings";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { userSettingsSchema } from "@/lib/validators/user.validators";

export const OPTIONS = mobilePreflight;
const settingsInput = userSettingsSchema.refine(({ timezone }) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}, { path: ["timezone"] });

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const settings = await getAccountSettings(user.id);
    const timezones = [...new Set(["UTC", settings.timezone, ...Intl.supportedValuesOf("timeZone")])];
    return {
      settings, defaultIntervals, timezones,
      reviewReminderStep: Number(process.env.NEXT_PUBLIC_REVIEW_REMINDER_INTERVAL_MINUTES) || 10,
    };
  });
}

export function PATCH(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    return updateAccountSettings(user.id, await readMobileInput(request, settingsInput));
  });
}
