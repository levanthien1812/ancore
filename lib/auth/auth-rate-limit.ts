import { randomInt } from "node:crypto";
import { prisma } from "@/db/prisma";
import { hashToken } from "@/lib/utils/generate-token";

const WINDOW_MS = 15 * 60 * 1000;

export async function allowAuthAttempt(operation: string, principal: string, limit: number) {
  const now = Date.now();
  const window = Math.floor(now / WINDOW_MS);
  const key = hashToken(JSON.stringify([operation, principal.toLowerCase(), window]));
  const bucket = await prisma.mobileAuthRateLimit.upsert({
    where: { key },
    create: {
      key,
      expiresAt: new Date((window + 1) * WINDOW_MS),
    },
    update: { attempts: { increment: 1 } },
    select: { attempts: true },
  });
  if (randomInt(100) === 0) {
    await prisma.mobileAuthRateLimit.deleteMany({ where: { expiresAt: { lte: new Date(now) } } });
  }
  return bucket.attempts <= limit;
}
