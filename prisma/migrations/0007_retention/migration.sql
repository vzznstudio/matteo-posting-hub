-- Media goes to the bin after 90 days and is deleted 30 days later.
ALTER TABLE "Settings" ALTER COLUMN "autoTrashDays" SET DEFAULT 90,
ALTER COLUMN "purgeDays" SET DEFAULT 30;

-- Move the saved setting too, but only if it was never changed from the old defaults.
UPDATE "Settings" SET "autoTrashDays" = 90, "purgeDays" = 30 WHERE "autoTrashDays" = 30 AND "purgeDays" = 7;
