import { Prisma } from "@prisma/client";
import { compare, hashSync } from "bcrypt-ts-edge";
import { z } from "zod";

import { prisma } from "@/db/prisma";
import { userProfileSchema } from "@/lib/validators/user.validators";

const fields = {
  id: true, name: true, email: true, image: true, level: true,
  topics: true, nativeLanguage: true, dailyGoal: true,
} satisfies Prisma.UserSelect;

export async function getAccountProfile(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { ...fields, password: true } });
  if (!user) return null;
  const { password, ...profile } = user;
  return { ...profile, hasPassword: Boolean(password) };
}

export async function verifyAccountPassword(userId: string, password: string) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } });
  return Boolean(user?.password && await compare(password, user.password));
}

export async function updateAccountProfile(userId: string, input: z.infer<typeof userProfileSchema>) {
  const user = await prisma.user.findUnique({
    where: { id: userId }, select: { email: true, password: true, emailVerified: true },
  });
  if (!user) return { status: "missing" as const };
  // The profile image controls in the web form only preview the chosen file.
  const { password, newPassword, confirmNewPassword, image, ...profile } = input;
  void image;
  const changesPassword = Boolean(newPassword?.trim());
  if (changesPassword && (!password || !user.password || !await compare(password, user.password))) {
    return { status: "password" as const };
  }
  if (changesPassword && newPassword !== confirmNewPassword) return { status: "password" as const };

  const emailChanged = profile.email !== user.email;
  const requiresSignIn = emailChanged || changesPassword;
  const hashed = changesPassword && newPassword ? hashSync(newPassword) : undefined;
  try {
    return await prisma.$transaction(async (transaction) => {
      const updated = await transaction.user.updateMany({
        where: { id: userId, email: user.email, password: user.password, emailVerified: user.emailVerified },
        data: {
          ...profile, emailVerified: emailChanged ? false : user.emailVerified,
          ...(hashed && { password: hashed }),
        },
      });
      if (!updated.count) return { status: "changed" as const };
      if (requiresSignIn) {
        await transaction.verifyEmailToken.deleteMany({ where: { userId } });
        await transaction.resetPasswordToken.deleteMany({ where: { userId } });
        await transaction.mobileSession.deleteMany({ where: { userId } });
      }
      return { status: "saved" as const, requiresSignIn, emailChanged };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { status: "email" as const };
    }
    throw error;
  }
}
