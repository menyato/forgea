-- The only colours a part comes in (a skin: skin tones); empty = every one of the part colours.
ALTER TABLE "product_colours" ADD COLUMN "choices" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "product_colours" ADD CONSTRAINT "product_colours_choices_of_a_part"
  CHECK ("part" IS NOT NULL OR cardinality("choices") = 0);

-- Made like someone the customer knows, from their photo (a custom request the studio sculpts).
ALTER TABLE "products" ADD COLUMN "likeness" BOOLEAN NOT NULL DEFAULT false;
