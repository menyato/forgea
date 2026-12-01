-- The studio may deliver an order itself.
ALTER TABLE "orders" ADD COLUMN "selfDelivery" BOOLEAN NOT NULL DEFAULT false;

-- The owner's rule: restock under 100 g.
ALTER TABLE "materials" ALTER COLUMN "lowStockThresholdGrams" SET DEFAULT 100;
UPDATE "materials" SET "lowStockThresholdGrams" = 100;
UPDATE "stock_items" SET "lowStockGrams" = 100;
