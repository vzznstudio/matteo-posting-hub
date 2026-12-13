-- A short number for every reel (#1, #2, ...), oldest first, so a person and Claude can name one exactly.
CREATE SEQUENCE "Reference_num_seq";
ALTER TABLE "Reference" ADD COLUMN "num" INTEGER;
UPDATE "Reference" r SET "num" = o.n FROM (SELECT id, row_number() OVER (ORDER BY "createdAt", id) AS n FROM "Reference") o WHERE o.id = r.id;
SELECT setval('"Reference_num_seq"', COALESCE((SELECT max("num") FROM "Reference"), 0) + 1, false);
ALTER TABLE "Reference" ALTER COLUMN "num" SET DEFAULT nextval('"Reference_num_seq"');
ALTER TABLE "Reference" ALTER COLUMN "num" SET NOT NULL;
ALTER SEQUENCE "Reference_num_seq" OWNED BY "Reference"."num";
CREATE UNIQUE INDEX "Reference_num_key" ON "Reference"("num");

-- Posted ID per account post: <account>.<platform>_<nth post on that account>_<reference ID or noref>_<time>.
ALTER TABLE "PostTarget" ADD COLUMN "postedId" TEXT;
ALTER TABLE "PostTarget" ADD COLUMN "postedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "PostTarget_postedId_key" ON "PostTarget"("postedId");
-- Backfill everything already published, numbered per account in posting order.
UPDATE "PostTarget" t SET "postedAt" = o.at, "postedId" = o.pid FROM (
  SELECT t.id, COALESCE(p."scheduledAt", p."updatedAt") AS at,
    regexp_replace(lower(COALESCE(a.handle, a.name)), '[^a-z0-9._]', '', 'g') || '.' ||
    CASE a.platform WHEN 'instagram' THEN 'ig' WHEN 'facebook' THEN 'fb' WHEN 'youtube' THEN 'yt' WHEN 'tiktok' THEN 'tt' ELSE a.platform END || '_' ||
    row_number() OVER (PARTITION BY t."accountId" ORDER BY COALESCE(p."scheduledAt", p."updatedAt"), t.id) || '_' ||
    COALESCE('ref' || lpad(r."num"::text, 7, '0'), 'noref') || '_' ||
    to_char(COALESCE(p."scheduledAt", p."updatedAt") AT TIME ZONE 'UTC' AT TIME ZONE 'Europe/Rome', 'YYYYMMDD-HH24MI') AS pid
  FROM "PostTarget" t JOIN "Post" p ON p.id = t."postId" JOIN "Account" a ON a.id = t."accountId" LEFT JOIN "Reference" r ON r.id = p."referenceId"
  WHERE t.status = 'published'
) o WHERE o.id = t.id;
