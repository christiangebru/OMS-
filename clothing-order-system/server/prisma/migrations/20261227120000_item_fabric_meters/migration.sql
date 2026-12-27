-- Meters typed for a custom cut, kept so the fabric report can count them.
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "fabricMeters" DOUBLE PRECISION;
