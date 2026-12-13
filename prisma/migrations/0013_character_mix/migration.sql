-- Characters in several reference groups with weights, per-character queues, and a switch for making videos. Additive only.
CREATE TABLE "GroupMix" (
    "groupId" TEXT NOT NULL,
    "referenceGroup" TEXT NOT NULL,
    "weight" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "GroupMix_pkey" PRIMARY KEY ("groupId","referenceGroup")
);
ALTER TABLE "GroupMix" ADD CONSTRAINT "GroupMix_groupId_fkey" FOREIGN KEY ("groupId") REFERENCES "Group"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "Assignment" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "referenceId" TEXT NOT NULL,
    "referenceGroup" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "slotAt" TIMESTAMP(3),
    "jobId" TEXT,
    "postId" TEXT,
    "rolled" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Assignment_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Assignment_groupId_referenceId_key" ON "Assignment"("groupId", "referenceId");
CREATE INDEX "Assignment_groupId_status_idx" ON "Assignment"("groupId", "status");

ALTER TABLE "Settings" ADD COLUMN "makeVideos" BOOLEAN NOT NULL DEFAULT false;

-- Each group's current reference group becomes 100% of its mix.
INSERT INTO "GroupMix" ("groupId", "referenceGroup", "weight") SELECT "id", "niche", 100 FROM "Group" WHERE "niche" IS NOT NULL;
