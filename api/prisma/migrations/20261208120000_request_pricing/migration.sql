-- AlterTable
ALTER TABLE "custom_requests" ADD COLUMN     "pricing" JSONB;

-- A kept price is an object (KeptRequestPrice), never another JSON value.
ALTER TABLE "custom_requests" ADD CONSTRAINT "custom_requests_pricing_object"
  CHECK ("pricing" IS NULL OR jsonb_typeof("pricing") = 'object');
