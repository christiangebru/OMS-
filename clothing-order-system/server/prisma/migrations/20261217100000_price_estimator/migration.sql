-- Price estimator and order discount (additive only).
ALTER TABLE "orders" ADD COLUMN "discountAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "discountPercent" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "discountReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "discountBy" TEXT;

ALTER TABLE "order_items" ADD COLUMN "fabricCost" DOUBLE PRECISION,
  ADD COLUMN "listPrice" DOUBLE PRECISION,
  ADD COLUMN "lowestPrice" DOUBLE PRECISION;

CREATE TABLE "pricing_settings" (
  "tenantId" TEXT NOT NULL DEFAULT 'default',
  "marginPercent" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "generalAmount" DOUBLE PRECISION NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pricing_settings_pkey" PRIMARY KEY ("tenantId")
);

CREATE TABLE "fabric_prices" (
  "tenantId" TEXT NOT NULL DEFAULT 'default',
  "clothingType" TEXT NOT NULL,
  "fabric" TEXT NOT NULL,
  "price" DOUBLE PRECISION NOT NULL,
  CONSTRAINT "fabric_prices_pkey" PRIMARY KEY ("tenantId","clothingType","fabric")
);
