BEGIN;

-- CreateEnum
CREATE TYPE "AIFeature" AS ENUM ('WORD_AUTOFILL', 'WORD_ENRICHMENT', 'REVIEW_HINT', 'QUIZ_GENERATION', 'TALK_RESPONSE', 'TALK_TRANSCRIPTION', 'DISTRACTOR_GENERATION', 'WORD_OF_THE_DAY');

-- CreateEnum
CREATE TYPE "AIRequestStatus" AS ENUM ('PENDING', 'SUCCESSFUL', 'FAILED', 'EXPIRED');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "aiDailyAllowance" INTEGER;

-- CreateTable
CREATE TABLE "AIDailyUsage" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "allowance" INTEGER NOT NULL,
    "consumedCredits" INTEGER NOT NULL DEFAULT 0,
    "reservedCredits" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "AIDailyUsage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIUsageLog" (
    "id" TEXT NOT NULL,
    "principal" TEXT NOT NULL,
    "requestKey" TEXT NOT NULL,
    "inputHash" TEXT NOT NULL,
    "userId" TEXT,
    "dailyUsageId" TEXT,
    "feature" "AIFeature" NOT NULL,
    "status" "AIRequestStatus" NOT NULL,
    "creditsCharged" INTEGER NOT NULL DEFAULT 0,
    "reservedCredits" INTEGER NOT NULL DEFAULT 0,
    "reservedCostMicros" INTEGER NOT NULL DEFAULT 0,
    "estimatedCostMicros" INTEGER NOT NULL DEFAULT 0,
    "costUncertain" BOOLEAN NOT NULL DEFAULT false,
    "provider" TEXT,
    "model" TEXT,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "cachedInputTokens" INTEGER NOT NULL DEFAULT 0,
    "audioSeconds" DOUBLE PRECISION,
    "cacheHit" BOOLEAN NOT NULL DEFAULT false,
    "cacheKey" TEXT,
    "result" JSONB,
    "resultExpiresAt" TIMESTAMP(3),
    "errorCode" TEXT,
    "durationMs" INTEGER,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "AIUsageLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AIResponseCache" (
    "key" TEXT NOT NULL,
    "userId" TEXT,
    "response" JSONB NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AIResponseCache_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "AIDailyUsage_userId_date_key" ON "AIDailyUsage"("userId", "date");

-- CreateIndex
CREATE INDEX "AIUsageLog_principal_createdAt_idx" ON "AIUsageLog"("principal", "createdAt");

-- CreateIndex
CREATE INDEX "AIUsageLog_status_expiresAt_idx" ON "AIUsageLog"("status", "expiresAt");

-- CreateIndex
CREATE INDEX "AIUsageLog_cacheKey_status_idx" ON "AIUsageLog"("cacheKey", "status");

-- CreateIndex
CREATE INDEX "AIUsageLog_createdAt_idx" ON "AIUsageLog"("createdAt");

-- CreateIndex
CREATE INDEX "AIUsageLog_dailyUsageId_status_idx" ON "AIUsageLog"("dailyUsageId", "status");

-- CreateIndex
CREATE INDEX "AIUsageLog_resultExpiresAt_idx" ON "AIUsageLog"("resultExpiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "AIUsageLog_principal_requestKey_key" ON "AIUsageLog"("principal", "requestKey");

-- CreateIndex
CREATE INDEX "AIResponseCache_expiresAt_idx" ON "AIResponseCache"("expiresAt");

-- CreateIndex
CREATE INDEX "AIResponseCache_userId_idx" ON "AIResponseCache"("userId");

-- AddForeignKey
ALTER TABLE "AIDailyUsage" ADD CONSTRAINT "AIDailyUsage_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIUsageLog" ADD CONSTRAINT "AIUsageLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIUsageLog" ADD CONSTRAINT "AIUsageLog_dailyUsageId_fkey" FOREIGN KEY ("dailyUsageId") REFERENCES "AIDailyUsage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AIResponseCache" ADD CONSTRAINT "AIResponseCache_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
