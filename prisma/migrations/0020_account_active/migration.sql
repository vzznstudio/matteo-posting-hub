-- On/off switch per account in Setup: posts skip accounts that are off.
ALTER TABLE "Account" ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true;
