-- Off until it is switched on in Settings. Posts published before that get no story.
ALTER TABLE "Settings" ADD COLUMN "stories" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "Story" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "remoteId" TEXT,
    "url" TEXT,
    "error" TEXT,
    "tries" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Story_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Story_targetId_key" ON "Story"("targetId");

-- CreateIndex
CREATE INDEX "Story_status_idx" ON "Story"("status");

-- AddForeignKey
ALTER TABLE "Story" ADD CONSTRAINT "Story_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "PostTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
