-- The colours a customer chose for their light panel, by the role each prints as.
ALTER TABLE "light_panels" ADD COLUMN "colours" JSONB;
ALTER TABLE "light_panels" ADD CONSTRAINT "light_panels_colours_object"
  CHECK ("colours" IS NULL OR jsonb_typeof("colours") = 'object');
