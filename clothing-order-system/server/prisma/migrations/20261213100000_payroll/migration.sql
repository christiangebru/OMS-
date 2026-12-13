-- Payroll: workers' pay comes from the production scans. Additive only.

-- What each garment's work costs (entered when the order is taken).
ALTER TABLE "order_items" ADD COLUMN "embroideryType" TEXT NOT NULL DEFAULT '';
ALTER TABLE "order_items" ADD COLUMN "embroideryWidthCm" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "embroideryLengthCm" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "embroideryDensity" TEXT NOT NULL DEFAULT '';

-- How each worker is paid.
ALTER TABLE "staff" ADD COLUMN "payType" TEXT NOT NULL DEFAULT 'piece';
ALTER TABLE "staff" ADD COLUMN "payLevel" TEXT NOT NULL DEFAULT '';
ALTER TABLE "staff" ADD COLUMN "monthlySalary" DECIMAL(12,2);

-- Outside makers (trouser maker, kuchet, off-site sewing…), paid from their own log.
CREATE TABLE "off_site_makers" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "tenantId" TEXT NOT NULL DEFAULT 'default',
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "off_site_makers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "off_site_makers_tenantId_idx" ON "off_site_makers"("tenantId");

ALTER TABLE "stage_checkpoints" ADD COLUMN "offSiteMakerId" TEXT;
CREATE INDEX "stage_checkpoints_offSiteMakerId_idx" ON "stage_checkpoints"("offSiteMakerId");
ALTER TABLE "stage_checkpoints" ADD CONSTRAINT "stage_checkpoints_offSiteMakerId_fkey" FOREIGN KEY ("offSiteMakerId") REFERENCES "off_site_makers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Price lists: a set of rates in force from a start date.
CREATE TABLE "price_lists" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "tenantId" TEXT NOT NULL DEFAULT 'default',
    "startsOn" DATE NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "price_lists_tenantId_startsOn_key" ON "price_lists"("tenantId", "startsOn");

CREATE TABLE "pay_rates" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "priceListId" TEXT NOT NULL,
    -- embroidery | design | sewing | offsite
    "kind" TEXT NOT NULL,
    -- clothing type key ('' for embroidery: priced by type and width only)
    "clothingType" TEXT NOT NULL DEFAULT '',
    -- adult | kids ('' = any)
    "sizeGroup" TEXT NOT NULL DEFAULT '',
    "embroideryType" TEXT NOT NULL DEFAULT '',
    "widthBand" TEXT NOT NULL DEFAULT '',
    "payLevel" TEXT NOT NULL DEFAULT '',
    -- off-site work: the route steps one trip covers, joined with '+'
    "work" TEXT NOT NULL DEFAULT '',
    "minPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "maxPrice" DECIMAL(12,2) NOT NULL DEFAULT 0,
    CONSTRAINT "pay_rates_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "pay_rates_cell_key" ON "pay_rates"("priceListId", "kind", "clothingType", "sizeGroup", "embroideryType", "widthBand", "payLevel", "work");
ALTER TABLE "pay_rates" ADD CONSTRAINT "pay_rates_priceListId_fkey" FOREIGN KEY ("priceListId") REFERENCES "price_lists"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The pay log. A balance is always the sum of these lines; lines are never changed or deleted.
CREATE TABLE "pay_lines" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "tenantId" TEXT NOT NULL DEFAULT 'default',
    "staffId" TEXT,
    "offSiteMakerId" TEXT,
    -- earning | design_fee_in | design_fee_out | redone | salary | payment | advance | correction
    "type" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    -- what the line pays for: design | embroidery | sewing | offsite
    "work" TEXT NOT NULL DEFAULT '',
    "checkpointId" TEXT,
    "orderDbId" TEXT,
    "orderItemId" TEXT,
    "orderCode" TEXT NOT NULL DEFAULT '',
    "itemCode" TEXT NOT NULL DEFAULT '',
    "stage" TEXT NOT NULL DEFAULT '',
    "priceListId" TEXT,
    "specs" JSONB,
    "method" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    -- one line per event: a repeated scan can never pay twice
    "uniqueKey" TEXT NOT NULL,
    "recordedByUserId" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "pay_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pay_lines_one_payee" CHECK (("staffId" IS NULL) <> ("offSiteMakerId" IS NULL))
);
CREATE UNIQUE INDEX "pay_lines_uniqueKey_key" ON "pay_lines"("uniqueKey");
CREATE INDEX "pay_lines_staffId_at_idx" ON "pay_lines"("staffId", "at");
CREATE INDEX "pay_lines_offSiteMakerId_at_idx" ON "pay_lines"("offSiteMakerId", "at");
CREATE INDEX "pay_lines_orderDbId_idx" ON "pay_lines"("orderDbId");
CREATE INDEX "pay_lines_orderItemId_idx" ON "pay_lines"("orderItemId");
ALTER TABLE "pay_lines" ADD CONSTRAINT "pay_lines_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "staff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "pay_lines" ADD CONSTRAINT "pay_lines_offSiteMakerId_fkey" FOREIGN KEY ("offSiteMakerId") REFERENCES "off_site_makers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Paydays: "this week" is everything since the last one.
CREATE TABLE "pay_runs" (
    "id" TEXT NOT NULL DEFAULT substr(md5((random())::text || (clock_timestamp())::text), 1, 24),
    "tenantId" TEXT NOT NULL DEFAULT 'default',
    -- staff | offsite
    "scope" TEXT NOT NULL DEFAULT 'staff',
    "ranAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "byUserId" TEXT,
    CONSTRAINT "pay_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "pay_runs_tenantId_scope_ranAt_idx" ON "pay_runs"("tenantId", "scope", "ranAt");

-- Nothing in the pay log is ever changed or deleted: mistakes get a correction line.
CREATE FUNCTION "pay_lines_append_only"() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'pay_lines are append-only: record a correction instead';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER "pay_lines_no_update_delete" BEFORE UPDATE OR DELETE ON "pay_lines"
  FOR EACH ROW EXECUTE FUNCTION "pay_lines_append_only"();
