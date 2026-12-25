-- What a figure takes in every choice of shape and colour: at which heights each piece prints, so the
-- price and the stock follow the filament changes of what was ordered. Null = its grams and hours.
ALTER TABLE "products" ADD COLUMN "printProfile" JSONB;

ALTER TABLE "products" ADD CONSTRAINT "products_print_profile"
  CHECK ("printProfile" IS NULL OR jsonb_typeof("printProfile") = 'object');
