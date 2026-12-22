-- Accounts another system posts to (GTA clipping): still connected in Postiz/Postforme, locked off in this panel.
ALTER TABLE "Account" ADD COLUMN "offPanel" BOOLEAN NOT NULL DEFAULT false;
UPDATE "Account" SET "offPanel" = true, "active" = false WHERE "name" ILIKE '%gta%' OR "handle" ILIKE '%gta%';
