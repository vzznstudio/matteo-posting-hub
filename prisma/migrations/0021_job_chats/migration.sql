-- CreateTable
CREATE TABLE "JobChat" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "sessionId" TEXT NOT NULL,
    "model" TEXT NOT NULL DEFAULT '',
    "messages" INTEGER NOT NULL DEFAULT 0,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JobChat_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "JobChat_sessionId_key" ON "JobChat"("sessionId");

-- CreateIndex
CREATE INDEX "JobChat_jobId_idx" ON "JobChat"("jobId");

-- CreateIndex
CREATE INDEX "JobChat_startedAt_idx" ON "JobChat"("startedAt");
