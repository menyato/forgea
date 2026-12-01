-- CreateEnum
CREATE TYPE "PartMovementKind" AS ENUM ('RECEIVED', 'ORDER', 'RETURNED', 'USED', 'COUNTED');

-- CreateEnum
CREATE TYPE "ShareReason" AS ENUM ('SALE', 'WORK', 'DESIGN', 'DELIVERY', 'OTHER');

-- CreateEnum
CREATE TYPE "ShareBase" AS ENUM ('GOODS', 'DELIVERY', 'ALL', 'PROFIT');

-- AlterEnum
ALTER TYPE "InvoiceKind" ADD VALUE 'EXTRA';

-- AlterTable
ALTER TABLE "accounting_settings" ADD COLUMN     "sharesAccountId" UUID;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "includes" JSONB;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "printed" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "parts" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'piece',
    "unitCost" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "onHand" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lowStock" DECIMAL(12,2),
    "note" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "parts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "part_movements" (
    "id" UUID NOT NULL,
    "partId" UUID NOT NULL,
    "kind" "PartMovementKind" NOT NULL,
    "quantity" DECIMAL(12,2) NOT NULL,
    "unitCost" DECIMAL(10,4) NOT NULL,
    "orderItemId" UUID,
    "orderCostId" UUID,
    "journalEntryId" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "part_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_components" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "partId" UUID,
    "componentId" UUID,
    "quantity" DECIMAL(10,2) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_components_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "people" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT '',
    "phone" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "percent" DECIMAL(5,2),
    "base" "ShareBase",
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "people_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_shares" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "personId" UUID NOT NULL,
    "reason" "ShareReason" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "percent" DECIMAL(5,2),
    "base" "ShareBase",
    "note" TEXT NOT NULL DEFAULT '',
    "paidEntryId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_shares_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_costs" (
    "id" UUID NOT NULL,
    "orderId" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "onInvoice" BOOLEAN NOT NULL DEFAULT false,
    "entryId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_costs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "parts_name_key" ON "parts"("name");

-- CreateIndex
CREATE UNIQUE INDEX "part_movements_orderCostId_key" ON "part_movements"("orderCostId");

-- CreateIndex
CREATE INDEX "part_movements_partId_createdAt_idx" ON "part_movements"("partId", "createdAt");

-- CreateIndex
CREATE INDEX "part_movements_orderItemId_idx" ON "part_movements"("orderItemId");

-- CreateIndex
CREATE INDEX "product_components_productId_idx" ON "product_components"("productId");

-- CreateIndex
CREATE INDEX "product_components_partId_idx" ON "product_components"("partId");

-- CreateIndex
CREATE INDEX "product_components_componentId_idx" ON "product_components"("componentId");

-- CreateIndex
CREATE UNIQUE INDEX "people_name_key" ON "people"("name");

-- CreateIndex
CREATE UNIQUE INDEX "order_shares_paidEntryId_key" ON "order_shares"("paidEntryId");

-- CreateIndex
CREATE INDEX "order_shares_orderId_idx" ON "order_shares"("orderId");

-- CreateIndex
CREATE INDEX "order_shares_personId_idx" ON "order_shares"("personId");

-- CreateIndex
CREATE UNIQUE INDEX "order_costs_entryId_key" ON "order_costs"("entryId");

-- CreateIndex
CREATE INDEX "order_costs_orderId_idx" ON "order_costs"("orderId");

-- AddForeignKey
ALTER TABLE "accounting_settings" ADD CONSTRAINT "accounting_settings_sharesAccountId_fkey" FOREIGN KEY ("sharesAccountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_partId_fkey" FOREIGN KEY ("partId") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_orderCostId_fkey" FOREIGN KEY ("orderCostId") REFERENCES "order_costs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_journalEntryId_fkey" FOREIGN KEY ("journalEntryId") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_partId_fkey" FOREIGN KEY ("partId") REFERENCES "parts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_componentId_fkey" FOREIGN KEY ("componentId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_shares" ADD CONSTRAINT "order_shares_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_shares" ADD CONSTRAINT "order_shares_personId_fkey" FOREIGN KEY ("personId") REFERENCES "people"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_shares" ADD CONSTRAINT "order_shares_paidEntryId_fkey" FOREIGN KEY ("paidEntryId") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_shares" ADD CONSTRAINT "order_shares_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_costs" ADD CONSTRAINT "order_costs_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_costs" ADD CONSTRAINT "order_costs_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_costs" ADD CONSTRAINT "order_costs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------------------------------------------------------------- hand-written
ALTER TABLE "people" ADD CONSTRAINT "people_percent_check"
  CHECK (("percent" IS NULL) = ("base" IS NULL) AND ("percent" IS NULL OR ("percent" >= 0 AND "percent" <= 100)));
ALTER TABLE "order_shares" ADD CONSTRAINT "order_shares_check"
  CHECK ("amount" > 0 AND ("percent" IS NULL) = ("base" IS NULL)
    AND ("percent" IS NULL OR ("percent" > 0 AND "percent" <= 100)));
ALTER TABLE "order_costs" ADD CONSTRAINT "order_costs_check" CHECK ("amount" > 0);
ALTER TABLE "parts" ADD CONSTRAINT "parts_check"
  CHECK ("unitCost" >= 0 AND ("lowStock" IS NULL OR "lowStock" >= 0));
ALTER TABLE "product_components" ADD CONSTRAINT "product_components_check"
  CHECK ("quantity" > 0 AND ("partId" IS NULL) <> ("componentId" IS NULL)
    AND ("componentId" IS NULL OR "componentId" <> "productId"));
ALTER TABLE "part_movements" ADD CONSTRAINT "part_movements_check" CHECK (
  "quantity" <> 0 AND "unitCost" >= 0
  AND CASE "kind"
    WHEN 'RECEIVED' THEN "quantity" > 0
    WHEN 'ORDER' THEN "quantity" < 0 AND "orderItemId" IS NOT NULL
    WHEN 'RETURNED' THEN "quantity" > 0
    ELSE true
  END);
-- An order line takes each part once, and gives it back once.
CREATE UNIQUE INDEX "part_movements_one_per_order_line"
  ON "part_movements" ("orderItemId", "partId", "kind") WHERE "kind" IN ('ORDER', 'RETURNED');
CREATE UNIQUE INDEX "product_components_one_part" ON "product_components" ("productId", "partId") WHERE "partId" IS NOT NULL;
CREATE UNIQUE INDEX "product_components_one_product" ON "product_components" ("productId", "componentId") WHERE "componentId" IS NOT NULL;

-- A product that isn't printed takes no grams and no time; a printed one some.
ALTER TABLE "products" DROP CONSTRAINT "products_inputs_check";
ALTER TABLE "products" ADD CONSTRAINT "products_inputs_check" CHECK (
  CASE WHEN "printed" THEN "grams" > 0 AND "printHours" >= 0
  ELSE "grams" = 0 AND "printHours" = 0 END);

-- A part's movements are append-only; its count follows them.
CREATE FUNCTION refuse_part_movement_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('forgea.removing', true) = 'test-order' THEN
    RETURN OLD;
  END IF;
  -- Only the order cost it was used for may let go of it (removed: what it took comes back).
  IF TG_OP = 'UPDATE' AND NEW."orderCostId" IS NULL
    AND to_jsonb(NEW) - 'orderCostId' = to_jsonb(OLD) - 'orderCostId' THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'part movements are append-only';
END;
$$;
CREATE TRIGGER part_movements_guard BEFORE UPDATE OR DELETE ON "part_movements"
  FOR EACH ROW EXECUTE FUNCTION refuse_part_movement_change();
CREATE FUNCTION count_part_movement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE "parts" SET "onHand" = "onHand" + NEW."quantity" WHERE "id" = NEW."partId";
  ELSE
    UPDATE "parts" SET "onHand" = "onHand" - OLD."quantity" WHERE "id" = OLD."partId";
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER part_movements_count AFTER INSERT OR DELETE ON "part_movements"
  FOR EACH ROW EXECUTE FUNCTION count_part_movement();

-- Paid shares of orders are an expense of their own.
INSERT INTO "accounts" ("id", "code", "name", "type")
  SELECT gen_random_uuid(), '5400', 'Shares paid to people', 'EXPENSE'
  WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '5400');
UPDATE "accounting_settings" SET "sharesAccountId" =
  (SELECT "id" FROM "accounts" WHERE "code" = '5400' AND "type" = 'EXPENSE');
