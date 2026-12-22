-- Two Higgsfield accounts: which are in use and their last reported balances, and which one paid for a generation.
ALTER TABLE "Settings" ADD COLUMN "higgsfield" JSONB;
ALTER TABLE "CreditUse" ADD COLUMN "account" INTEGER NOT NULL DEFAULT 1;
