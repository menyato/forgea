-- AlterTable
ALTER TABLE "custom_requests" ADD COLUMN     "quotationId" UUID;

-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "customRequestId" UUID;

-- CreateIndex
CREATE INDEX "custom_requests_quotationId_idx" ON "custom_requests"("quotationId");

-- CreateIndex
CREATE INDEX "quotations_leadId_idx" ON "quotations"("leadId");

-- CreateIndex
CREATE INDEX "quotations_customRequestId_idx" ON "quotations"("customRequestId");

-- AddForeignKey
ALTER TABLE "custom_requests" ADD CONSTRAINT "custom_requests_quotationId_fkey" FOREIGN KEY ("quotationId") REFERENCES "quotations"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotations" ADD CONSTRAINT "quotations_customRequestId_fkey" FOREIGN KEY ("customRequestId") REFERENCES "custom_requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written: quotations written from a request's lead, for the same customer, are the request's.
UPDATE "quotations" q SET "customRequestId" = l."customRequestId"
FROM "leads" l
JOIN "custom_requests" r ON r."id" = l."customRequestId"
JOIN "users" u ON u."id" = r."userId"
WHERE q."leadId" = l."id" AND lower(u."email") = q."customerEmail";
