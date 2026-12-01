import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  PieceStage,
  ReadyPieceMovementKind,
} from '../generated/prisma/enums.js';

/** Which pieces: a product with its colour and size, or a custom design. */
interface PieceKind {
  productId: string | null;
  name: string;
  details: string;
}

export interface PiecesIn extends PieceKind {
  kind:
    | typeof ReadyPieceMovementKind.PRINTED
    | typeof ReadyPieceMovementKind.LEFT_OVER
    | typeof ReadyPieceMovementKind.ADDED;
  quantity: number;
  /** What one cost to make, USD. */
  unitCost: Prisma.Decimal | string;
  printJobId?: string | null;
  orderId?: string | null;
  note?: string | null;
  createdById?: string | null;
}

const withProduct = {
  product: { select: { id: true, name: true } },
} as const satisfies Prisma.ReadyPieceInclude;
export type ReadyPieceRow = Prisma.ReadyPieceGetPayload<{
  include: typeof withProduct;
}>;

const movementInclude = {
  order: { select: { id: true, orderNumber: true } },
  createdBy: { select: { email: true, name: true } },
} as const satisfies Prisma.ReadyPieceMovementInclude;

/**
 * The shelf of pieces printed and not sold yet. Every change is a movement (append-only); a
 * database trigger moves the count and the average cost with it, and the count can't go
 * below zero, so two people taking the last piece can't both succeed.
 */
@Injectable()
export class ReadyPiecesRepository {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Pieces onto the shelf and on the "Where it is" board, in the caller's transaction. A job's
   * pieces go on once.
   */
  async add(tx: Prisma.TransactionClient, p: PiecesIn): Promise<void> {
    const shelf = await this.shelve(tx, p);
    if (!shelf) return;
    const at = new Date();
    await tx.piece.create({
      data: {
        name: (p.details ? `${p.name} (${p.details})` : p.name).slice(0, 200),
        productId: p.productId,
        quantity: p.quantity,
        stage: PieceStage.IN_SHOP,
        note: p.note ?? null,
        printedAt: at,
        cost: new Prisma.Decimal(p.unitCost).times(p.quantity).toFixed(2),
        createdById: p.createdById ?? null,
        readyPieceId: shelf,
        moves: {
          create: {
            stage: PieceStage.IN_SHOP,
            byId: p.createdById ?? null,
            at,
          },
        },
      },
    });
  }

  /** The shelf's own count of them (their piece is on the board already): its id, or null. */
  async shelve(
    tx: Prisma.TransactionClient,
    p: PiecesIn,
  ): Promise<string | null> {
    if (p.quantity <= 0) return null;
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "ready_pieces" ("id", "productId", "name", "details", "updatedAt")
      VALUES (gen_random_uuid(), ${p.productId}::uuid, ${p.name.slice(0, 200)},
              ${p.details.slice(0, 300)}, CURRENT_TIMESTAMP)
      ON CONFLICT ("productId", "name", "details")
      DO UPDATE SET "updatedAt" = CURRENT_TIMESTAMP
      RETURNING "id"`;
    const added = await tx.$executeRaw`
      INSERT INTO "ready_piece_movements"
        ("id", "readyPieceId", "kind", "quantity", "unitCost", "printJobId", "orderId", "note", "createdById")
      VALUES (gen_random_uuid(), ${row!.id}::uuid, ${p.kind}::"ReadyPieceMovementKind", ${p.quantity},
              ${new Prisma.Decimal(p.unitCost).toDecimalPlaces(2)}, ${p.printJobId ?? null}::uuid,
              ${p.orderId ?? null}::uuid, ${p.note ?? null}, ${p.createdById ?? null}::uuid)
      ON CONFLICT DO NOTHING`;
    return added > 0 ? row!.id : null;
  }

  /** A piece of the board left the shelf (or changed how many it is): the shelf follows. */
  async leave(
    tx: Prisma.TransactionClient,
    readyPieceId: string,
    kind: ReadyPieceMovementKind,
    quantity: number,
    note: string,
    createdById: string,
  ): Promise<void> {
    const shelf = await this.lock(tx, readyPieceId);
    // Never below what it holds (counted lower meanwhile).
    const change = quantity < 0 ? Math.max(quantity, -shelf.onHand) : quantity;
    if (change === 0) return;
    await tx.readyPieceMovement.create({
      data: {
        readyPieceId,
        kind,
        quantity: change,
        unitCost: shelf.unitCost,
        note,
        createdById,
      },
    });
  }

  /**
   * Taken from the shelf: the board's pieces move with it, the oldest first; one of several is
   * split off.
   */
  private async movePieces(
    tx: Prisma.TransactionClient,
    readyPieceId: string,
    count: number,
    to: { stage: PieceStage; holder: string | null; holderId: string | null },
    note: string | null,
    actorId: string,
  ): Promise<void> {
    const pieces = await tx.piece.findMany({
      where: { readyPieceId, stage: PieceStage.IN_SHOP },
      orderBy: { printedAt: 'asc' },
    });
    let left = count;
    for (const p of pieces) {
      if (left <= 0) break;
      const taken = Math.min(left, p.quantity);
      left -= taken;
      const move = {
        stage: to.stage,
        holder: to.holder,
        holderId: to.holderId,
        note,
        byId: actorId,
      };
      if (taken === p.quantity) {
        await tx.piece.update({
          where: { id: p.id },
          data: {
            stage: to.stage,
            holder: to.holder,
            holderId: to.holderId,
            readyPieceId: null,
          },
        });
        await tx.pieceMove.create({ data: { pieceId: p.id, ...move } });
        continue;
      }
      const share = (v: Prisma.Decimal | null) =>
        v === null ? null : v.times(taken).div(p.quantity).toFixed(2);
      await tx.piece.update({
        where: { id: p.id },
        data: {
          quantity: p.quantity - taken,
          ...(p.cost
            ? { cost: p.cost.minus(share(p.cost) ?? 0).toFixed(2) }
            : {}),
          ...(p.grams
            ? { grams: p.grams - Math.round((p.grams * taken) / p.quantity) }
            : {}),
        },
      });
      await tx.piece.create({
        data: {
          name: p.name,
          productId: p.productId,
          quantity: taken,
          stage: to.stage,
          holder: to.holder,
          holderId: to.holderId,
          note: p.note,
          printedAt: p.printedAt,
          grams: p.grams ? Math.round((p.grams * taken) / p.quantity) : null,
          cost: share(p.cost),
          createdById: actorId,
          moves: {
            create: [
              { stage: PieceStage.IN_SHOP, byId: actorId, at: p.printedAt },
              move,
            ],
          },
        },
      });
    }
  }

  /** Pieces off the shelf at its average cost; refused when there aren't that many. */
  async take(m: {
    id: string;
    kind:
      | typeof ReadyPieceMovementKind.SOLD
      | typeof ReadyPieceMovementKind.USED
      | typeof ReadyPieceMovementKind.SCRAPPED;
    quantity: number;
    orderId: string | null;
    note: string | null;
    createdById: string;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const piece = await this.lock(tx, m.id);
      if (piece.onHand < m.quantity)
        throw new ConflictException(
          `Only ${piece.onHand} on the shelf: reload and try again`,
        );
      await tx.readyPieceMovement.create({
        data: {
          readyPieceId: m.id,
          kind: m.kind,
          quantity: -m.quantity,
          unitCost: piece.unitCost,
          orderId: m.orderId,
          note: m.note,
          createdById: m.createdById,
        },
      });
      const order = m.orderId
        ? await tx.order.findUnique({
            where: { id: m.orderId },
            select: { customerName: true, userId: true },
          })
        : null;
      await this.movePieces(
        tx,
        m.id,
        m.quantity,
        {
          stage:
            m.kind === ReadyPieceMovementKind.SOLD
              ? PieceStage.SOLD
              : m.kind === ReadyPieceMovementKind.SCRAPPED
                ? PieceStage.FAILED
                : PieceStage.GIVEN,
          holder: order?.customerName ?? null,
          holderId: order?.userId ?? null,
        },
        m.note,
        m.createdById,
      );
    });
  }

  /** The shelf counted: the difference is recorded (nothing when it matches). */
  async count(m: {
    id: string;
    counted: number;
    note: string | null;
    createdById: string;
  }): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const piece = await this.lock(tx, m.id);
      const difference = m.counted - piece.onHand;
      if (difference === 0) return;
      await tx.readyPieceMovement.create({
        data: {
          readyPieceId: m.id,
          kind: ReadyPieceMovementKind.COUNTED,
          quantity: difference,
          unitCost: piece.unitCost,
          note: m.note,
          createdById: m.createdById,
        },
      });
      if (difference < 0) {
        await this.movePieces(
          tx,
          m.id,
          -difference,
          { stage: PieceStage.GIVEN, holder: null, holderId: null },
          m.note ?? 'Not there when counted',
          m.createdById,
        );
        return;
      }
      const shelf = await tx.readyPiece.findUniqueOrThrow({
        where: { id: m.id },
      });
      await tx.piece.create({
        data: {
          name: (shelf.details
            ? `${shelf.name} (${shelf.details})`
            : shelf.name
          ).slice(0, 200),
          productId: shelf.productId,
          quantity: difference,
          stage: PieceStage.IN_SHOP,
          note: m.note ?? 'Found when counted',
          printedAt: new Date(),
          cost: shelf.unitCost.times(difference).toFixed(2),
          createdById: m.createdById,
          readyPieceId: m.id,
          moves: {
            create: { stage: PieceStage.IN_SHOP, byId: m.createdById },
          },
        },
      });
    });
  }

  /** The row, locked until the transaction ends (others wait instead of racing). */
  private async lock(tx: Prisma.TransactionClient, id: string) {
    const [piece] = await tx.$queryRaw<
      { onHand: number; unitCost: Prisma.Decimal }[]
    >`SELECT "onHand", "unitCost" FROM "ready_pieces" WHERE "id" = ${id}::uuid FOR UPDATE`;
    if (!piece)
      throw new ConflictException('These pieces are not on the shelf');
    return piece;
  }

  list(all: boolean): Promise<ReadyPieceRow[]> {
    return this.prisma.readyPiece.findMany({
      where: all ? {} : { onHand: { gt: 0 } },
      orderBy: [{ name: 'asc' }, { details: 'asc' }],
      include: withProduct,
    });
  }

  find(id: string) {
    return this.prisma.readyPiece.findUnique({
      where: { id },
      include: {
        ...withProduct,
        movements: {
          orderBy: { createdAt: 'desc' },
          take: 200,
          include: movementInclude,
        },
      },
    });
  }

  orderByNumber(orderNumber: string) {
    return this.prisma.order.findUnique({
      where: { orderNumber },
      select: { id: true },
    });
  }

  product(id: string) {
    return this.prisma.product.findUnique({
      where: { id },
      select: { id: true, name: true },
    });
  }

  transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(run);
  }
}

/** "Colour: Red · Size: 18 × 12 × 9 cm · “Maya”": what tells an order line's pieces apart. */
export function pieceDetails(options: unknown, design: unknown): string {
  const parts: string[] = [];
  if (Array.isArray(options)) {
    for (const o of options as { group?: unknown; value?: unknown }[]) {
      if (typeof o?.group === 'string' && typeof o.value === 'string')
        parts.push(`${o.group}: ${o.value}`);
    }
  }
  const text = (design as { design?: { text?: unknown } } | null)?.design?.text;
  if (typeof text === 'string' && text) parts.push(`“${text}”`);
  return parts.join(' · ');
}
