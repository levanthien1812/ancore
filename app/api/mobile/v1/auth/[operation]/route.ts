import { isIP } from "node:net";
import { z } from "zod";

import { registerAccount, requestPasswordReset, resendAccountVerification, resetAccountPassword, verifyAccountEmail } from "@/lib/auth/account";
import { allowAuthAttempt } from "@/lib/auth/auth-rate-limit";
import { checkCredentials } from "@/lib/auth/credentials";
import { mobilePreflight, mobileResponse, readMobileInput, rejectMobileRequest } from "@/lib/auth/mobile-http";
import { createMobileSession, refreshMobileSession, revokeMobileSession } from "@/lib/auth/mobile-session";
import { forgotPasswordFormSchema, resetPasswordFormSchema, signInFormSchema, signUpFormSchema, verifyEmailFormSchema } from "@/lib/validators/user.validators";

const refreshInput = z.object({ refreshToken: z.string().regex(/^[a-f0-9]{64}$/) });
const emailInput = forgotPasswordFormSchema.extend({ email: z.string().trim().email().max(254) });
const operationSchema = z.enum([
  "sign-in", "sign-up", "verify-email", "resend-verification",
  "forgot-password", "reset-password", "refresh", "sign-out",
]);

async function limit(operation: string, key: string, attempts: number) {
  if (!(await allowAuthAttempt(operation, key, attempts))) rejectMobileRequest(429, "TOO_MANY_ATTEMPTS");
}

type Context = { params: Promise<{ operation: string }> };

export const OPTIONS = mobilePreflight;

export function POST(request: Request, context: Context) {
  return mobileResponse(request, async () => {
    const result = operationSchema.safeParse((await context.params).operation);
    if (!result.success) rejectMobileRequest(404, "UNKNOWN_OPERATION");
    const operation = result.data;

    if (operation !== "refresh" && operation !== "sign-out") {
      const ip = process.env.VERCEL === "1"
        ? request.headers.get("x-vercel-forwarded-for")?.split(",")[0].trim()
        : undefined;
      const trustedIp = ip && isIP(ip) ? ip : null;
      await limit(`request:${operation}`, trustedIp ?? "global", trustedIp ? 60 : 1000);
    }

    switch (operation) {
      case "sign-in": {
        const { email, password } = await readMobileInput(request, signInFormSchema.extend(emailInput.shape));
        await limit(operation, email, 15);
        const credentials = await checkCredentials(email, password);
        if (credentials.status === "invalid") rejectMobileRequest(401, "INVALID_CREDENTIALS");
        if (credentials.status === "unverified") rejectMobileRequest(403, "EMAIL_NOT_VERIFIED");
        return createMobileSession(credentials.user);
      }
      case "sign-up": {
        const input = await readMobileInput(request, signUpFormSchema.safeExtend({
          ...emailInput.shape,
          name: z.string().trim().min(1).max(100),
        }));
        await limit(operation, input.email, 3);
        if (!(await registerAccount(input))) rejectMobileRequest(409, "ACCOUNT_EXISTS");
        return;
      }
      case "verify-email": {
        const { email, token } = await readMobileInput(request, verifyEmailFormSchema.extend(emailInput.shape));
        const verified = await verifyAccountEmail(email, token);
        if (verified === "limited") rejectMobileRequest(429, "TOO_MANY_ATTEMPTS");
        if (verified !== "verified") rejectMobileRequest(422, "INVALID_VERIFICATION_CODE");
        return;
      }
      case "resend-verification": {
        const { email } = await readMobileInput(request, emailInput);
        await limit(operation, email, 3);
        await resendAccountVerification(email);
        return;
      }
      case "forgot-password": {
        const { email } = await readMobileInput(request, emailInput);
        await limit(operation, email, 3);
        await requestPasswordReset(email, true);
        return;
      }
      case "reset-password": {
        const { token, password } = await readMobileInput(request, resetPasswordFormSchema);
        if (!(await resetAccountPassword(token, password))) rejectMobileRequest(422, "INVALID_RESET_CODE");
        return;
      }
      case "refresh": {
        const { refreshToken } = await readMobileInput(request, refreshInput);
        const session = await refreshMobileSession(refreshToken);
        if (!session) rejectMobileRequest(401, "INVALID_SESSION");
        return session;
      }
      case "sign-out": {
        const { refreshToken } = await readMobileInput(request, refreshInput);
        await revokeMobileSession(refreshToken);
      }
    }
  });
}
