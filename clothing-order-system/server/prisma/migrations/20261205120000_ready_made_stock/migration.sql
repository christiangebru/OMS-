-- Ready-made stock made in the workshop. Additive only.
ALTER TABLE "customers" ADD COLUMN "isStock" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "orders" ADD COLUMN "forStock" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "orders_forStock_idx" ON "orders"("forStock");
