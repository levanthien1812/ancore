import { emailVerificationTemplate } from "@/lib/email-templates/email-verification";
import { resetPasswordTemplate } from "@/lib/email-templates/reset-password-template";

type Recipient = { email: string; name: string | null };

const entities: Record<string, string> = {
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
};
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => entities[character]);

export const verificationMinutes = Number(process.env.EMAIL_TOKEN_EXPIRES_IN || 60);
export const resetMinutes = Number(process.env.RESET_TOKEN_EXPIRES_IN || 5);

async function send(recipient: Recipient, subject: string, html: string) {
  const { resend } = await import("@/lib/resend");
  const { error } = await resend.emails.send({
    from: `Ancore <${process.env.RESEND_FROM_EMAIL}>`,
    to: recipient.email,
    subject,
    html,
  });
  if (error) throw new Error("Could not send account email.");
}

export function sendVerificationEmail(recipient: Recipient, token: string) {
  return send(recipient, "Verify your Ancore email address", emailVerificationTemplate({
    userName: escapeHtml(recipient.name ?? ""),
    email: escapeHtml(recipient.email),
    token,
    tokenExpiresIn: verificationMinutes,
  }));
}

export function sendResetEmail(recipient: Recipient, token: string, mobile: boolean) {
  const url = new URL("/reset-password", process.env.NEXT_PUBLIC_APP_URL);
  url.searchParams.set("token", token);
  return send(recipient, "Reset your password", resetPasswordTemplate({
    userName: escapeHtml(recipient.name ?? ""),
    email: escapeHtml(recipient.email),
    resetPasswordUrl: escapeHtml(url.toString()),
    tokenExpiresIn: resetMinutes,
    mobileResetCode: mobile ? token : undefined,
  }));
}
