import { prisma } from "@/db/prisma";
import { DEFAULT_DAILY_AI_REQUEST, DEFAULT_MONTHLY_AI_REQUEST } from "@/lib/constants/constant";

export async function recordAIUsage(userId: string, amount: number) {
  const aiQuota = await prisma.aIQuota.findFirst({
    where: { userId },
  });
  if (!aiQuota) {
    await prisma.aIQuota.create({
      data: {
        userId,
        dailyUsed: amount,
        monthlyUsed: amount,
        dailyLimit: DEFAULT_DAILY_AI_REQUEST,
        monthlyLimit: DEFAULT_MONTHLY_AI_REQUEST,
        dailyResetAt: new Date(),
        monthlyResetAt: new Date(),
      },
    });
  } else {
    const resetDate = new Date();
    resetDate.setDate(resetDate.getDate() - 1);
    if (aiQuota.dailyResetAt < resetDate) {
      aiQuota.dailyUsed = 0;
      aiQuota.dailyResetAt = new Date();
    }
    if (aiQuota.monthlyResetAt < resetDate) {
      aiQuota.monthlyUsed = 0;
      aiQuota.monthlyResetAt = new Date();
    }

    await prisma.aIQuota.update({
      where: { userId },
      data: {
        dailyUsed: aiQuota.dailyUsed + amount,
        monthlyUsed: aiQuota.monthlyUsed + amount,
      },
    });
  }
  return { success: true };
}

export async function checkQuotaForUser(userId: string) {
  const aiQuota = await prisma.aIQuota.findUnique({
    where: { userId },
  });
  if (!aiQuota) {
    return { success: true };
  }
  if (
    aiQuota.dailyUsed >= aiQuota.dailyLimit ||
    aiQuota.monthlyUsed >= aiQuota.monthlyLimit
  ) {
    return {
      success: false,
      message: "Daily or monthly AI request limit reached.",
    };
  }
  return { success: true };
}
