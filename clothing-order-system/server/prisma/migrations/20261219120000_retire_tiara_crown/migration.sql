-- Tiaras/crowns are not sold. Hidden rather than deleted so old records still resolve.
UPDATE "clothing_type_configs" SET "active" = false WHERE "key" = 'tiara_crown';
