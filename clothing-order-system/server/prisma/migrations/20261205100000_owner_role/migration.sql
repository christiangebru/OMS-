-- Owner becomes its own login role. Every existing admin login was the owner
-- (admin had every right), so it keeps every right as "owner". New admin logins
-- made after this no longer see business totals. Data only: no table changes.
UPDATE "users" SET "role" = 'owner' WHERE "role" = 'admin';
