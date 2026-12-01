import { Injectable } from '@nestjs/common';
import type { OrderedPart } from '@forgea/types';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { PartMovementKind } from '../generated/prisma/enums.js';

export interface NewPartMovement {
  partId: string;
  kind: PartMovementKind;
  quantity: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  orderItemId?: string;
  orderCostId?: string;
  journalEntryId?: string | null;
  note: string;
  createdById: string | null;
}

/** The parts' movements (append-only; a trigger keeps each part's count). */
@Injectable()
export class PartsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async record(
    tx: Prisma.TransactionClient,
    m: NewPartMovement,
  ): Promise<void> {
    await tx.partMovement.create({ data: m });
  }

  /** An order going into production takes the parts of its lines, once. */
  async takeForOrder(
    tx: Prisma.TransactionClient,
    orderId: string,
    actorId: string,
  ): Promise<void> {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        orderNumber: true,
        items: { select: { id: true, quantity: true, includes: true } },
      },
    });
    for (const item of order.items) {
      const wanted = new Map<string, Prisma.Decimal>();
      for (const p of (item.includes as OrderedPart[] | null) ?? [])
        if (p.partId)
          wanted.set(
            p.partId,
            (wanted.get(p.partId) ?? new Prisma.Decimal(0)).plus(
              new Prisma.Decimal(p.quantity).times(item.quantity),
            ),
          );
      for (const [partId, quantity] of wanted) {
        const part = await tx.part.findUnique({ where: { id: partId } });
        if (!part) continue;
        await tx.partMovement.createMany({
          data: {
            partId,
            kind: PartMovementKind.ORDER,
            quantity: quantity.neg(),
            unitCost: part.unitCost,
            orderItemId: item.id,
            note: `Order ${order.orderNumber}`,
            createdById: actorId,
          },
          skipDuplicates: true,
        });
      }
    }
  }

  /** An order cancelled: the parts of the pieces nobody made come back. */
  async giveBack(
    tx: Prisma.TransactionClient,
    item: { id: string; quantity: number },
    covered: number,
    orderNumber: string,
    actorId: string,
  ): Promise<void> {
    const taken = await tx.partMovement.findMany({
      where: { orderItemId: item.id, kind: PartMovementKind.ORDER },
    });
    for (const m of taken) {
      const back = m.quantity
        .neg()
        .times(item.quantity - covered)
        .div(item.quantity)
        .toDecimalPlaces(2);
      if (back.lte(0)) continue;
      await tx.partMovement.createMany({
        data: {
          partId: m.partId,
          kind: PartMovementKind.RETURNED,
          quantity: back,
          unitCost: m.unitCost,
          orderItemId: item.id,
          note: `Order ${orderNumber} cancelled`,
          createdById: actorId,
        },
        skipDuplicates: true,
      });
    }
  }
}
