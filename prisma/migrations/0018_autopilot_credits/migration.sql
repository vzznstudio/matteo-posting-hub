ALTER TABLE "Settings" ADD COLUMN "autopilot" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CreditUse" (
    "id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "jobId" TEXT,
    "groupId" TEXT,
    "kind" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "seconds" DOUBLE PRECISION,
    "credits" DOUBLE PRECISION NOT NULL,
    "what" TEXT NOT NULL DEFAULT '',
    "hfJobId" TEXT,
    CONSTRAINT "CreditUse_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CreditUse_at_idx" ON "CreditUse"("at");
CREATE UNIQUE INDEX "CreditUse_hfJobId_key" ON "CreditUse"("hfJobId");
