-- CreateEnum
CREATE TYPE "ExpenseEvery" AS ENUM ('WEEK', 'MONTH', 'QUARTER', 'YEAR', 'ONCE');

-- CreateEnum
CREATE TYPE "ExpenseSource" AS ENUM ('CASH', 'BANK');

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "every" "ExpenseEvery" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "accountId" UUID NOT NULL,
    "paidFrom" "ExpenseSource" NOT NULL DEFAULT 'BANK',
    "anchorOn" DATE NOT NULL,
    "dueOn" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expense_payments" (
    "id" UUID NOT NULL,
    "expenseId" UUID NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "paidOn" DATE NOT NULL,
    "dueOn" DATE,
    "entryId" UUID NOT NULL,
    "createdById" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expenses_name_key" ON "expenses"("name");

-- CreateIndex
CREATE INDEX "expenses_accountId_idx" ON "expenses"("accountId");

-- CreateIndex
CREATE UNIQUE INDEX "expense_payments_entryId_key" ON "expense_payments"("entryId");

-- CreateIndex
CREATE INDEX "expense_payments_expenseId_paidOn_idx" ON "expense_payments"("expenseId", "paidOn");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "journal_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Amounts are above 0.
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_amount_positive" CHECK ("amount" > 0);

-- Where subscriptions are booked to start.
INSERT INTO "accounts" ("id", "code", "name", "type")
  SELECT gen_random_uuid(), '6100', 'Software and subscriptions', 'EXPENSE'
  WHERE NOT EXISTS (SELECT 1 FROM "accounts" WHERE "code" = '6100');
