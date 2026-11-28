-- Additive. A worker can hold a pile of garments; only one is being worked on.
ALTER TABLE "stage_checkpoints" ADD COLUMN IF NOT EXISTS "startedAt" TIMESTAMP(3);

-- Everything already checked in was started when it was checked in.
UPDATE "stage_checkpoints" SET "startedAt" = "checkedInAt" WHERE "startedAt" IS NULL;
