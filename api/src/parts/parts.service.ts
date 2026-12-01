import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { PartDetail, PartView } from '@forgea/types';
import type {
  MovePartsDto,
  ReceivePartsDto,
  SavePartDto,
} from '@forgea/validation';
import { Purchases } from '../accounting/purchases.js';
import { lock } from '../common/advisory-lock.js';
import { claimRequestKey } from '../common/request-key.js';
import { studioToday } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PartMovementKind } from '../generated/prisma/enums.js';
import { PartsRepository } from './parts.repository.js';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const MOVEMENTS_SHOWN = 50;

const withUse = {
  components: {
    select: {
      quantity: true,
      product: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.PartInclude;
type PartRow = Prisma.PartGetPayload<{ include: typeof withUse }>;

/** The parts on the shelf: how many, what one costs (the average of what is in), where used. */
@Injectable()
export class PartsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly parts: PartsRepository,
    private readonly purchases: Purchases,
  ) {}

  async list(): Promise<PartView[]> {
    const rows = await this.prisma.part.findMany({
      orderBy: { name: 'asc' },
      include: withUse,
    });
    return rows.map(toPart);
  }

  async get(id: string): Promise<PartDetail> {
    const row = await this.prisma.part.findUnique({
      where: { id },
      include: {
        ...withUse,
        movements: {
          orderBy: { createdAt: 'desc' },
          take: MOVEMENTS_SHOWN,
          include: {
            createdBy: { select: { name: true, email: true } },
            orderItem: {
              select: { order: { select: { id: true, orderNumber: true } } },
            },
            orderCost: {
              select: { order: { select: { id: true, orderNumber: true } } },
            },
          },
        },
      },
    });
    if (!row) throw new NotFoundException('No such part');
    return {
      ...toPart(row),
      movements: row.movements.map((m) => ({
        id: m.id,
        kind: m.kind,
        quantity: m.quantity.toString(),
        unitCost: m.unitCost.toString(),
        note: m.note,
        order: m.orderItem?.order ?? m.orderCost?.order ?? null,
        by: m.createdBy?.name ?? m.createdBy?.email ?? null,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }

  async create(dto: SavePartDto): Promise<PartDetail> {
    const { id } = await this.unique(() =>
      this.prisma.part.create({ data: values(dto), select: { id: true } }),
    );
    return this.get(id);
  }

  async update(id: string, dto: SavePartDto): Promise<PartDetail> {
    await this.unique(() =>
      this.prisma.part.update({ where: { id }, data: values(dto) }),
    );
    return this.get(id);
  }

  /** Bought: the count goes up, one costs the average of what is there and what came in. */
  async receive(
    id: string,
    dto: ReceivePartsDto,
    actorId: string,
  ): Promise<void> {
    const date = dto.date ? new Date(dto.date) : studioToday();
    if (Number.isNaN(date.getTime()) || date > studioToday())
      throw new BadRequestException('A delivery cannot be in the future');
    await this.prisma.$transaction(async (tx) => {
      const part = await this.locked(tx, id);
      if (!(await claimRequestKey(tx, dto.requestKey, 'parts'))) return;
      const quantity = D(dto.quantity);
      const total = D(dto.total);
      const had = Prisma.Decimal.max(0, part.onHand);
      const unitCost = had
        .times(part.unitCost)
        .plus(total)
        .div(had.plus(quantity))
        .toDecimalPlaces(4);
      const booked =
        dto.paidFrom && total.gt(0)
          ? await this.purchases.book(tx, {
              paidFrom: dto.paidFrom,
              amount: total,
              label: `${dto.quantity} × ${part.name}`,
              actorId,
              date,
            })
          : null;
      await tx.part.update({ where: { id }, data: { unitCost } });
      await this.parts.record(tx, {
        partId: id,
        kind: PartMovementKind.RECEIVED,
        quantity,
        unitCost: total.div(quantity).toDecimalPlaces(4),
        journalEntryId: booked?.id ?? null,
        note: dto.note,
        createdById: actorId,
      });
    });
  }

  /** Counted (it replaces what was shown), or used for something. */
  async move(id: string, dto: MovePartsDto, actorId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const part = await this.locked(tx, id);
      const quantity =
        dto.kind === 'COUNTED'
          ? D(dto.quantity).minus(part.onHand)
          : D(dto.quantity).neg();
      if (quantity.isZero()) return;
      await this.parts.record(tx, {
        partId: id,
        kind: PartMovementKind[dto.kind],
        quantity,
        unitCost: part.unitCost,
        note: dto.note,
        createdById: actorId,
      });
    });
  }

  private async locked(tx: Prisma.TransactionClient, id: string) {
    await lock(tx, `part:${id}`);
    const part = await tx.part.findUnique({ where: { id } });
    if (!part) throw new NotFoundException('No such part');
    return part;
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException('A part has this name already');
        if (error.code === 'P2025') throw new NotFoundException('No such part');
      }
      throw error;
    }
  }
}

const values = (dto: SavePartDto) => ({
  name: dto.name,
  unit: dto.unit,
  unitCost: dto.unitCost,
  lowStock: dto.lowStock ?? null,
  note: dto.note,
  active: dto.active,
});

function toPart(p: PartRow): PartView {
  return {
    id: p.id,
    name: p.name,
    unit: p.unit,
    unitCost: p.unitCost.toString(),
    onHand: p.onHand.toString(),
    lowStock: p.lowStock?.toString() ?? null,
    needsRestock: p.active && p.lowStock !== null && p.onHand.lte(p.lowStock),
    note: p.note,
    active: p.active,
    usedIn: p.components.map((c) => ({
      id: c.product.id,
      name: c.product.name,
      quantity: c.quantity.toString(),
    })),
  };
}
