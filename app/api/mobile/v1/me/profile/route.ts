import { SAMPLE_TOPICS } from "@/lib/constants/enums";
import { getAccountProfile, updateAccountProfile } from "@/lib/account/profile";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";
import { userProfileSchema } from "@/lib/validators/user.validators";

export const OPTIONS = mobilePreflight;

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const profile = await getAccountProfile(user.id);
    if (!profile) rejectMobileRequest(404, "ACCOUNT_NOT_FOUND");
    return { profile, suggestedTopics: SAMPLE_TOPICS };
  });
}

export function PATCH(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    const input = await readMobileInput(request, userProfileSchema);
    const result = await updateAccountProfile(user.id, input);
    switch (result.status) {
      case "missing": rejectMobileRequest(404, "ACCOUNT_NOT_FOUND");
      case "password": rejectMobileRequest(422, "ACCOUNT_PASSWORD_INCORRECT");
      case "email": rejectMobileRequest(409, "ACCOUNT_EXISTS");
      case "changed": rejectMobileRequest(409, "ACCOUNT_CHANGED");
    }
    return { requiresSignIn: result.requiresSignIn, emailChanged: result.emailChanged };
  });
}
