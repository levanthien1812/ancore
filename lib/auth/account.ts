import { hash } from "bcrypt-ts-edge";
import { Prisma } from "@prisma/client";
import { addMinutes } from "date-fns";

import { prisma } from "@/db/prisma";
import { INITIAL_USER_SETTINGS } from "@/lib/constants/initial-values";
import {
  generateResetPasswordToken,
  generateVerificationToken,
  hashToken,
  hashVerificationToken,
} from "@/lib/utils/generate-token";

import { resetMinutes, sendResetEmail, sendVerificationEmail, verificationMinutes } from "./account-email";
import { allowAuthAttempt } from "./auth-rate-limit";
import { findUserByEmail } from "./credentials";

const recipientFields = { id: true, email: true, name: true, emailVerified: true } as const;
type AccountRecipient = Prisma.UserGetPayload<{ select: typeof recipientFields }>;

class UnusableToken extends Error {}
const passwordHashRounds = 10;

async function issueVerification(user: AccountRecipient) {
  const { token, hash } = generateVerificationToken(user.id, user.email);
  const challenge = await prisma.verifyEmailToken.create({
    data: { token: hash, userId: user.id, expiresAt: addMinutes(new Date(), verificationMinutes) },
  });
  try {
    await sendVerificationEmail(user, token);
  } catch (error) {
    await prisma.verifyEmailToken.deleteMany({ where: { id: challenge.id } });
    throw error;
  }
}

export async function registerAccount(input: { name: string; email: string; password: string }) {
  const email = input.email.toLowerCase();
  if (await prisma.user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true },
  })) return false;
  const password = await hash(input.password, passwordHashRounds);
  let user: AccountRecipient;
  try {
    user = await prisma.user.create({
      data: { email, name: input.name, password },
      select: recipientFields,
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return false;
    throw error;
  }
  await issueVerification(user);
  return true;
}

export async function resendAccountVerification(email: string) {
  const user = await findUserByEmail(email);
  if (!user || user.emailVerified) return false;
  await issueVerification(user);
  return true;
}

export async function verifyAccountEmail(email: string, code: string) {
  if (!/^\d{6}$/.test(code)) return "invalid";
  if (!(await allowAuthAttempt("verify-email", email, 10))) return "limited";
  const user = await findUserByEmail(email);
  if (!user || user.emailVerified) return "invalid";

  const challenge = await prisma.verifyEmailToken.findFirst({
    where: {
      userId: user.id,
      token: { in: [hashVerificationToken(user.id, user.email, code), hashToken(code)] },
      expiresAt: { gt: new Date() },
    },
  });
  if (!challenge) return "invalid";

  try {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.user.updateMany({
        where: { id: user.id, email: user.email, emailVerified: false },
        data: { emailVerified: true },
      });
      if (!updated.count) throw new UnusableToken();
      const consumed = await tx.verifyEmailToken.deleteMany({
        where: { id: challenge.id, userId: user.id, expiresAt: { gt: new Date() } },
      });
      if (!consumed.count) throw new UnusableToken();
      await tx.verifyEmailToken.deleteMany({ where: { userId: user.id } });
      await tx.mobileSession.deleteMany({ where: { userId: user.id } });
      await tx.userSettings.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...INITIAL_USER_SETTINGS },
        update: {},
      });
    });
    return "verified";
  } catch (error) {
    if (error instanceof UnusableToken) return "invalid";
    throw error;
  }
}

export async function requestPasswordReset(email: string, mobile = false) {
  const user = await findUserByEmail(email);
  if (!user) return false;
  const { token, hash } = generateResetPasswordToken();
  const challenge = await prisma.resetPasswordToken.create({
    data: { token: hash, userId: user.id, expiresAt: addMinutes(new Date(), resetMinutes) },
  });
  try {
    await sendResetEmail(user, token, mobile);
  } catch (error) {
    await prisma.resetPasswordToken.deleteMany({ where: { id: challenge.id } });
    throw error;
  }
  return true;
}

export async function resetAccountPassword(token: string, password: string) {
  if (!/^[a-f0-9]{64}$/.test(token)) return false;
  const challenge = await prisma.resetPasswordToken.findUnique({
    where: { token: hashToken(token), expiresAt: { gt: new Date() } },
  });
  if (!challenge) return false;

  const passwordHash = await hash(password, passwordHashRounds);
  try {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: challenge.userId }, data: { password: passwordHash } });
      const consumed = await tx.resetPasswordToken.deleteMany({
        where: { id: challenge.id, expiresAt: { gt: new Date() } },
      });
      if (!consumed.count) throw new UnusableToken();
      await tx.resetPasswordToken.deleteMany({ where: { userId: challenge.userId } });
      await tx.mobileSession.deleteMany({ where: { userId: challenge.userId } });
    });
    return true;
  } catch (error) {
    if (error instanceof UnusableToken) return false;
    throw error;
  }
}
