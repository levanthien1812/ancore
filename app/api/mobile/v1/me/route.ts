import { mobilePreflight, mobileResponse, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { getMobileUser } from "@/lib/auth/mobile-session";

export const OPTIONS = mobilePreflight;

export function GET(request: Request) {
  return mobileResponse(request, async () => {
    const user = await getMobileUser(request);
    if (!user) rejectMobileRequest(401, "INVALID_SESSION");
    return user;
  });
}
