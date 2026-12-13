-- Research per reference group: what a run covers, what it found, how a group ranks. Additive only.
ALTER TABLE "Job" ADD COLUMN "payload" JSONB,
ADD COLUMN "result" JSONB;
ALTER TABLE "ReferenceGroup" ADD COLUMN "rankBy" TEXT NOT NULL DEFAULT 'views',
ADD COLUMN "researchedAt" JSONB NOT NULL DEFAULT '{}';
