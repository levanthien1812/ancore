import type { UserLevel } from "@prisma/client";
import { prisma } from "@/db/prisma";
import type { z } from "zod";
import type { onboardingFormSchema } from "@/lib/validators/user.validators";

export function saveOnboarding(userId: string, data: z.infer<typeof onboardingFormSchema>) {
  return prisma.user.update({
    where: { id: userId },
    data: { ...data, level: data.level as UserLevel, onboarded: true },
  });
}

export function setDailyWordEnabled(userId: string, enabled: boolean) {
  return prisma.userSettings.update({
    where: { userId },
    data: { wordOfTheDayEnabled: enabled },
  });
}
