-- CreateEnum
CREATE TYPE "SizeFinish" AS ENUM ('AS_CHOSEN', 'ONE_COLOUR');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "family" TEXT,
ADD COLUMN     "familyGroup" TEXT,
ADD COLUMN     "familyLabel" TEXT,
ADD COLUMN     "maxColours" INTEGER;

-- AlterTable
ALTER TABLE "product_sizes" ADD COLUMN     "finish" "SizeFinish",
ADD COLUMN     "finishColour" TEXT;

-- Two parts may start in one colour; the file's colours tell them apart. (Wider than the old
-- key, so every row there is already fits it.)
DROP INDEX "product_colours_productId_colour_key";

-- CreateIndex
CREATE UNIQUE INDEX "product_colours_productId_colour_hex_key" ON "product_colours"("productId", "colour", "hex");

-- CreateIndex
CREATE INDEX "products_family_idx" ON "products"("family");

-- A family's style has its name in it; a group only sorts styles; each 1-40 characters.
ALTER TABLE "products" ADD CONSTRAINT "products_family_check" CHECK (
  ("family" IS NULL) = ("familyLabel" IS NULL)
  AND ("familyGroup" IS NULL OR "family" IS NOT NULL)
  AND char_length(coalesce("family", '-')) BETWEEN 1 AND 40
  AND char_length(coalesce("familyGroup", '-')) BETWEEN 1 AND 40
  AND char_length(coalesce("familyLabel", '-')) BETWEEN 1 AND 40
);

ALTER TABLE "products" ADD CONSTRAINT "products_max_colours_check"
  CHECK ("maxColours" IS NULL OR "maxColours" BETWEEN 2 AND 16);

-- One colour names it; nothing else does.
ALTER TABLE "product_sizes" ADD CONSTRAINT "product_sizes_finish_colour_check" CHECK (
  ("finishColour" IS NOT NULL) = ("finish" IS NOT NULL AND "finish" = 'ONE_COLOUR')
  AND char_length(coalesce("finishColour", '-')) BETWEEN 1 AND 40
);
