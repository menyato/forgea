-- The prints one piece is made in.
ALTER TABLE "products" ADD COLUMN "printParts" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "products" ADD CONSTRAINT "products_print_parts_check"
  CHECK (jsonb_typeof("printParts") = 'array');
