-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "UploadPurpose" ADD VALUE 'SHOWCASE_IMAGE';
ALTER TYPE "UploadPurpose" ADD VALUE 'SHOWCASE_MODEL';

-- CreateTable
CREATE TABLE "showcase_items" (
    "id" UUID NOT NULL,
    "slug" TEXT NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "story" TEXT NOT NULL,
    "clientName" VARCHAR(80),
    "clientNameShown" BOOLEAN NOT NULL DEFAULT false,
    "beforeImageKeys" TEXT[],
    "photoKeys" TEXT[],
    "modelFileKey" TEXT,
    "productId" UUID,
    "orderId" UUID,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "published" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "showcase_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "showcase_items_slug_key" ON "showcase_items"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "showcase_items_orderId_key" ON "showcase_items"("orderId");

-- CreateIndex
CREATE INDEX "showcase_items_published_sortOrder_idx" ON "showcase_items"("published", "sortOrder");

-- CreateIndex
CREATE INDEX "showcase_items_modelFileKey_idx" ON "showcase_items"("modelFileKey");

-- CreateIndex
CREATE INDEX "showcase_items_productId_idx" ON "showcase_items"("productId");

-- AddForeignKey
ALTER TABLE "showcase_items" ADD CONSTRAINT "showcase_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "showcase_items" ADD CONSTRAINT "showcase_items_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Hand-written rules.
-- A name is shown to visitors only when there is one.
ALTER TABLE "showcase_items" ADD CONSTRAINT "showcase_items_client_name_check"
  CHECK (NOT "clientNameShown" OR "clientName" IS NOT NULL);
-- A file of its own or a product's model, never both.
ALTER TABLE "showcase_items" ADD CONSTRAINT "showcase_items_one_model_check"
  CHECK ("modelFileKey" IS NULL OR "productId" IS NULL);
ALTER TABLE "showcase_items" ADD CONSTRAINT "showcase_items_sort_order_check"
  CHECK ("sortOrder" >= 0);
