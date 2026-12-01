import { Injectable } from '@nestjs/common';
import type { PieceListQuery } from '@forgea/validation';
import { keysetPage } from '../common/pagination/keyset.js';
import { studioDayPlus, studioDayStart } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  OrderStatus,
  PieceStage,
  PrintJobStatus,
  ReadyPieceMovementKind,
} from '../generated/prisma/enums.js';
import {
  type PiecesIn,
  ReadyPiecesRepository,
} from '../stock/ready-pieces.repository.js';

const account = { select: { id: true, name: true, email: true } } as const;

const pieceInclude = {
  product: { select: { modelFileKey: true } },
  orderItem: {
    select: {
      // What was sold, to show it when the piece has no product of its own: the line's
      // product, its 3MF, or its request's design or the customer's own file.
      product: { select: { modelFileKey: true } },
      printFile: true,
      order: {
        select: {
          orderNumber: true,
          customRequest: { select: { designPreviewKey: true, fileKey: true } },
        },
      },
    },
  },
  holderUser: account,
} as const satisfies Prisma.PieceInclude;
export type PieceRow = Prisma.PieceGetPayload<{ include: typeof pieceInclude }>;

const detailInclude = {
  ...pieceInclude,
  moves: {
    orderBy: { at: 'asc' },
    include: {
      holderUser: account,
      by: { select: { name: true, email: true } },
    },
  },
} as const satisfies Prisma.PieceInclude;
export type PieceDetailRow = Prisma.PieceGetPayload<{
  include: typeof detailInclude;
}>;

/** A new print on the board (with its first move). */
export interface NewPiece {
  name: string;
  productId?: string | null;
  orderItemId?: string | null;
  quantity: number;
  stage: PieceStage;
  holder?: string | null;
  holderId?: string | null;
  note?: string | null;
  printedAt: Date;
  grams?: number | null;
  cost?: Prisma.Decimal | string | null;
  plan?: Prisma.InputJsonValue | null;
  parts?: Prisma.InputJsonValue | null;
  createdById?: string | null;
}

export interface PieceChange {
  name?: string;
  quantity?: number;
  stage?: PieceStage;
  holder?: string | null;
  holderId?: string | null;
  note?: string | null;
  printedAt?: Date;
  grams?: number | null;
  cost?: Prisma.Decimal | string | null;
  plan?: Prisma.InputJsonValue | typeof Prisma.DbNull;
  parts?: Prisma.InputJsonValue | typeof Prisma.DbNull;
}

/** The board's filters (all but the page and the sort). */
function pieceWhere(
  q: Pick<
    PieceListQuery,
    'stages' | 'from' | 'to' | 'holderId' | 'orderId' | 'q'
  >,
): Prisma.PieceWhereInput {
  const has = { contains: q.q ?? '', mode: 'insensitive' } as const;
  return {
    ...(q.stages?.length ? { stage: { in: q.stages } } : {}),
    ...(q.holderId ? { holderId: q.holderId } : {}),
    ...(q.orderId ? { orderItem: { orderId: q.orderId } } : {}),
    ...(q.from || q.to
      ? {
          printedAt: {
            ...(q.from ? { gte: studioDayStart(q.from) } : {}),
            ...(q.to ? { lt: studioDayStart(studioDayPlus(q.to, 1)) } : {}),
          },
        }
      : {}),
    ...(q.q
      ? {
          OR: [
            { name: has },
            { holder: has },
            { note: has },
            { holderUser: { OR: [{ name: has }, { email: has }] } },
            { orderItem: { order: { orderNumber: has } } },
          ],
        }
      : {}),
  };
}

/** The "Where it is" board: every print, where it is and who has it. */
@Injectable()
export class PiecesRepository {
  constructor(
    private readonly prisma: PrismaService,
    private readonly shelf: ReadyPiecesRepository,
  ) {}

  list(query: PieceListQuery) {
    const where = pieceWhere(query);
    return keysetPage<PieceRow>(
      {
        sortField: query.sort,
        kind: query.sort === 'name' ? 'string' : 'date',
        order: query.order,
        limit: query.limit,
        cursor: query.cursor,
        valueOf: (p) => (query.sort === 'name' ? p.name : p.printedAt),
      },
      ({ after, orderBy, take }) =>
        this.prisma.piece.findMany({
          where: { AND: [where, after as Prisma.PieceWhereInput] },
          orderBy: orderBy as Prisma.PieceOrderByWithRelationInput[],
          take,
          include: pieceInclude,
        }),
    );
  }

  /** Pieces per stage, and the totals, of what the other filters show. */
  async counts(query: Omit<PieceListQuery, 'stages'>) {
    const where = pieceWhere(query);
    const [byStage, totals] = await Promise.all([
      this.prisma.piece.groupBy({
        by: ['stage'],
        where,
        _count: { _all: true },
      }),
      this.prisma.piece.aggregate({
        where,
        _sum: { quantity: true, grams: true, cost: true },
      }),
    ]);
    return {
      stages: Object.fromEntries(byStage.map((r) => [r.stage, r._count._all])),
      pieces: totals._sum.quantity ?? 0,
      grams: totals._sum.grams ?? 0,
      cost: totals._sum.cost ?? new Prisma.Decimal(0),
    };
  }

  find(id: string): Promise<PieceDetailRow | null> {
    return this.prisma.piece.findUnique({
      where: { id },
      include: detailInclude,
    });
  }

  /** Everyone with an account, to choose who holds a piece: the team first, then customers. */
  accounts() {
    return this.prisma.user.findMany({
      select: { id: true, name: true, email: true, role: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }, { email: 'asc' }],
      take: 500,
    });
  }

  /** Someone with an account (a customer, or someone of the team), to hold a piece. */
  accountExists(id: string): Promise<boolean> {
    return this.prisma.user.count({ where: { id } }).then((n) => n > 0);
  }

  transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>) {
    return this.prisma.$transaction(run);
  }

  /** Adds a print to the board, where it starts. Inside the caller's transaction. */
  async add(tx: Prisma.TransactionClient, p: NewPiece): Promise<string> {
    const { id } = await tx.piece.create({
      data: {
        name: p.name.slice(0, 200),
        productId: p.productId ?? null,
        orderItemId: p.orderItemId ?? null,
        quantity: p.quantity,
        stage: p.stage,
        holder: p.holder ?? null,
        holderId: p.holderId ?? null,
        note: p.note ?? null,
        printedAt: p.printedAt,
        grams: p.grams ?? null,
        cost: p.cost ?? null,
        plan: p.plan ?? Prisma.DbNull,
        parts: p.parts ?? Prisma.DbNull,
        createdById: p.createdById ?? null,
        moves: {
          create: {
            stage: p.stage,
            holder: p.holder ?? null,
            holderId: p.holderId ?? null,
            byId: p.createdById ?? null,
            at: p.printedAt,
          },
        },
      },
      select: { id: true },
    });
    if (p.stage === PieceStage.IN_SHOP)
      await this.shelve(tx, id, ReadyPieceMovementKind.PRINTED);
    return id;
  }

  /** A piece now on the shelf: the ready pieces count it. */
  private async shelve(
    tx: Prisma.TransactionClient,
    id: string,
    kind: PiecesIn['kind'],
  ): Promise<void> {
    const p = await tx.piece.findUniqueOrThrow({
      where: { id },
      include: { product: { select: { name: true } } },
    });
    // "Name (Colour: Beige)": its product's shelf, told apart by what is in brackets.
    const product = p.product?.name;
    const details =
      product && p.name.startsWith(`${product} (`) && p.name.endsWith(')')
        ? p.name.slice(product.length + 2, -1)
        : '';
    const readyPieceId = await this.shelf.shelve(tx, {
      productId: p.productId,
      name: product && (details || p.name === product) ? product : p.name,
      details,
      kind,
      quantity: p.quantity,
      unitCost: (p.cost ?? new Prisma.Decimal(0))
        .div(p.quantity)
        .toDecimalPlaces(2),
      note: p.note,
      createdById: p.createdById,
    });
    await tx.piece.update({ where: { id }, data: { readyPieceId } });
  }

  /**
   * Changes a piece; a new stage or holder adds a move (who moved it, when). `expected` guards
   * against two people moving it at once: null when someone else got there first.
   */
  async change(
    id: string,
    expected: Date,
    change: PieceChange,
    actorId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    const run = async (db: Prisma.TransactionClient) => {
      const before = await db.piece.findUnique({ where: { id } });
      if (!before || before.updatedAt.getTime() !== expected.getTime())
        return false;
      const stage = change.stage ?? before.stage;
      const leaves =
        before.readyPieceId !== null && stage !== PieceStage.IN_SHOP;
      const { count } = await db.piece.updateMany({
        where: { id, updatedAt: expected },
        data: { ...change, ...(leaves ? { readyPieceId: null } : {}) },
      });
      if (count === 0) return false;
      // The shelf follows: what leaves it, what comes on it, how many it is.
      if (leaves)
        await this.shelf.leave(
          db,
          before.readyPieceId!,
          stage === PieceStage.SOLD
            ? ReadyPieceMovementKind.SOLD
            : stage === PieceStage.FAILED
              ? ReadyPieceMovementKind.SCRAPPED
              : ReadyPieceMovementKind.USED,
          -before.quantity,
          'Moved on Where it is',
          actorId,
        );
      else if (stage === PieceStage.IN_SHOP && before.readyPieceId === null)
        await this.shelve(db, id, ReadyPieceMovementKind.ADDED);
      else if (
        before.readyPieceId !== null &&
        change.quantity !== undefined &&
        change.quantity !== before.quantity
      )
        await this.shelf.leave(
          db,
          before.readyPieceId,
          ReadyPieceMovementKind.COUNTED,
          change.quantity - before.quantity,
          'How many, corrected on Where it is',
          actorId,
        );
      const holder =
        change.holder !== undefined ? change.holder : before.holder;
      const holderId =
        change.holderId !== undefined ? change.holderId : before.holderId;
      if (
        stage !== before.stage ||
        holder !== before.holder ||
        holderId !== before.holderId
      )
        await db.pieceMove.create({
          data: {
            pieceId: id,
            stage,
            holder,
            holderId,
            note: change.note ?? null,
            byId: actorId,
          },
        });
      return true;
    };
    return tx ? run(tx) : this.prisma.$transaction(run);
  }

  /**
   * An order line came off the printer (its runs are done): its piece, once, at what its runs
   * really cost. A line of a paid order is the customer's: sold to them.
   */
  async forOrderLine(orderItemId: string): Promise<void> {
    const line = await this.prisma.orderItem.findUnique({
      where: { id: orderItemId },
      select: {
        name: true,
        productId: true,
        quantity: true,
        piece: { select: { id: true } },
        order: {
          select: {
            total: true,
            user: { select: { id: true, name: true, email: true } },
          },
        },
        printJobs: {
          where: { status: 'DONE' },
          select: {
            finishedAt: true,
            actualGrams: true,
            materialCost: true,
            electricityCost: true,
            wearCost: true,
          },
        },
      },
    });
    if (!line || line.piece || line.printJobs.length === 0) return;
    // Made in several prints: whole once the last part is off the printer.
    const waiting = await this.prisma.printJob.count({
      where: {
        orderItemId,
        part: { not: null },
        status: {
          in: [
            PrintJobStatus.QUEUED,
            PrintJobStatus.SCHEDULED,
            PrintJobStatus.PRINTING,
          ],
        },
      },
    });
    if (waiting > 0) return;
    const jobs = line.printJobs;
    const sold = line.order.total.gt(0);
    const sum = (f: (j: (typeof jobs)[number]) => Prisma.Decimal | null) =>
      jobs.reduce((n, j) => n.plus(f(j) ?? 0), new Prisma.Decimal(0));
    const finished = jobs
      .map((j) => j.finishedAt?.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), 0);
    const customer = line.order.user;
    await this.prisma
      .$transaction(async (tx) => {
        await this.add(tx, {
          name: line.name,
          productId: line.productId,
          orderItemId,
          quantity: line.quantity,
          stage: sold ? PieceStage.SOLD : PieceStage.IN_LAB,
          ...(sold
            ? {
                holder: customer.name?.trim() || customer.email,
                holderId: customer.id,
              }
            : {}),
          printedAt: new Date(finished || Date.now()),
          grams: sum((j) => j.actualGrams)
            .round()
            .toNumber(),
          cost: sum((j) => j.materialCost)
            .plus(sum((j) => j.electricityCost))
            .plus(sum((j) => j.wearCost))
            .toFixed(2),
        });
      })
      .catch((error: unknown) => {
        // Two runs finishing at once: the other one added it.
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        )
          return;
        throw error;
      });
  }

  /** The lines of open orders being made, and the studio's pieces made in parts. */
  async making(productId?: string) {
    const [lines, pieces] = await Promise.all([
      this.prisma.orderItem.findMany({
        where: {
          ...(productId ? { productId } : {}),
          piece: { is: null },
          order: {
            status: { in: [OrderStatus.CONFIRMED, OrderStatus.IN_PRODUCTION] },
          },
          printJobs: { some: { status: { not: PrintJobStatus.CANCELLED } } },
        },
        orderBy: { id: 'asc' },
        take: 60,
        select: {
          id: true,
          name: true,
          quantity: true,
          productId: true,
          product: { select: { modelFileKey: true } },
          printFile: true,
          order: {
            select: {
              id: true,
              orderNumber: true,
              customerName: true,
              customRequest: {
                select: { designPreviewKey: true, fileKey: true },
              },
            },
          },
          printJobs: {
            where: { status: { not: PrintJobStatus.CANCELLED } },
            orderBy: { createdAt: 'asc' },
            select: {
              id: true,
              part: true,
              status: true,
              hours: true,
              grams: true,
              reprints: { select: { id: true } },
            },
          },
        },
      }),
      this.prisma.piece.findMany({
        where: {
          ...(productId ? { productId } : {}),
          stage: PieceStage.PRINTING,
          parts: { not: Prisma.DbNull },
        },
        orderBy: { printedAt: 'asc' },
        take: 60,
        include: pieceInclude,
      }),
    ]);
    return { lines, pieces };
  }
}
