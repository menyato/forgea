-- AlterTable
ALTER TABLE "cart_items" ADD COLUMN     "lightPanelId" UUID;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "light" JSONB,
ADD COLUMN     "lightPanelId" UUID;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "light" JSONB;

-- CreateTable
CREATE TABLE "light_panels" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "mode" VARCHAR(10) NOT NULL,
    "map" BYTEA,
    "logo" JSONB,
    "shape" JSONB NOT NULL,
    "measure" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "light_panels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_light_filaments" (
    "productId" UUID NOT NULL,
    "role" VARCHAR(10) NOT NULL,
    "stockItemId" UUID NOT NULL,

    CONSTRAINT "product_light_filaments_pkey" PRIMARY KEY ("productId","role")
);

-- CreateIndex
CREATE INDEX "light_panels_createdAt_idx" ON "light_panels"("createdAt");

-- CreateIndex
CREATE INDEX "product_light_filaments_stockItemId_idx" ON "product_light_filaments"("stockItemId");

-- CreateIndex
CREATE INDEX "cart_items_lightPanelId_idx" ON "cart_items"("lightPanelId");

-- CreateIndex
CREATE INDEX "order_items_lightPanelId_idx" ON "order_items"("lightPanelId");

-- AddForeignKey
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_lightPanelId_fkey" FOREIGN KEY ("lightPanelId") REFERENCES "light_panels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "light_panels" ADD CONSTRAINT "light_panels_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_light_filaments" ADD CONSTRAINT "product_light_filaments_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_light_filaments" ADD CONSTRAINT "product_light_filaments_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_lightPanelId_fkey" FOREIGN KEY ("lightPanelId") REFERENCES "light_panels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written checks.
ALTER TABLE "light_panels"
  ADD CONSTRAINT "light_panels_mode" CHECK ("mode" IN ('WHITE', 'BLENDED', 'FLAT')),
  -- A picture's panel keeps its layer map, a logo's its logo: never both, never neither.
  ADD CONSTRAINT "light_panels_made_of" CHECK (
    ("mode" = 'FLAT' AND "logo" IS NOT NULL AND "map" IS NULL)
    OR ("mode" <> 'FLAT' AND "map" IS NOT NULL AND "logo" IS NULL)
  ),
  -- A gzipped map of the largest panel is far smaller than this.
  ADD CONSTRAINT "light_panels_map_size" CHECK ("map" IS NULL OR octet_length("map") <= 1048576),
  ADD CONSTRAINT "light_panels_measure" CHECK (jsonb_typeof("measure") = 'object');

ALTER TABLE "product_light_filaments"
  ADD CONSTRAINT "product_light_filaments_role" CHECK ("role" IN ('WHITE', 'MAGENTA', 'GOLD', 'BLACK'));

ALTER TABLE "products"
  ADD CONSTRAINT "products_light" CHECK ("light" IS NULL OR jsonb_typeof("light") = 'object');

-- An order line's panel and what it was ordered as go together.
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_light" CHECK (("light" IS NULL) = ("lightPanelId" IS NULL));
