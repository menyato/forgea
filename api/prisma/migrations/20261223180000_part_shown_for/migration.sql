-- A part only some choices show (a hat's colour: only with the hair style that has one): the option
-- group's name and the values that show it; null and empty = every choice shows it.
ALTER TABLE "product_colours" ADD COLUMN "shownOption" TEXT;
ALTER TABLE "product_colours" ADD COLUMN "shownValues" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

ALTER TABLE "product_colours" ADD CONSTRAINT "product_colours_shown_for"
  CHECK (("shownOption" IS NULL AND cardinality("shownValues") = 0)
      OR ("shownOption" IS NOT NULL AND "part" IS NOT NULL AND cardinality("shownValues") > 0));
