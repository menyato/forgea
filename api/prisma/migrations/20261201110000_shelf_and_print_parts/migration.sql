-- A piece on the shelf counts in its ready pieces; prints in several parts know each part.
ALTER TABLE "pieces" ADD COLUMN "readyPieceId" UUID, ADD COLUMN "parts" JSONB;
ALTER TABLE "print_jobs" ADD COLUMN "part" TEXT;
ALTER TABLE "print_jobs" ADD CONSTRAINT "print_jobs_part_check"
  CHECK ("part" IS NULL OR char_length("part") BETWEEN 1 AND 80);
CREATE INDEX "pieces_readyPieceId_idx" ON "pieces"("readyPieceId");
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_readyPieceId_fkey"
  FOREIGN KEY ("readyPieceId") REFERENCES "ready_pieces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Only what is on the shelf counts on it.
ALTER TABLE "pieces" ADD CONSTRAINT "pieces_ready_check"
  CHECK ("readyPieceId" IS NULL OR "stage" = 'IN_SHOP');

-- What is there today, linked once.
DO $$
DECLARE
  r RECORD;
  p RECORD;
  remaining integer;
  shelf uuid;
  kind_name text;
  kind_details text;
BEGIN
  -- Ready pieces: the board's pieces of the same product that are in the shop are these.
  FOR r IN SELECT * FROM "ready_pieces" WHERE "onHand" > 0 LOOP
    remaining := r."onHand";
    IF r."productId" IS NOT NULL THEN
      FOR p IN SELECT * FROM "pieces"
        WHERE "productId" = r."productId" AND "stage" = 'IN_SHOP' AND "readyPieceId" IS NULL
          AND ("name" = r."name" OR "name" = r."name" || ' (' || r."details" || ')')
        ORDER BY "printedAt"
      LOOP
        EXIT WHEN p."quantity" > remaining;
        UPDATE "pieces" SET "readyPieceId" = r."id" WHERE "id" = p."id";
        remaining := remaining - p."quantity";
      END LOOP;
    END IF;
    CONTINUE WHEN remaining <= 0;
    IF r."productId" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "pieces" WHERE "productId" = r."productId"
        AND ("name" = r."name" OR "name" = r."name" || ' (' || r."details" || ')')
        AND "stage" IN ('WITH_SOMEONE', 'GIVEN', 'SOLD', 'IN_LAB', 'FAILED')
    ) THEN
      -- The board says it moved on: it left the shelf too.
      INSERT INTO "ready_piece_movements" ("id", "readyPieceId", "kind", "quantity", "unitCost", "note")
      VALUES (gen_random_uuid(), r."id", 'COUNTED', -remaining, r."unitCost",
        'Where it is says it left the shelf');
    ELSE
      -- On the shelf and not on the board: it goes on the board.
      INSERT INTO "pieces" ("id", "name", "productId", "quantity", "stage", "printedAt", "cost", "readyPieceId", "updatedAt")
      VALUES (gen_random_uuid(),
        left(CASE WHEN r."details" = '' THEN r."name" ELSE r."name" || ' (' || r."details" || ')' END, 200),
        r."productId", remaining, 'IN_SHOP', r."createdAt", r."unitCost" * remaining, r."id", CURRENT_TIMESTAMP)
      RETURNING "id" INTO shelf;
      INSERT INTO "piece_moves" ("id", "pieceId", "stage") VALUES (gen_random_uuid(), shelf, 'IN_SHOP');
    END IF;
  END LOOP;
  -- Pieces in the shop that the shelf never counted.
  FOR p IN SELECT c.*, q."name" AS "productName" FROM "pieces" c
    LEFT JOIN "products" q ON q."id" = c."productId"
    WHERE c."stage" = 'IN_SHOP' AND c."readyPieceId" IS NULL
  LOOP
    kind_name := p."name";
    kind_details := '';
    IF p."productName" IS NOT NULL THEN
      IF p."name" = p."productName" THEN
        kind_name := p."productName";
      ELSIF left(p."name", length(p."productName") + 2) = p."productName" || ' (' AND right(p."name", 1) = ')' THEN
        kind_details := left(substr(p."name", length(p."productName") + 3, length(p."name") - length(p."productName") - 3), 300);
        kind_name := p."productName";
      END IF;
    END IF;
    INSERT INTO "ready_pieces" ("id", "productId", "name", "details", "updatedAt")
    VALUES (gen_random_uuid(), p."productId", left(kind_name, 200), kind_details, CURRENT_TIMESTAMP)
    ON CONFLICT ("productId", "name", "details") DO UPDATE SET "updatedAt" = CURRENT_TIMESTAMP
    RETURNING "id" INTO shelf;
    INSERT INTO "ready_piece_movements" ("id", "readyPieceId", "kind", "quantity", "unitCost", "note")
    VALUES (gen_random_uuid(), shelf, 'ADDED', p."quantity",
      round(coalesce(p."cost", 0) / p."quantity", 2), 'On the shelf on Where it is');
    UPDATE "pieces" SET "readyPieceId" = shelf WHERE "id" = p."id";
  END LOOP;
END;
$$;
