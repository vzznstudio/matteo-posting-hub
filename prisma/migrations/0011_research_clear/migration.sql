-- Clearing finished items from the Research page hides them; nothing is deleted. Additive only.
ALTER TABLE "Reference" ADD COLUMN "hiddenAt" TIMESTAMP(3);
ALTER TABLE "Job" ADD COLUMN "hiddenAt" TIMESTAMP(3);
