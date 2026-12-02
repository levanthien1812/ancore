import { createHash, createHmac, randomBytes, randomInt } from "crypto";

export const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export const hashVerificationToken = (userId: string, email: string, token: string) => {
  const secret = process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET;
  const input = JSON.stringify(["email-verification", userId, email, token]);
  return secret ? createHmac("sha256", secret).update(input).digest("hex") : hashToken(input);
};

export const generateVerificationToken = (userId: string, email: string) => {
  const token = randomInt(100000, 1000000).toString();
  return { token, hash: hashVerificationToken(userId, email, token) };
};

export const generateResetPasswordToken = () => {
  const token = randomBytes(32).toString("hex");
  return { token, hash: hashToken(token) };
};
