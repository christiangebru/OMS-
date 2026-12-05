-- Ready-made batches get their own name instead of the shared "Ready-made stock".
ALTER TABLE "orders" ADD COLUMN "batchName" TEXT NOT NULL DEFAULT '';
