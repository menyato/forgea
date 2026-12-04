-- AlterTable
ALTER TABLE "product_sizes" ADD COLUMN     "materialId" UUID,
ADD COLUMN     "printFile" JSONB;

-- AlterTable
ALTER TABLE "quotation_lines" ADD COLUMN     "productSizeId" UUID;

-- CreateTable
CREATE TABLE "product_size_colours" (
    "id" UUID NOT NULL,
    "sizeId" UUID NOT NULL,
    "colour" TEXT NOT NULL,
    "hex" TEXT NOT NULL,
    "grams" DECIMAL(10,2) NOT NULL,
    "stockItemId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_size_colours_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_size_colours_stockItemId_idx" ON "product_size_colours"("stockItemId");

-- CreateIndex
CREATE UNIQUE INDEX "product_size_colours_sizeId_colour_key" ON "product_size_colours"("sizeId", "colour");

-- CreateIndex
CREATE INDEX "quotation_lines_productSizeId_idx" ON "quotation_lines"("productSizeId");

-- AddForeignKey
ALTER TABLE "product_sizes" ADD CONSTRAINT "product_sizes_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_size_colours" ADD CONSTRAINT "product_size_colours_sizeId_fkey" FOREIGN KEY ("sizeId") REFERENCES "product_sizes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_size_colours" ADD CONSTRAINT "product_size_colours_stockItemId_fkey" FOREIGN KEY ("stockItemId") REFERENCES "stock_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotation_lines" ADD CONSTRAINT "quotation_lines_productSizeId_fkey" FOREIGN KEY ("productSizeId") REFERENCES "product_sizes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written checks (as the product colours and print files have them).
ALTER TABLE "product_sizes" ADD CONSTRAINT "product_sizes_print_file_object"
  CHECK ("printFile" IS NULL OR (jsonb_typeof("printFile") = 'object' AND "printFile" ? 'fileKey'));
ALTER TABLE "product_size_colours" ADD CONSTRAINT "product_size_colours_grams_positive"
  CHECK ("grams" > 0);
ALTER TABLE "product_size_colours" ADD CONSTRAINT "product_size_colours_hex_format"
  CHECK ("hex" ~ '^#[0-9a-f]{6}$');
ALTER TABLE "product_size_colours" ADD CONSTRAINT "product_size_colours_colour_named"
  CHECK (length(btrim("colour")) BETWEEN 1 AND 40);
