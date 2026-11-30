-- CreateTable
CREATE TABLE "document_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "settings" JSONB NOT NULL,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "updatedByUserId" UUID,

    CONSTRAINT "document_settings_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "document_settings" ADD CONSTRAINT "document_settings_updatedByUserId_fkey" FOREIGN KEY ("updatedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: one row, an object.
ALTER TABLE "document_settings" ADD CONSTRAINT "document_settings_singleton_check" CHECK ("id" = 1);
ALTER TABLE "document_settings" ADD CONSTRAINT "document_settings_settings_check" CHECK (jsonb_typeof("settings") = 'object');
