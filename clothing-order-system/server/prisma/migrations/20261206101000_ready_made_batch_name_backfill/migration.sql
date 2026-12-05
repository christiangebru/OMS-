-- Name ready-made batches made before batch names existed, from their pieces
-- ("3 × Shirt, 1 × Trouser"). Only fills empty names; nothing else changes.
UPDATE "orders" o
SET "batchName" = LEFT(t.title, 80)
FROM (
  SELECT x."order" AS oid,
         string_agg(x.n || ' × ' || x."clothingType", ', ' ORDER BY x."clothingType") AS title
  FROM (
    SELECT "order", "clothingType", COUNT(*) AS n
    FROM "order_items"
    WHERE "itemKind" <> 'part'
    GROUP BY "order", "clothingType"
  ) x
  GROUP BY x."order"
) t
WHERE o."id" = t.oid AND o."forStock" = true AND o."batchName" = '';
