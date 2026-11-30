-- CreateEnum
CREATE TYPE "OrderCollect" AS ENUM ('AUTO', 'PAID', 'NOTHING', 'AMOUNT');

-- AlterTable
ALTER TABLE "accounting_settings" ADD COLUMN     "courierAccountId" UUID;

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "collect" "OrderCollect" NOT NULL DEFAULT 'AUTO',
ADD COLUMN     "collectAmount" DECIMAL(12,2),
ADD COLUMN     "courierKeepsFee" BOOLEAN;

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "courierKeepsFee" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "ordersFollowPrints" BOOLEAN NOT NULL DEFAULT true;

-- AddForeignKey
ALTER TABLE "accounting_settings" ADD CONSTRAINT "accounting_settings_courierAccountId_fkey" FOREIGN KEY ("courierAccountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- An amount only, and always, when the studio chose one.
ALTER TABLE "orders" ADD CONSTRAINT "orders_collect_amount_check"
  CHECK (("collect" = 'AMOUNT') = ("collectAmount" IS NOT NULL)
    AND ("collectAmount" IS NULL OR "collectAmount" > 0));

-- The chart of accounts' own delivery costs account, when it is there.
UPDATE "accounting_settings" SET "courierAccountId" =
  (SELECT "id" FROM "accounts" WHERE "code" = '5300' AND "type" = 'EXPENSE');
