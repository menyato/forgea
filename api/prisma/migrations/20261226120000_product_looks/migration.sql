-- Ready-made looks of a figure ("Sad", "Graduate"): several options picked at once. Null = none.
ALTER TABLE "products" ADD COLUMN "looks" JSONB;

ALTER TABLE "products" ADD CONSTRAINT "products_looks"
  CHECK ("looks" IS NULL OR jsonb_typeof("looks") = 'array');
