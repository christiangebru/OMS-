-- Sign in by username. Additive: existing logins get the part before "@" of their email,
-- with a number added when that is already taken.
ALTER TABLE "users" ADD COLUMN "username" TEXT;

DO $$
DECLARE
  u RECORD;
  base TEXT;
  candidate TEXT;
  n INTEGER;
BEGIN
  FOR u IN SELECT "id", "email" FROM "users" ORDER BY "createdAt", "id" LOOP
    base := COALESCE(NULLIF(regexp_replace(lower(split_part(u."email", '@', 1)), '[^a-z0-9._-]', '', 'g'), ''), 'user');
    candidate := base;
    n := 1;
    WHILE EXISTS (SELECT 1 FROM "users" WHERE "username" = candidate) LOOP
      n := n + 1;
      candidate := base || n;
    END LOOP;
    UPDATE "users" SET "username" = candidate WHERE "id" = u."id";
  END LOOP;
END $$;

CREATE UNIQUE INDEX "users_username_key" ON "users"("username");
