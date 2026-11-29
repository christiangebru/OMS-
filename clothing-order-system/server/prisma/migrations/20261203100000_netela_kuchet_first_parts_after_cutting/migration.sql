-- Additive: route changes only, no rows deleted.

-- 1. Embroidered netela (and tilet with embroidery): the kuchet (fringe
--    twisting, off-site) comes FIRST, then design, embroidery and finishing.
UPDATE "clothing_type_configs"
SET "stageSequence" = ARRAY['FRINGE_TWISTING','DESIGN','EMBROIDERY','FINISHING','SHOWROOM']::TEXT[],
    "updatedAt" = NOW()
WHERE "key" IN ('netela', 'netela_tilet_embroidered');

-- 2. Tilet netela without embroidery: out for kuchet, then finishing in-house.
UPDATE "clothing_type_configs"
SET "stageSequence" = ARRAY['FRINGE_TWISTING','FINISHING','SHOWROOM']::TEXT[],
    "updatedAt" = NOW()
WHERE "key" = 'netela_tilet';

-- 3. A garment made in parts is cut as ONE piece under its own label; the part
--    labels go on the cut pieces afterwards. So every part skips sewing &
--    cutting (keeping any other skip, e.g. the dress lower body's embroidery).
UPDATE "clothing_type_configs" c
SET "partSkipStages" = (
      SELECT jsonb_object_agg(
        code,
        (SELECT jsonb_agg(DISTINCT st)
           FROM (SELECT 'SEWING_CUTTING' AS st
                 UNION
                 SELECT jsonb_array_elements_text(COALESCE(c."partSkipStages" -> code, '[]'::jsonb))) x)
      )
      FROM unnest(c."partCodes") AS code
    ),
    "updatedAt" = NOW()
WHERE cardinality(c."partCodes") > 0
  AND 'SEWING_CUTTING' = ANY (c."stageSequence");

-- Parts of garments not started yet follow the new route. A garment whose
-- parts already went through a step keeps the route it started on.
UPDATE "order_items" p
SET "skipStages" = ARRAY(SELECT DISTINCT unnest(p."skipStages" || ARRAY['SEWING_CUTTING']::TEXT[]))
FROM "order_items" g, "clothing_type_configs" c
WHERE p."itemKind" = 'part'
  AND p."parentItemId" = g."id"
  AND (lower(g."clothingCode") = c."key" OR g."clothingType" = c."label")
  AND cardinality(c."partCodes") > 0
  AND 'SEWING_CUTTING' = ANY (c."stageSequence")
  AND NOT ('SEWING_CUTTING' = ANY (p."skipStages"))
  AND NOT EXISTS (
    SELECT 1 FROM "order_items" sib
    JOIN "stage_checkpoints" sc ON sc."orderItemId" = sib."id"
    WHERE sib."parentItemId" = g."id" AND sc."stage" <> 'RECEIVED'
  );
