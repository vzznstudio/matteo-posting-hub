-- Reference groups: the accounts research watches per niche. Additive only.
CREATE TABLE "ReferenceGroup" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "handles" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ReferenceGroup_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "ReferenceGroup_name_key" ON "ReferenceGroup"("name");

-- Niches already typed on groups become reference groups.
INSERT INTO "ReferenceGroup" ("id", "name")
SELECT 'rg_' || md5("niche"), "niche" FROM "Group" WHERE "niche" IS NOT NULL GROUP BY "niche";
