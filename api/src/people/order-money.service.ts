import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { MoneyReceived, OrderMoney } from '@forgea/types';
import type {
  AddOrderCostDto,
  GiveDiscountDto,
  GiveShareDto,
  ReceiveMoneyDto,
} from '@forgea/validation';
import { courierMoney, paidOn } from '../accounting/courier.js';
import { Invoicing } from '../accounting/invoicing.service.js';
import { Payouts } from '../accounting/payouts.js';
import { Purchases } from '../accounting/purchases.js';
import { lock } from '../common/advisory-lock.js';
import { claimRequestKey } from '../common/request-key.js';
import { studioToday } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  InvoiceKind,
  OrderStatus,
  PartMovementKind,
  type ShareBase,
} from '../generated/prisma/enums.js';
import { PrintDocuments } from '../documents/print-documents.service.js';
import { OrderProductionService } from '../insights/order-production.service.js';
import { Notifications } from '../mail/notifications.service.js';
import { PartsRepository } from '../parts/parts.repository.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { paidDay, payShare, toShare, withShare } from './people.service.js';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

/**
 * Everything that came in and went out of one order: what the customer paid (and what was
 * charged on top), what it cost besides making it, what the delivery company kept, and who got
 * what of it. What is left is Forgea's.
 */
@Injectable()
export class OrderMoneyService {
  private readonly logger = new Logger(OrderMoneyService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly invoicing: Invoicing,
    private readonly purchases: Purchases,
    private readonly payouts: Payouts,
    private readonly production: OrderProductionService,
    private readonly parts: PartsRepository,
    private readonly store: StoreSettingsService,
    private readonly documents: PrintDocuments,
    private readonly notifications: Notifications,
  ) {}

  async forOrder(orderId: string, withMaking: boolean): Promise<OrderMoney> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: {
        user: { select: { email: true } },
        shares: { include: withShare, orderBy: { createdAt: 'asc' } },
        costs: {
          orderBy: { createdAt: 'asc' },
          include: {
            entry: { select: { id: true, number: true } },
            movement: {
              select: {
                quantity: true,
                part: { select: { id: true, name: true } },
              },
            },
          },
        },
      },
    });
    if (!order) throw new NotFoundException('Order not found');
    const [invoices, extras, rules, production, people, parts] =
      await Promise.all([
        this.invoicing.forOrder(orderId),
        this.invoicing.extrasOf(orderId),
        this.store.orderRules(),
        this.production.forOrder(orderId, true),
        this.prisma.person.findMany({
          where: { active: true },
          orderBy: { name: 'asc' },
          select: { id: true, name: true, percent: true, base: true },
        }),
        this.prisma.part.findMany({
          where: { active: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            unit: true,
            unitCost: true,
            onHand: true,
          },
        }),
      ]);
    const live = invoices.filter(
      (i) => i.type === 'INVOICE' && i.state === 'POSTED' && !i.creditedBy,
    );
    const sum = (rows: { amount: Prisma.Decimal | string }[]) =>
      rows.reduce((n, r) => n.plus(r.amount), D(0));
    const discounts = live.flatMap((i) => i.discounts);
    const off = sum(discounts);
    const charged = D(order.total).plus(sum(extras)).minus(off);
    const received = live
      .reduce((n, i) => n.plus(i.total).minus(i.residual), D(0))
      .minus(off);
    const open = live.reduce((n, i) => n.plus(i.residual), D(0));
    const fee = order.delivery ? order.deliveryFee : D(0);
    const keeps = D(
      courierMoney(order, paidOn(invoices), rules.courierKeepsFee).keeps,
    );
    const costs = sum(order.costs);
    const shares = sum(order.shares);
    const making = production.money ? D(production.money.cost) : null;
    const left = charged.minus(keeps).minus(costs).minus(shares);
    const bases: Record<ShareBase, Prisma.Decimal | null> = {
      GOODS: D(order.total)
        .minus(fee)
        .plus(sum(extras.filter((e) => !e.delivery)))
        .minus(off),
      DELIVERY: D(fee)
        .plus(sum(extras.filter((e) => e.delivery)))
        .minus(keeps),
      ALL: charged.minus(keeps),
      PROFIT: making
        ? Prisma.Decimal.max(0, charged.minus(keeps).minus(costs).minus(making))
        : null,
    };
    const shown = (v: Prisma.Decimal | null) => v?.toFixed(2) ?? null;
    return {
      orderId,
      orderNumber: order.orderNumber,
      cancelled: order.status === OrderStatus.CANCELLED,
      paymentMethod: order.paymentMethod,
      customerEmail: order.user.email,
      total: order.total.toFixed(2),
      extras: extras.map((e) => ({
        id: e.id,
        number: e.number,
        label: e.label,
        amount: e.amount.toFixed(2),
      })),
      discounts,
      received: received.toFixed(2),
      owed: Prisma.Decimal.max(0, charged.minus(received)).toFixed(2),
      openInvoices: open.toFixed(2),
      invoiced: live.some((i) => i.invoiceKind === 'FINAL'),
      costs: order.costs.map((c) => ({
        id: c.id,
        label: c.label,
        amount: c.amount.toFixed(2),
        onInvoice: c.onInvoice,
        entry: c.entry
          ? { id: c.entry.id, number: c.entry.number ?? '' }
          : null,
        part: c.movement
          ? {
              ...c.movement.part,
              quantity: c.movement.quantity.abs().toString(),
            }
          : null,
      })),
      keeps: keeps.toFixed(2),
      shares: order.shares.map(toShare),
      making: withMaking ? shown(making) : null,
      left: left.toFixed(2),
      profit: withMaking && making ? left.minus(making).toFixed(2) : null,
      bases: {
        GOODS: shown(bases.GOODS),
        DELIVERY: shown(bases.DELIVERY),
        ALL: shown(bases.ALL),
        PROFIT: withMaking ? shown(bases.PROFIT) : null,
      },
      people: people.map((p) => ({
        ...p,
        percent: p.percent?.toString() ?? null,
      })),
      parts: parts.map((p) => ({
        ...p,
        unitCost: p.unitCost.toString(),
        onHand: p.onHand.toString(),
      })),
    };
  }

  /**
   * What the customer paid, and what to print for it (a receipt per payment, the invoice);
   * with `emailInvoice`, their invoice (this payment on it) is emailed to them once recorded:
   * in the background, never failing the payment, and only once for a form sent twice.
   */
  async receive(
    orderId: string,
    dto: ReceiveMoneyDto,
    actorId: string,
  ): Promise<MoneyReceived> {
    const receipts = await this.invoicing.receive(orderId, dto, actorId);
    const invoice = (await this.invoicing.forOrder(orderId)).find(
      (i) => i.invoiceKind === InvoiceKind.FINAL && !i.creditedBy,
    );
    const emailedTo =
      receipts && dto.emailInvoice && invoice
        ? await this.emailInvoice(invoice.id, dto).catch((error: unknown) => {
            this.logger.warn(
              `Invoice not emailed for order ${orderId}: ${String(error)}`,
            );
            return null;
          })
        : null;
    return {
      receipts: receipts ?? [],
      invoiceId: invoice?.id ?? null,
      emailedTo,
    };
  }

  /** Emails the invoice as it prints now; where it went, or null (no address). */
  private async emailInvoice(
    invoiceId: string,
    paid: Pick<ReceiveMoneyDto, 'amount' | 'method' | 'date'>,
  ): Promise<string | null> {
    const { document, store } = await this.documents.invoice(invoiceId);
    const to = document.customer.email;
    if (!to) return null;
    this.notifications.send('invoicePaid', {
      to,
      invoice: document,
      paid: {
        amount: D(paid.amount).toFixed(2),
        method: paid.method,
        date: paid.date,
      },
      whatsappPhone: store.phone,
    });
    return to;
  }

  discount(
    orderId: string,
    dto: GiveDiscountDto,
    actorId: string,
  ): Promise<void> {
    return this.invoicing.discount(orderId, dto, actorId);
  }

  /** A cost paid out (booked), already had (only counted), or parts off the shelf. */
  async addCost(
    orderId: string,
    dto: AddOrderCostDto,
    actorId: string,
  ): Promise<void> {
    const date = paidDay(dto.date);
    await this.prisma.$transaction(async (tx) => {
      const order = await this.openOrder(tx, orderId);
      if (!(await claimRequestKey(tx, dto.requestKey, 'order-cost'))) return;
      const onInvoice = dto.onInvoice ?? false;
      if (dto.partId) {
        const part = await tx.part.findUnique({ where: { id: dto.partId } });
        if (!part) throw new BadRequestException('Choose a part');
        const quantity = D(dto.quantity!);
        const amount = part.unitCost.times(quantity).toDecimalPlaces(2);
        if (amount.lte(0))
          throw new BadRequestException(
            `${part.name} has no cost yet: set what one costs first`,
          );
        const cost = await tx.orderCost.create({
          data: {
            orderId,
            label: `${quantity.toString()} × ${part.name}`,
            amount,
            onInvoice,
            createdById: actorId,
          },
        });
        await this.parts.record(tx, {
          partId: part.id,
          kind: PartMovementKind.USED,
          quantity: quantity.neg(),
          unitCost: part.unitCost,
          orderCostId: cost.id,
          note: `Order ${order.orderNumber}`,
          createdById: actorId,
        });
        return;
      }
      const entry = dto.paidFrom
        ? await this.purchases.book(tx, {
            paidFrom: dto.paidFrom,
            amount: D(dto.amount!),
            label: `${dto.label!}, order ${order.orderNumber}`,
            actorId,
            orderId,
            date,
          })
        : null;
      await tx.orderCost.create({
        data: {
          orderId,
          label: dto.label!,
          amount: dto.amount!,
          onInvoice,
          entryId: entry?.id ?? null,
          createdById: actorId,
        },
      });
    });
  }

  /** A cost taken off: what it paid is undone in the books, its parts go back. */
  async removeCost(
    orderId: string,
    id: string,
    actorId: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `order:${orderId}`);
      const cost = await tx.orderCost.findFirst({
        where: { id, orderId },
        include: { movement: true, order: { select: { orderNumber: true } } },
      });
      if (!cost) throw new NotFoundException('No such cost');
      if (cost.entryId)
        await this.payouts.undo(tx, cost.entryId, studioToday(), actorId);
      if (cost.movement)
        await this.parts.record(tx, {
          partId: cost.movement.partId,
          kind: PartMovementKind.RETURNED,
          quantity: cost.movement.quantity.neg(),
          unitCost: cost.movement.unitCost,
          note: `Not used for order ${cost.order.orderNumber}`,
          createdById: actorId,
        });
      await tx.orderCost.delete({ where: { id } });
    });
  }

  /** Someone's share of the order: an amount, or a percentage worked out now. */
  async give(
    orderId: string,
    dto: GiveShareDto,
    actorId: string,
  ): Promise<void> {
    const date = paidDay(dto.date);
    const bases = dto.percent
      ? (await this.forOrder(orderId, true)).bases
      : null;
    const base = dto.percent ? bases![dto.base!] : null;
    if (dto.percent && base === null)
      throw new BadRequestException(
        "This order's profit isn't known: give an amount, or a share of something else",
      );
    const amount = dto.percent
      ? D(base!).times(dto.percent).div(100).toDecimalPlaces(2)
      : D(dto.amount!);
    if (amount.lte(0)) throw new BadRequestException('That share comes to 0');
    await this.prisma.$transaction(async (tx) => {
      await this.openOrder(tx, orderId);
      if (!(await claimRequestKey(tx, dto.requestKey, 'order-share'))) return;
      const person = dto.newPerson
        ? await tx.person.upsert({
            where: { name: dto.newPerson },
            create: { name: dto.newPerson },
            update: {},
          })
        : await tx.person.findUnique({ where: { id: dto.personId! } });
      if (!person) throw new BadRequestException('Choose who');
      const share = await tx.orderShare.create({
        data: {
          orderId,
          personId: person.id,
          reason: dto.reason,
          amount,
          percent: dto.percent ?? null,
          base: dto.percent ? dto.base! : null,
          note: dto.note,
          createdById: actorId,
        },
        include: withShare,
      });
      if (dto.paidFrom) {
        await lock(tx, `person:${person.id}`);
        await payShare(tx, this.payouts, share, dto.paidFrom, date, actorId);
      }
    });
  }

  async takeBack(orderId: string, id: string): Promise<void> {
    const share = await this.prisma.orderShare.findFirst({
      where: { id, orderId },
    });
    if (!share) throw new NotFoundException('No such share');
    const { count } = await this.prisma.orderShare.deleteMany({
      where: { id, orderId, paidEntryId: null },
    });
    if (count !== 1)
      throw new ConflictException('It is paid: undo the payment first');
  }

  /** Holds the order's lock; a cancelled order takes nothing more. */
  private async openOrder(tx: Prisma.TransactionClient, orderId: string) {
    await lock(tx, `order:${orderId}`);
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { orderNumber: true, status: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED)
      throw new ConflictException('This order is cancelled');
    return order;
  }
}
