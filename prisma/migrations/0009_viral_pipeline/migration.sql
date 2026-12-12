-- Viral pipeline: references to approve, jobs for Claude Code. Additive only.
ALTER TABLE "Group" ADD COLUMN "niche" TEXT,
ADD COLUMN "persona" TEXT,
ADD COLUMN "character" TEXT NOT NULL DEFAULT '';

ALTER TABLE "Media" ADD COLUMN "source" TEXT NOT NULL DEFAULT 'upload';

ALTER TABLE "Post" ADD COLUMN "referenceId" TEXT;

CREATE TABLE "Reference" (
    "id" TEXT NOT NULL,
    "niche" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "shortcode" TEXT,
    "handle" TEXT,
    "views" INTEGER,
    "medianViews" INTEGER,
    "multiple" DOUBLE PRECISION,
    "likes" INTEGER,
    "postedAt" TIMESTAMP(3),
    "caption" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL DEFAULT '',
    "brief" TEXT NOT NULL DEFAULT '',
    "score" DOUBLE PRECISION,
    "clipMediaId" TEXT,
    "thumbMediaId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'scout',
    "status" TEXT NOT NULL DEFAULT 'new',
    "approvedFor" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" TIMESTAMP(3),
    CONSTRAINT "Reference_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Reference_shortcode_key" ON "Reference"("shortcode");
CREATE INDEX "Reference_status_idx" ON "Reference"("status");

CREATE TABLE "Job" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "dueAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "slotAt" TIMESTAMP(3),
    "referenceId" TEXT,
    "groupId" TEXT,
    "postId" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "leaseUntil" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Job_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "Job_status_dueAt_idx" ON "Job"("status", "dueAt");
ALTER TABLE "Job" ADD CONSTRAINT "Job_referenceId_fkey" FOREIGN KEY ("referenceId") REFERENCES "Reference"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Settings" ADD COLUMN "agentToken" TEXT;
