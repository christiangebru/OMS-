-- Additive (renames only). Shorter type names: "Emb" marks the embroidered ones,
-- a short word the others. Every garment of these types, and its parts, takes
-- the new name (found by its code, e.g. WOMENS_DRESS and WOMENS_DRESS-UB), so
-- older names like "Dress (embroidered)" are tidied too. Parts find their
-- route by the type name, so type and garments are renamed together.

UPDATE "clothing_type_configs" SET "label" = 'Dress · Emb', "updatedAt" = NOW() WHERE "key" = 'womens_dress';
UPDATE "order_items" SET "clothingType" = 'Dress · Emb'
WHERE lower("clothingCode") = 'womens_dress'
   OR ("itemKind" = 'part' AND lower("clothingCode") LIKE 'womens_dress-%');

UPDATE "clothing_type_configs" SET "label" = 'Dress · Plain', "updatedAt" = NOW() WHERE "key" = 'dress';
UPDATE "order_items" SET "clothingType" = 'Dress · Plain'
WHERE lower("clothingCode") = 'dress'
   OR ("itemKind" = 'part' AND lower("clothingCode") LIKE 'dress-%');

UPDATE "clothing_type_configs" SET "label" = 'Netela · Emb', "updatedAt" = NOW() WHERE "key" = 'netela';
UPDATE "order_items" SET "clothingType" = 'Netela · Emb'
WHERE lower("clothingCode") = 'netela'
   OR ("itemKind" = 'part' AND lower("clothingCode") LIKE 'netela-%');

UPDATE "clothing_type_configs" SET "label" = 'Netela · Tilet', "updatedAt" = NOW() WHERE "key" = 'netela_tilet';
UPDATE "order_items" SET "clothingType" = 'Netela · Tilet'
WHERE lower("clothingCode") = 'netela_tilet'
   OR ("itemKind" = 'part' AND lower("clothingCode") LIKE 'netela_tilet-%');

UPDATE "clothing_type_configs" SET "label" = 'Netela · Tilet Emb', "updatedAt" = NOW() WHERE "key" = 'netela_tilet_embroidered';
UPDATE "order_items" SET "clothingType" = 'Netela · Tilet Emb'
WHERE lower("clothingCode") = 'netela_tilet_embroidered'
   OR ("itemKind" = 'part' AND lower("clothingCode") LIKE 'netela_tilet_embroidered-%');
