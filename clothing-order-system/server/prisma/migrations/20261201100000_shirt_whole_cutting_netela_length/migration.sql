-- Additive.

-- 1. The shirt is cut and first-sewn off-site as ONE shirt; its parts (wrist,
--    body) are only split for design and embroidery in the shop. Its parts
--    therefore skip sewing & cutting, which the whole shirt does.
UPDATE "clothing_type_configs"
SET "partSkipStages" = '{"WR": ["SEWING_CUTTING"], "BD": ["SEWING_CUTTING"]}'::jsonb,
    "updatedAt" = NOW()
WHERE "key" = 'shirt';

-- Shirt parts not started yet follow the new route. Parts that already went
-- through a step keep the route they started on.
UPDATE "order_items" p
SET "skipStages" = ARRAY(SELECT DISTINCT unnest(p."skipStages" || ARRAY['SEWING_CUTTING']::TEXT[]))
FROM "order_items" g
WHERE p."itemKind" = 'part'
  AND p."parentItemId" = g."id"
  AND (lower(g."clothingCode") = 'shirt' OR lower(g."clothingType") = 'shirt')
  AND NOT ('SEWING_CUTTING' = ANY (p."skipStages"))
  AND NOT EXISTS (
    SELECT 1 FROM "stage_checkpoints" c
    WHERE c."orderItemId" = p."id" AND c."stage" <> 'RECEIVED'
  );

-- 2. Netela length: "full" or "short" ("" for everything else).
ALTER TABLE "order_items" ADD COLUMN IF NOT EXISTS "length" TEXT NOT NULL DEFAULT '';
