-- CreateTable
CREATE TABLE "DriveBatch" (
    "id" TEXT NOT NULL,
    "num" SERIAL NOT NULL,
    "groupId" TEXT NOT NULL,
    "folderId" TEXT NOT NULL,
    "folderName" TEXT NOT NULL DEFAULT '',
    "everyMinutes" INTEGER NOT NULL,
    "caption" TEXT NOT NULL DEFAULT '',
    "accounts" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" TEXT NOT NULL DEFAULT 'planned',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriveBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DriveItem" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "driveId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slotAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'waiting',
    "tries" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "mediaId" TEXT,
    "postId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DriveItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DriveBatch_num_key" ON "DriveBatch"("num");

-- CreateIndex
CREATE INDEX "DriveBatch_status_idx" ON "DriveBatch"("status");

-- CreateIndex
CREATE INDEX "DriveItem_driveId_idx" ON "DriveItem"("driveId");

-- CreateIndex
CREATE UNIQUE INDEX "DriveItem_batchId_position_key" ON "DriveItem"("batchId", "position");

-- AddForeignKey
ALTER TABLE "DriveItem" ADD CONSTRAINT "DriveItem_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "DriveBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;

