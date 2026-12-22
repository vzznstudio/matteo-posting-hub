-- Views and likes of our own posts, one reading per post and day.
ALTER TABLE "PostTarget" ADD COLUMN "liveAt" TIMESTAMP(3), ADD COLUMN "statsAt" TIMESTAMP(3), ADD COLUMN "statsError" TEXT;

CREATE TABLE "PostStat" (
    "id" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "day" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "views" INTEGER NOT NULL,
    "reach" INTEGER,
    "likes" INTEGER,
    "comments" INTEGER,
    "shares" INTEGER,
    "saves" INTEGER,

    CONSTRAINT "PostStat_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PostStat_targetId_day_key" ON "PostStat"("targetId", "day");

ALTER TABLE "PostStat" ADD CONSTRAINT "PostStat_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "PostTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE;
