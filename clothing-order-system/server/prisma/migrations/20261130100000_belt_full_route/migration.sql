-- Additive. The belt goes through the same steps as the dress.
UPDATE "clothing_type_configs"
SET "stageSequence" = ARRAY['SEWING_CUTTING','DESIGN','EMBROIDERY','FINAL_SEWING','FINISHING','SHOWROOM']::TEXT[],
    "includesEmbroidery" = true,
    "updatedAt" = NOW()
WHERE "key" = 'belt';

-- Belts that already reached finishing on the old short route keep going from
-- there (they skip the steps they never had) instead of going back.
UPDATE "order_items" oi
SET "skipStages" = ARRAY(SELECT DISTINCT unnest(oi."skipStages" || ARRAY['EMBROIDERY','FINAL_SEWING']::TEXT[]))
WHERE (lower(oi."clothingCode") = 'belt' OR lower(oi."clothingType") = 'belt')
  AND EXISTS (
    SELECT 1 FROM "stage_checkpoints" c
    WHERE c."orderItemId" = oi."id" AND c."stage" IN ('FINISHING','SHOWROOM','READY','PACKAGING','DELIVERED')
  );
