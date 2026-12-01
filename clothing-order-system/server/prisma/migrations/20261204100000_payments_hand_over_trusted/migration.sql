-- Additive only: new table and new nullable/defaulted columns. Existing rows keep their ids.

ALTER TABLE "customers" ADD COLUMN IF NOT EXISTS "trusted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "handedOverAt" TIMESTAMP(3);

CREATE TABLE IF NOT EXISTS "payments" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "orderId" TEXT NOT NULL,
    "amount" DOUBLE PRECISION NOT NULL,
    "method" TEXT NOT NULL DEFAULT 'cash',
    "paidAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "note" TEXT NOT NULL DEFAULT '',
    "recordedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "payments_orderId_idx" ON "payments"("orderId");
CREATE INDEX IF NOT EXISTS "payments_paidAt_idx" ON "payments"("paidAt");
DO $$ BEGIN
  ALTER TABLE "payments" ADD CONSTRAINT "payments_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- The deposit already taken on each order becomes its first payment (method unknown).
INSERT INTO "payments" ("orderId", "amount", "method", "paidAt", "note")
SELECT o."id", o."depositPaid", 'other', o."createdAt", 'Deposit (recorded before payment history)'
FROM "orders" o
WHERE o."depositPaid" > 0
  AND NOT EXISTS (SELECT 1 FROM "payments" p WHERE p."orderId" = o."id");

-- Orders already delivered: every garment counts as handed over.
UPDATE "order_items" i SET "handedOverAt" = o."updatedAt"
FROM "orders" o
WHERE i."order" = o."id" AND o."productionStatus" = 'delivered' AND i."handedOverAt" IS NULL;
