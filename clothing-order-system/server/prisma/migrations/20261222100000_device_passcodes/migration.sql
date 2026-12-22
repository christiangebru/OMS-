-- Quick sign-in with a 4-digit code on a remembered device. Additive.
CREATE TABLE "device_passcodes" (
  "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
  "userId" TEXT NOT NULL,
  "secretHash" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "fails" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastUsedAt" TIMESTAMP(3),
  CONSTRAINT "device_passcodes_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "device_passcodes_userId_idx" ON "device_passcodes"("userId");
ALTER TABLE "device_passcodes" ADD CONSTRAINT "device_passcodes_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
