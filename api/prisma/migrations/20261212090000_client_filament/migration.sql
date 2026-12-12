-- A client may send their own filament for a colour of a 3D file (a quotation line, a request's
-- price): what to ask them for is the print's grams plus the owner's margin for a restart.
ALTER TABLE "store_settings"
  ADD COLUMN "clientFilamentExtraPercent" INTEGER NOT NULL DEFAULT 25,
  ADD COLUMN "clientFilamentExtraGrams" INTEGER NOT NULL DEFAULT 10;

ALTER TABLE "store_settings"
  ADD CONSTRAINT "store_settings_client_filament_extra_check"
  CHECK ("clientFilamentExtraPercent" BETWEEN 0 AND 200
     AND "clientFilamentExtraGrams" BETWEEN 0 AND 500);
