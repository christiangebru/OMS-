ALTER TABLE "orders" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "orders_clientRequestId_key" ON "orders"("clientRequestId");
ALTER TABLE "payments" ADD COLUMN "clientRequestId" TEXT;
CREATE UNIQUE INDEX "payments_clientRequestId_key" ON "payments"("clientRequestId");
