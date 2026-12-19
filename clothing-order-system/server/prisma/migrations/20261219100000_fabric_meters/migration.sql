-- Fabric priced by the meter, and the cut size of each garment.
ALTER TABLE "pricing_settings" ADD COLUMN "fabric" JSONB;
ALTER TABLE "order_items" ADD COLUMN "fabricSize" TEXT;
