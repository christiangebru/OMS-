-- Showroom sales of ready-made pieces. Additive only.
CREATE TABLE "sales" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "tenantId" TEXT NOT NULL DEFAULT 'default',
    "saleNo" TEXT NOT NULL,
    "saleTotal" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "method" TEXT NOT NULL DEFAULT 'cash',
    "customerName" TEXT NOT NULL DEFAULT '',
    "customerPhone" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "soldBy" TEXT,
    "soldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sales_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sales_saleNo_key" ON "sales"("saleNo");
CREATE INDEX "sales_tenantId_idx" ON "sales"("tenantId");
CREATE INDEX "sales_soldAt_idx" ON "sales"("soldAt");

ALTER TABLE "order_items" ADD COLUMN "saleId" TEXT;
ALTER TABLE "order_items" ADD COLUMN "soldPrice" DOUBLE PRECISION;
CREATE INDEX "order_items_saleId_idx" ON "order_items"("saleId");
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;
