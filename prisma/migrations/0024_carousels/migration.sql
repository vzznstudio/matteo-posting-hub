-- AlterTable
ALTER TABLE "Post" ADD COLUMN     "carouselId" TEXT;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "carousels" JSONB;

-- CreateTable
CREATE TABLE "Carousel" (
    "id" TEXT NOT NULL,
    "num" SERIAL NOT NULL,
    "day" TEXT NOT NULL,
    "n" INTEGER NOT NULL,
    "slotAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'making',
    "jobId" TEXT,
    "topic" TEXT NOT NULL DEFAULT '',
    "format" TEXT NOT NULL DEFAULT '',
    "coverStyle" TEXT NOT NULL DEFAULT '',
    "hookEn" TEXT NOT NULL DEFAULT '',
    "hookIt" TEXT NOT NULL DEFAULT '',
    "titleEn" TEXT NOT NULL DEFAULT '',
    "titleIt" TEXT NOT NULL DEFAULT '',
    "captionEn" TEXT NOT NULL DEFAULT '',
    "captionIt" TEXT NOT NULL DEFAULT '',
    "slidesEn" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "slidesIt" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "inspiredBy" JSONB,
    "claims" JSONB,
    "images" JSONB,
    "feedback" JSONB,
    "enPostId" TEXT,
    "itPostId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Carousel_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Carousel_num_key" ON "Carousel"("num");

-- CreateIndex
CREATE UNIQUE INDEX "Carousel_jobId_key" ON "Carousel"("jobId");

-- CreateIndex
CREATE INDEX "Carousel_status_idx" ON "Carousel"("status");

-- CreateIndex
CREATE UNIQUE INDEX "Carousel_day_n_key" ON "Carousel"("day", "n");

