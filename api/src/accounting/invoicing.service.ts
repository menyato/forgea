import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type {
  InvoiceCounts,
  InvoiceListItem,
  OrderPayment,
  Page,
} from '@forgea/types';
import type {
  CreateInvoiceDto,
  GiveDiscountDto,
  InvoiceDatesDto,
  InvoiceListQuery,
  ReceiveMoneyDto,
  RecordPaymentDto,
} from '@forgea/validation';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  AccountType,
  EntryType,
  InvoiceKind,
  OrderStatus,
} from '../generated/prisma/enums.js';
import { courierMoney, paidOn } from './courier.js';
import { InvoiceListRepository } from './invoice-list.repository.js';
import { paymentState, splitTaxIncluded, type Amount } from './ledger-math.js';
import { Ledger, type NewLine } from './ledger.service.js';
import { studioToday } from '../common/studio-day.js';
import { claimRequestKey } from '../common/request-key.js';
import { lock } from '../common/advisory-lock.js';

const withLines = {
  customer: { select: { id: true, email: true, name: true } },
  order: { select: { orderNumber: true } },
  // The credit note that reversed this invoice, if any.
  reversal: { select: { number: true } },
  lines: {
    include: {
      account: { select: { type: true } },
      asDebit: {
        include: {
          creditLine: {
            select: {
              entry: {
                select: {
                  id: true,
                  type: true,
                  number: true,
                  label: true,
                  reversedEntryId: true,
                },
              },
            },
          },
        },
      },
      asCredit: true,
    },
  },
} as const satisfies Prisma.JournalEntryInclude;
type EntryRow = Prisma.JournalEntryGetPayload<{ include: typeof withLines }>;

const D = (v: Amount) => new Prisma.Decimal(v);

const today = () => studioToday();
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** An invoice's dates, checked: dated today or earlier, due on or after its date. */
function invoiceDates(dto: CreateInvoiceDto | InvoiceDatesDto = {}): {
  date: Date;
  dueDate: Date;
} {
  const date = dto.date ? new Date(dto.date) : today();
  const dueDate = dto.dueDate ? new Date(dto.dueDate) : date;
  if (Number.isNaN(date.getTime()) || Number.isNaN(dueDate.getTime()))
    throw new BadRequestException('Enter real dates');
  if (date > today())
    throw new BadRequestException('An invoice cannot be dated in the future');
  if (dueDate < date)
    throw new BadRequestException(
      'The due date cannot be before the invoice date',
    );
  return { date, dueDate };
}

/**
 * Invoices and payments for orders (Odoo's invoicing from sales orders, simplified):
 *
 * - A **deposit invoice** when the deposit arrives: owed to the customer until delivery
 *   (Customer deposits, a liability), with its share of tax.
 * - The **final invoice** on delivery: every line at its price (tax split out when a sales
 *   tax is set), minus the deposit already invoiced.
 * - **Payments** settle invoices (matched on the receivable account); **credit notes**
 *   reverse them.
 *
 * Shop prices include the sales tax, so totals never change when the owner turns a tax on.
 */
@Injectable()
export class Invoicing {
  private readonly logger = new Logger(Invoicing.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: Ledger,
    private readonly listing: InvoiceListRepository,
  ) {}

  /** Called after an order's status changes: invoices and payments that follow from it. */
  async onOrderStatus(
    orderId: string,
    from: OrderStatus,
    to: OrderStatus,
    actorId: string,
  ): Promise<void> {
    try {
      // A cancelled order is not invoiced: drafts made for it go.
      if (to === OrderStatus.CANCELLED) {
        await this.prisma.journalEntry.deleteMany({
          where: { orderId, state: 'DRAFT' },
        });
        return;
      }
      if (
        from === OrderStatus.AWAITING_DEPOSIT &&
        to === OrderStatus.CONFIRMED
      ) {
        const invoice = await this.depositInvoice(orderId, actorId);
        // Deposits are paid by money transfer (see checkout).
        await this.recordPayment(
          {
            invoiceId: invoice.id,
            amount: invoice.residual,
            method: 'BANK',
            date: today().toISOString().slice(0, 10),
          },
          actorId,
        );
      }
      if (to === OrderStatus.DELIVERED) {
        const invoice = await this.finalInvoice(orderId, actorId);
        const order = await this.prisma.order.findUniqueOrThrow({
          where: { id: orderId },
        });
        // What the studio said the courier collects (cash on delivery: the rest).
        const collected = Prisma.Decimal.min(
          courierMoney(order, paidOn(await this.forOrder(orderId)), false)
            .collect,
          invoice.residual,
        );
        if (collected.gt(0)) {
          await this.recordPayment(
            {
              invoiceId: invoice.id,
              amount: collected.toFixed(2),
              method: 'CASH',
              date: today().toISOString().slice(0, 10),
            },
            actorId,
          );
        }
      }
    } catch (error) {
      // The order's change stands; the team sees the missing invoice on the order and can
      // create it by hand (e.g. after moving the lock date).
      this.logger.warn(
        `Invoicing for order ${orderId} after ${to}: ${String(error)}`,
      );
    }
  }

  /**
   * The delivery company kept the delivery fee of a delivered order: a delivery cost, out of
   * the cash box (it handed over that much less). Never blocks; without an account for it
   * nothing is booked.
   */
  async courierFee(
    orderId: string,
    keepsByDefault: boolean,
    actorId: string,
  ): Promise<void> {
    try {
      const [order, settings] = await Promise.all([
        this.prisma.order.findUniqueOrThrow({ where: { id: orderId } }),
        this.prisma.accountingSettings.findUniqueOrThrow({
          where: { id: 1 },
          select: {
            courierAccountId: true,
            cashJournal: { select: { id: true, defaultAccountId: true } },
          },
        }),
      ]);
      const { keeps } = courierMoney(order, D(0), keepsByDefault);
      if (D(keeps).isZero() || !settings.courierAccountId) return;
      const label = `Delivery fee kept by the delivery company, ${order.orderNumber}`;
      await this.ledger.post(
        {
          type: EntryType.ENTRY,
          journalId: settings.cashJournal.id,
          date: today(),
          label,
          orderId,
          lines: [
            { accountId: settings.courierAccountId, label, debit: keeps },
            {
              accountId: settings.cashJournal.defaultAccountId,
              label,
              credit: keeps,
            },
          ],
        },
        actorId,
      );
    } catch (error) {
      this.logger.warn(
        `The delivery fee of order ${orderId}: ${String(error)}`,
      );
    }
  }

  async forOrder(orderId: string): Promise<InvoiceListItem[]> {
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        orderId,
        type: { in: [EntryType.INVOICE, EntryType.CREDIT_NOTE] },
      },
      orderBy: { createdAt: 'asc' },
      include: withLines,
    });
    return entries.map(toInvoiceItem);
  }

  /** Several orders' invoices in one query, by order id (oldest first in each). */
  async forOrders(
    orderIds: readonly string[],
  ): Promise<Map<string, InvoiceListItem[]>> {
    const byOrder = new Map<string, InvoiceListItem[]>();
    if (orderIds.length === 0) return byOrder;
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        orderId: { in: [...orderIds] },
        type: { in: [EntryType.INVOICE, EntryType.CREDIT_NOTE] },
      },
      orderBy: { createdAt: 'asc' },
      include: withLines,
    });
    for (const e of entries) {
      if (!e.orderId) continue;
      const list = byOrder.get(e.orderId) ?? [];
      list.push(toInvoiceItem(e));
      byOrder.set(e.orderId, list);
    }
    return byOrder;
  }

  /** A page of the invoice list: the database picks and orders the ids, then each is read whole. */
  async list(query: InvoiceListQuery): Promise<Page<InvoiceListItem>> {
    const { ids, nextCursor, hasMore } = await this.listing.page(query);
    const entries = await this.prisma.journalEntry.findMany({
      where: { id: { in: ids } },
      include: withLines,
    });
    const byId = new Map(entries.map((e) => [e.id, toInvoiceItem(e)]));
    return {
      items: ids.flatMap((id) => byId.get(id) ?? []),
      nextCursor,
      hasMore,
    };
  }

  counts(): Promise<InvoiceCounts> {
    return this.listing.counts();
  }

  /** One invoice or credit note (its page in the dashboard). */
  async one(id: string): Promise<InvoiceListItem> {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, type: { in: [EntryType.INVOICE, EntryType.CREDIT_NOTE] } },
      include: withLines,
    });
    if (!entry) throw new NotFoundException('Invoice not found');
    return toInvoiceItem(entry);
  }

  /** Payments and refunds (an order's, or one), oldest first, with what each settles. */
  async payments(
    where: { orderId: string } | { id: string },
  ): Promise<OrderPayment[]> {
    const settled = { select: { id: true, number: true } } as const;
    const entries = await this.prisma.journalEntry.findMany({
      where: { ...where, type: EntryType.PAYMENT, state: 'POSTED' },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      include: {
        journal: { select: { type: true } },
        lines: {
          include: {
            account: { select: { type: true } },
            asDebit: {
              include: { creditLine: { select: { entry: settled } } },
            },
            asCredit: {
              include: { debitLine: { select: { entry: settled } } },
            },
          },
        },
      },
    });
    return entries.map((e) => {
      const receivable = e.lines.filter(
        (l) => l.account.type === AccountType.RECEIVABLE,
      );
      const money = receivable.reduce(
        (s, l) => s.plus(l.credit).minus(l.debit),
        D(0),
      );
      const documents = new Map<string, string>();
      for (const l of receivable)
        for (const d of [
          ...l.asDebit.map((r) => r.creditLine.entry),
          ...l.asCredit.map((r) => r.debitLine.entry),
        ])
          documents.set(d.id, d.number ?? '');
      return {
        id: e.id,
        number: e.number ?? '',
        date: isoDay(e.date),
        type: money.lt(0) ? ('REFUND' as const) : ('PAYMENT' as const),
        method:
          e.journal.type === 'CASH' ? ('CASH' as const) : ('BANK' as const),
        amount: money.abs().toFixed(2),
        invoiceIds: [...documents.keys()],
        documents: [...documents.values()],
      };
    });
  }

  async depositInvoice(
    orderId: string,
    actorId: string,
    options: CreateInvoiceDto = {},
  ): Promise<InvoiceListItem> {
    const posted = await this.postWaitingDraft(
      orderId,
      InvoiceKind.DEPOSIT,
      actorId,
      options,
    );
    if (posted) return posted;
    const { date, dueDate } = invoiceDates(options);
    const { order, settings, rate } = await this.context(orderId);
    if (D(order.depositRequired).lte(0)) {
      throw new BadRequestException('This order has no deposit');
    }
    const { base, tax } = splitTaxIncluded(order.depositRequired, rate);
    const lines: NewLine[] = [
      {
        accountId: settings.receivableAccountId,
        label: `Deposit for ${order.orderNumber}`,
        debit: order.depositRequired,
        customerId: order.userId,
        dueDate,
      },
      {
        accountId: settings.depositAccountId,
        label: 'Deposit received in advance',
        credit: base,
      },
      ...(settings.salesTax && tax.gt(0)
        ? [
            {
              accountId: settings.salesTax.accountId,
              label: settings.salesTax.name,
              credit: tax,
              taxId: settings.salesTax.id,
            },
          ]
        : []),
    ];
    const { id } = await this.underOrderLock(
      orderId,
      InvoiceKind.DEPOSIT,
      (tx) =>
        this.write(
          options.draft === true,
          {
            type: EntryType.INVOICE,
            invoiceKind: InvoiceKind.DEPOSIT,
            journalId: settings.saleJournalId,
            date,
            label: `Deposit invoice for ${order.orderNumber}`,
            customerId: order.userId,
            orderId,
            currencyCode: order.currencyCode,
            exchangeRate: order.exchangeRate,
            lines,
          },
          actorId,
          tx,
        ),
    );
    return this.invoice(id);
  }

  /** Every line of the order (rush and delivery included), less the deposit already invoiced. */
  async finalInvoice(
    orderId: string,
    actorId: string,
    options: CreateInvoiceDto = {},
  ): Promise<InvoiceListItem> {
    const posted = await this.postWaitingDraft(
      orderId,
      InvoiceKind.FINAL,
      actorId,
      options,
    );
    if (posted) return posted;
    const { date, dueDate } = invoiceDates(options);
    const { order, settings, rate } = await this.context(orderId);
    const credits: NewLine[] = [];
    let taxTotal = D(0);
    const add = (accountId: string, label: string, gross: Amount) => {
      const { base, tax } = splitTaxIncluded(gross, rate);
      credits.push({ accountId, label, credit: base });
      taxTotal = taxTotal.plus(tax);
    };
    for (const item of order.items) {
      add(
        item.isCustom
          ? settings.customIncomeAccountId
          : settings.productIncomeAccountId,
        `${item.quantity} × ${item.name}`,
        item.lineTotal,
      );
    }
    for (const line of order.priceBreakdown as unknown as {
      kind: string;
      label: string;
      amount: string;
    }[]) {
      if (line.kind === 'rush-fee')
        add(settings.rushAccountId, line.label, line.amount);
      if (line.kind === 'delivery-fee')
        add(settings.deliveryAccountId, line.label, line.amount);
    }
    if (settings.salesTax && taxTotal.gt(0)) {
      credits.push({
        accountId: settings.salesTax.accountId,
        label: settings.salesTax.name,
        credit: taxTotal,
        taxId: settings.salesTax.id,
      });
    }

    // Read with the order locked: a credit note on the deposit at this moment either comes
    // first (then no deposit comes off) or waits for this invoice (then it is refused).
    const { id } = await this.underOrderLock(
      orderId,
      InvoiceKind.FINAL,
      async (tx) => {
        // The deposit already invoiced comes off what the customer still owes.
        const deposit = await tx.journalEntry.findFirst({
          where: {
            orderId,
            type: EntryType.INVOICE,
            invoiceKind: InvoiceKind.DEPOSIT,
            reversal: { is: null },
          },
          include: { lines: true },
        });
        if (deposit?.state === 'DRAFT')
          throw new ConflictException(
            'Post or discard the draft deposit invoice first',
          );
        const debits: NewLine[] = [];
        let owed = D(order.total);
        if (deposit) {
          for (const l of deposit.lines) {
            if (l.accountId === settings.receivableAccountId) continue;
            // Undo the deposit's liability (and its tax, which the full invoice now carries).
            debits.push({
              accountId: l.accountId,
              label: `Deposit ${deposit.number}`,
              debit: l.credit,
              taxId: l.taxId,
            });
            owed = owed.minus(l.credit);
          }
        }
        if (owed.gt(0)) {
          debits.unshift({
            accountId: settings.receivableAccountId,
            label: `Order ${order.orderNumber}`,
            debit: owed,
            customerId: order.userId,
            dueDate,
          });
        }
        return this.write(
          options.draft === true,
          {
            type: EntryType.INVOICE,
            invoiceKind: InvoiceKind.FINAL,
            journalId: settings.saleJournalId,
            date,
            label: `Invoice for ${order.orderNumber}`,
            customerId: order.userId,
            orderId,
            currencyCode: order.currencyCode,
            exchangeRate: order.exchangeRate,
            lines: [...debits, ...credits],
          },
          actorId,
          tx,
        );
      },
    );
    return this.invoice(id);
  }

  /** A payment for an invoice, in cash or by transfer, matched against what it still owes. */
  async recordPayment(
    dto: RecordPaymentDto,
    actorId: string,
  ): Promise<InvoiceListItem> {
    if (new Date(dto.date) > today()) {
      throw new BadRequestException('A payment cannot be dated in the future');
    }
    const settings = await this.prisma.accountingSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    const journalId =
      dto.method === 'CASH' ? settings.cashJournalId : settings.bankJournalId;
    const journal = await this.prisma.journal.findUniqueOrThrow({
      where: { id: journalId },
    });
    await this.prisma.$transaction(async (tx) => {
      await this.pay(tx, dto, actorId, {
        receivableAccountId: settings.receivableAccountId,
        journalId,
        moneyAccountId: journal.defaultAccountId,
      });
    });
    return this.invoice(dto.invoiceId);
  }

  /**
   * One payment (or refund) in the caller's transaction, matched against what is open: its
   * id, or null when the same form was already recorded.
   */
  private async pay(
    tx: Prisma.TransactionClient,
    dto: RecordPaymentDto,
    actorId: string,
    to: {
      receivableAccountId: string;
      journalId: string;
      moneyAccountId: string;
    },
  ): Promise<string | null> {
    // One payment per invoice at a time: two clicks (or the automatic cash payment and a
    // manual one) can never both match the same amount.
    await lock(tx, `invoice:${dto.invoiceId}`);
    // The same form sent twice (a double click, a retry) is one payment.
    if (!(await claimRequestKey(tx, dto.requestKey, 'payment'))) return null;
    const invoice = await tx.journalEntry.findUnique({
      where: { id: dto.invoiceId },
      include: withLines,
    });
    // A credit note's "payment" is the refund: the money goes back out to the customer.
    const refund = invoice?.type === EntryType.CREDIT_NOTE;
    if (!invoice || (invoice.type !== EntryType.INVOICE && !refund))
      throw new NotFoundException('Invoice not found');
    if (invoice.state !== 'POSTED')
      throw new ConflictException('Post the invoice before it is paid');
    const open = toInvoiceItem(invoice);
    if (D(dto.amount).gt(open.residual)) {
      throw new BadRequestException(
        refund
          ? `Only ${open.residual} is still to refund on ${invoice.number}`
          : `Only ${open.residual} is still owed on ${invoice.number}`,
      );
    }
    const money = {
      accountId: to.moneyAccountId,
      label: `${refund ? 'To' : 'From'} ${invoice.customer?.email ?? 'customer'}`,
    };
    const receivable = {
      accountId: to.receivableAccountId,
      label: `For ${invoice.number}`,
      customerId: invoice.customerId,
    };
    const payment = await this.ledger.post(
      {
        type: EntryType.PAYMENT,
        journalId: to.journalId,
        date: new Date(dto.date),
        label: `${refund ? 'Refund' : 'Payment'} for ${invoice.number}`,
        customerId: invoice.customerId,
        orderId: invoice.orderId,
        currencyCode: invoice.currencyCode,
        exchangeRate: invoice.exchangeRate,
        lines: refund
          ? [
              { ...receivable, debit: dto.amount },
              { ...money, credit: dto.amount },
            ]
          : [
              { ...money, debit: dto.amount },
              { ...receivable, credit: dto.amount },
            ],
      },
      actorId,
      tx,
    );
    if (refund) {
      await this.matchRefund(invoice, payment.id, to.receivableAccountId, tx);
    } else {
      await this.match(invoice, payment.id, to.receivableAccountId, tx);
    }
    return payment.id;
  }

  /**
   * Money received on an order, whatever it comes to: its open invoices are paid first, oldest
   * first, and anything above them is charged on top with an invoice of its own (a far
   * delivery, a tip), paid at once. All of it, or none. The payments it made (one receipt each),
   * or null: the same form was already recorded (its `requestKey`), so nothing was done.
   */
  async receive(
    orderId: string,
    dto: ReceiveMoneyDto,
    actorId: string,
  ): Promise<string[] | null> {
    const date = new Date(dto.date);
    if (Number.isNaN(date.getTime()) || date > today())
      throw new BadRequestException('A payment cannot be dated in the future');
    const { order, settings, rate } = await this.context(orderId);
    const journal = await this.prisma.journal.findUniqueOrThrow({
      where: {
        id:
          dto.method === 'CASH'
            ? settings.cashJournalId
            : settings.bankJournalId,
      },
    });
    const to = {
      receivableAccountId: settings.receivableAccountId,
      journalId: journal.id,
      moneyAccountId: journal.defaultAccountId,
    };
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `order:${orderId}`);
      if (!(await claimRequestKey(tx, dto.requestKey, 'receive'))) return null;
      const invoices = (
        await tx.journalEntry.findMany({
          where: { orderId, type: EntryType.INVOICE, state: 'POSTED' },
          orderBy: { createdAt: 'asc' },
          include: withLines,
        })
      ).map(toInvoiceItem);
      if (
        !invoices.some(
          (i) => i.invoiceKind === InvoiceKind.FINAL && !i.creditedBy,
        )
      )
        throw new ConflictException(
          'Post the invoice of the order first, then record what they paid',
        );
      let left = D(dto.amount);
      const made: string[] = [];
      const payment = async (invoiceId: string, amount: Prisma.Decimal) => {
        // No key of its own: always recorded.
        const id = await this.pay(
          tx,
          {
            invoiceId,
            amount: amount.toFixed(2),
            method: dto.method,
            date: dto.date,
          },
          actorId,
          to,
        );
        if (id) made.push(id);
      };
      for (const i of invoices) {
        const amount = Prisma.Decimal.min(left, i.residual);
        if (amount.lte(0)) continue;
        await payment(i.id, amount);
        left = left.minus(amount);
      }
      if (left.lte(0)) return made;
      if (!dto.extraFor)
        throw new BadRequestException(
          `That is ${left.toFixed(2)} more than they owe: say what the extra is for`,
        );
      const delivery = dto.extraFor === 'DELIVERY';
      const label =
        dto.extraLabel || (delivery ? 'Extra for the delivery' : 'Extra');
      const { base, tax } = splitTaxIncluded(left, rate);
      const extra = await this.ledger.post(
        {
          type: EntryType.INVOICE,
          invoiceKind: InvoiceKind.EXTRA,
          journalId: settings.saleJournalId,
          date,
          label,
          customerId: order.userId,
          orderId,
          currencyCode: order.currencyCode,
          exchangeRate: order.exchangeRate,
          lines: [
            {
              accountId: settings.receivableAccountId,
              label: `${label}, ${order.orderNumber}`,
              debit: left,
              customerId: order.userId,
              dueDate: date,
            },
            {
              accountId: delivery
                ? settings.deliveryAccountId
                : settings.productIncomeAccountId,
              label,
              credit: base,
            },
            ...(settings.salesTax && tax.gt(0)
              ? [
                  {
                    accountId: settings.salesTax.accountId,
                    label: settings.salesTax.name,
                    credit: tax,
                    taxId: settings.salesTax.id,
                  },
                ]
              : []),
          ],
        },
        actorId,
        tx,
      );
      await payment(extra.id, left);
      return made;
    });
  }

  /** What was charged on top of an order, and whether for its delivery. */
  async extrasOf(orderId: string): Promise<
    {
      id: string;
      number: string;
      label: string;
      amount: Prisma.Decimal;
      delivery: boolean;
    }[]
  > {
    const [entries, settings] = await Promise.all([
      this.prisma.journalEntry.findMany({
        where: {
          orderId,
          type: EntryType.INVOICE,
          invoiceKind: InvoiceKind.EXTRA,
          state: 'POSTED',
          reversal: { is: null },
        },
        orderBy: { createdAt: 'asc' },
        include: { lines: { include: { account: true } } },
      }),
      this.prisma.accountingSettings.findUniqueOrThrow({ where: { id: 1 } }),
    ]);
    return entries.map((e) => ({
      id: e.id,
      number: e.number ?? '',
      label: e.label,
      amount: e.lines
        .filter((l) => l.account.type === AccountType.RECEIVABLE)
        .reduce((s, l) => s.plus(l.debit), D(0)),
      delivery: e.lines.some((l) => l.accountId === settings.deliveryAccountId),
    }));
  }

  /**
   * An amount taken off an order's open invoices after they were posted (a discount, the rest
   * forgiven), newest first: a credit note for each, off the sales, matched with what is owed.
   */
  async discount(
    orderId: string,
    dto: GiveDiscountDto,
    actorId: string,
  ): Promise<void> {
    const date = new Date(dto.date);
    if (Number.isNaN(date.getTime()) || date > today())
      throw new BadRequestException('A discount cannot be dated in the future');
    const { order, settings, rate } = await this.context(orderId);
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `order:${orderId}`);
      if (!(await claimRequestKey(tx, dto.requestKey, 'discount'))) return;
      const rows = await tx.journalEntry.findMany({
        where: {
          orderId,
          type: EntryType.INVOICE,
          state: 'POSTED',
          reversal: { is: null },
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true },
      });
      // Their payments one at a time too: one being recorded now comes first or waits.
      for (const r of rows) await lock(tx, `invoice:${r.id}`);
      let left = D(dto.amount);
      for (const { id } of rows) {
        const invoice = await tx.journalEntry.findUniqueOrThrow({
          where: { id },
          include: withLines,
        });
        const off = Prisma.Decimal.min(left, toInvoiceItem(invoice).residual);
        if (off.lte(0)) continue;
        left = left.minus(off);
        const { base, tax } = splitTaxIncluded(off, rate);
        const income =
          invoice.lines.find(
            (l) => l.account.type === AccountType.INCOME && l.credit.gt(0),
          )?.accountId ?? settings.productIncomeAccountId;
        const note = await this.ledger.post(
          {
            type: EntryType.CREDIT_NOTE,
            invoiceKind: InvoiceKind.EXTRA,
            journalId: invoice.journalId,
            date,
            label: dto.reason,
            customerId: invoice.customerId,
            orderId,
            currencyCode: invoice.currencyCode,
            exchangeRate: invoice.exchangeRate,
            lines: [
              {
                accountId: settings.receivableAccountId,
                label: `Off ${invoice.number}, ${order.orderNumber}`,
                credit: off,
                customerId: invoice.customerId,
              },
              { accountId: income, label: dto.reason, debit: base },
              ...(settings.salesTax && tax.gt(0)
                ? [
                    {
                      accountId: settings.salesTax.accountId,
                      label: settings.salesTax.name,
                      debit: tax,
                      taxId: settings.salesTax.id,
                    },
                  ]
                : []),
            ],
          },
          actorId,
          tx,
        );
        await this.match(invoice, note.id, settings.receivableAccountId, tx);
      }
      if (left.gt(0))
        throw new BadRequestException(
          `Only ${D(dto.amount).minus(left).toFixed(2)} is still owed on this order`,
        );
    });
  }

  /**
   * An invoice reversed whole: what was taken off it before is put back, so only what was
   * really paid is owed back.
   */
  private async undoDiscounts(
    invoice: EntryRow,
    noteId: string,
    receivableAccountId: string,
    actorId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const credit = await tx.journalLine.findFirstOrThrow({
      where: {
        entryId: noteId,
        accountId: receivableAccountId,
        credit: { gt: 0 },
      },
    });
    for (const d of toInvoiceItem(invoice).discounts) {
      const given = await tx.journalEntry.findUniqueOrThrow({
        where: { id: d.id },
        include: { lines: true },
      });
      const label = `${given.number} put back: ${invoice.number} was credited`;
      const back = await this.ledger.post(
        {
          type: EntryType.ENTRY,
          journalId: given.journalId,
          date: today(),
          label,
          customerId: given.customerId,
          orderId: given.orderId,
          currencyCode: given.currencyCode,
          exchangeRate: given.exchangeRate,
          lines: given.lines.map((l) => ({
            accountId: l.accountId,
            label,
            debit: l.credit,
            credit: l.debit,
            customerId: l.customerId,
            taxId: l.taxId,
          })),
        },
        actorId,
        tx,
      );
      const debit = await tx.journalLine.findFirstOrThrow({
        where: {
          entryId: back.id,
          accountId: receivableAccountId,
          debit: { gt: 0 },
        },
      });
      await this.ledger.reconcile(debit.id, credit.id, tx);
    }
  }

  /** Reverses an invoice: the same lines the other way round, matched against it. */
  async creditNote(
    invoiceId: string,
    actorId: string,
  ): Promise<InvoiceListItem> {
    const invoice = await this.prisma.journalEntry.findUnique({
      where: { id: invoiceId },
      include: withLines,
    });
    if (!invoice || invoice.type !== EntryType.INVOICE)
      throw new NotFoundException('Invoice not found');
    if (invoice.state !== 'POSTED')
      throw new ConflictException(
        'A draft has no credit note: discard it instead',
      );
    if (invoice.reversal)
      throw new ConflictException('This invoice already has a credit note');
    const settings = await this.prisma.accountingSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    const id = await this.prisma.$transaction(async (tx) => {
      // The order's invoices one at a time: a final invoice being made now waits (or this).
      if (invoice.orderId) await lock(tx, `order:${invoice.orderId}`);
      // And this invoice's payments: one being recorded now is either done (and the credit
      // note covers what is left) or waits, and then sees nothing left to pay.
      await lock(tx, `invoice:${invoice.id}`);
      if (
        await tx.journalEntry.count({ where: { reversedEntryId: invoice.id } })
      )
        throw new ConflictException('This invoice already has a credit note');
      // The final invoice already took the deposit off what is owed: crediting the deposit
      // as well would take it off twice. Credit the final invoice first.
      if (invoice.invoiceKind === InvoiceKind.DEPOSIT && invoice.orderId) {
        const final = await tx.journalEntry.count({
          where: {
            orderId: invoice.orderId,
            type: EntryType.INVOICE,
            invoiceKind: InvoiceKind.FINAL,
            state: 'POSTED',
            reversal: null,
          },
        });
        if (final > 0)
          throw new ConflictException(
            'The final invoice already counts this deposit: give the final invoice a credit note first',
          );
      }
      const note = await this.ledger.post(
        {
          type: EntryType.CREDIT_NOTE,
          invoiceKind: invoice.invoiceKind,
          journalId: invoice.journalId,
          date: today(),
          label: `Credit note for ${invoice.number}`,
          customerId: invoice.customerId,
          orderId: invoice.orderId,
          currencyCode: invoice.currencyCode,
          exchangeRate: invoice.exchangeRate,
          reversedEntryId: invoice.id,
          lines: invoice.lines.map((l) => ({
            accountId: l.accountId,
            label: l.label,
            debit: l.credit,
            credit: l.debit,
            customerId: l.customerId,
            taxId: l.taxId,
            dueDate: l.dueDate,
          })),
        },
        actorId,
        tx,
      );
      await this.match(invoice, note.id, settings.receivableAccountId, tx);
      await this.undoDiscounts(
        await tx.journalEntry.findUniqueOrThrow({
          where: { id: invoice.id },
          include: withLines,
        }),
        note.id,
        settings.receivableAccountId,
        actorId,
        tx,
      );
      return note.id;
    });
    return this.invoice(id);
  }

  /** Posts a draft invoice: it gets its number and enters the books. */
  async post(id: string, actorId: string): Promise<InvoiceListItem> {
    const draft = await this.requireDraft(id);
    await this.prisma.$transaction(async (tx) => {
      if (draft.orderId) {
        await lock(tx, `order:${draft.orderId}`);
        const [order] = await tx.$queryRaw<{ status: OrderStatus }[]>`
          SELECT status FROM orders WHERE id = ${draft.orderId}::uuid FOR UPDATE`;
        if (order?.status === OrderStatus.CANCELLED)
          throw new ConflictException('A cancelled order is not invoiced');
        // The deposit is taken off the final invoice: it must be in the books first.
        if (draft.invoiceKind === InvoiceKind.FINAL) {
          const deposit = await tx.journalEntry.findFirst({
            where: {
              orderId: draft.orderId,
              type: EntryType.INVOICE,
              invoiceKind: InvoiceKind.DEPOSIT,
              state: 'DRAFT',
            },
            select: { id: true },
          });
          if (deposit)
            throw new ConflictException(
              'Post or discard the draft deposit invoice first',
            );
        }
      }
      await this.ledger.postDraft(id, actorId, tx);
    });
    return this.invoice(id);
  }

  /** Changes a draft's invoice and due dates. */
  async redate(id: string, dto: InvoiceDatesDto): Promise<InvoiceListItem> {
    await this.requireDraft(id);
    const { date, dueDate } = invoiceDates(dto);
    const settings = await this.prisma.accountingSettings.findUniqueOrThrow({
      where: { id: 1 },
    });
    await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.journalEntry.updateMany({
        where: { id, state: 'DRAFT' },
        data: { date },
      });
      if (count !== 1)
        throw new ConflictException('Only a draft invoice can change');
      await tx.journalLine.updateMany({
        where: { entryId: id, accountId: settings.receivableAccountId },
        data: { dueDate },
      });
    });
    return this.invoice(id);
  }

  /** Deletes a draft invoice (posted ones are reversed with a credit note instead). */
  async discard(id: string): Promise<void> {
    await this.requireDraft(id);
    const { count } = await this.prisma.journalEntry.deleteMany({
      where: { id, state: 'DRAFT' },
    });
    if (count !== 1)
      throw new ConflictException('Only a draft invoice can be discarded');
  }

  private async requireDraft(id: string) {
    const entry = await this.prisma.journalEntry.findFirst({
      where: { id, type: EntryType.INVOICE },
      select: { id: true, state: true, orderId: true, invoiceKind: true },
    });
    if (!entry) throw new NotFoundException('Invoice not found');
    if (entry.state !== 'DRAFT')
      throw new ConflictException(
        'This invoice is posted: it can only be reversed with a credit note',
      );
    return entry;
  }

  /**
   * Posting asked for an order whose invoice of this kind is waiting as a draft: that draft is
   * posted (with the dates given, if any) instead of a second one being made.
   */
  private async postWaitingDraft(
    orderId: string,
    kind: InvoiceKind,
    actorId: string,
    options: CreateInvoiceDto,
  ): Promise<InvoiceListItem | null> {
    if (options.draft) return null;
    const draft = await this.prisma.journalEntry.findFirst({
      where: {
        orderId,
        type: EntryType.INVOICE,
        invoiceKind: kind,
        state: 'DRAFT',
      },
      select: { id: true },
    });
    if (!draft) return null;
    if (options.date || options.dueDate) {
      const current = await this.invoice(draft.id);
      await this.redate(draft.id, {
        date: options.date ?? current.date,
        dueDate:
          options.dueDate ?? options.date ?? current.dueDate ?? current.date,
      });
    }
    return this.post(draft.id, actorId);
  }

  /** Writes the invoice as a draft, or posts it. */
  private async write(
    draft: boolean,
    entry: Parameters<Ledger['post']>[0],
    actorId: string,
    tx: Prisma.TransactionClient,
  ): Promise<{ id: string }> {
    if (draft) return { id: await this.ledger.draft(entry, tx) };
    return this.ledger.post(entry, actorId, tx);
  }

  private async invoice(id: string): Promise<InvoiceListItem> {
    return toInvoiceItem(
      await this.prisma.journalEntry.findUniqueOrThrow({
        where: { id },
        include: withLines,
      }),
    );
  }

  /** Matches the invoice's open receivable with the new entry's receivable credit. */
  private async match(
    invoice: EntryRow,
    entryId: string,
    receivableAccountId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const credit = await tx.journalLine.findFirstOrThrow({
      where: { entryId, accountId: receivableAccountId, credit: { gt: 0 } },
    });
    for (const debit of invoice.lines.filter(
      (l) => l.accountId === receivableAccountId && l.debit.gt(0),
    )) {
      await this.ledger.reconcile(debit.id, credit.id, tx);
    }
  }

  /** Matches a credit note's open receivable credit with the refund's receivable debit. */
  private async matchRefund(
    note: EntryRow,
    refundId: string,
    receivableAccountId: string,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const debit = await tx.journalLine.findFirstOrThrow({
      where: {
        entryId: refundId,
        accountId: receivableAccountId,
        debit: { gt: 0 },
      },
    });
    for (const credit of note.lines.filter(
      (l) => l.accountId === receivableAccountId && l.credit.gt(0),
    )) {
      await this.ledger.reconcile(debit.id, credit.id, tx);
    }
  }

  /**
   * Checks the order has no invoice of this kind yet and posts one, holding the order's lock
   * for the whole transaction: two requests at once (a double click, or the automatic invoice
   * and the button) can never both post.
   */
  private underOrderLock<T>(
    orderId: string,
    kind: InvoiceKind,
    post: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return this.prisma.$transaction(async (tx) => {
      await lock(tx, `order:${orderId}`);
      // Checked again with the order's row locked: a cancellation a moment ago wins over the
      // invoice, and one arriving now waits until the invoice is posted.
      const [order] = await tx.$queryRaw<{ status: OrderStatus }[]>`
        SELECT status FROM orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      if (order?.status === OrderStatus.CANCELLED) {
        throw new ConflictException('A cancelled order is not invoiced');
      }
      await this.refuseIfInvoiced(orderId, kind, tx);
      return post(tx);
    });
  }

  private async refuseIfInvoiced(
    orderId: string,
    kind: InvoiceKind,
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    const existing = await tx.journalEntry.findFirst({
      where: {
        orderId,
        type: EntryType.INVOICE,
        invoiceKind: kind,
        reversal: { is: null },
      },
      select: { number: true },
    });
    if (existing) {
      const which = kind === InvoiceKind.DEPOSIT ? 'deposit' : 'final';
      throw new ConflictException(
        existing.number
          ? `This order already has its ${which} invoice (${existing.number})`
          : `This order already has a draft ${which} invoice: post or discard it`,
      );
    }
  }

  private async context(orderId: string) {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { items: true },
    });
    if (!order) throw new NotFoundException('Order not found');
    if (order.status === OrderStatus.CANCELLED) {
      throw new ConflictException('A cancelled order is not invoiced');
    }
    const settings = await this.prisma.accountingSettings.findUniqueOrThrow({
      where: { id: 1 },
      include: { salesTax: true },
    });
    return { order, settings, rate: settings.salesTax?.ratePercent ?? null };
  }
}

/** The invoice as listed: its total, what is still owed and its payment state. */
function toInvoiceItem(e: EntryRow): InvoiceListItem {
  const receivable = e.lines.filter(
    (l) => l.account.type === AccountType.RECEIVABLE,
  );
  const isInvoice = e.type === EntryType.INVOICE;
  const total = receivable.reduce(
    (s, l) => s.plus(isInvoice ? l.debit : l.credit),
    D(0),
  );
  const matched = receivable.reduce(
    (s, l) =>
      s.plus(
        (isInvoice ? l.asDebit : l.asCredit).reduce(
          (m, r) => m.plus(r.amount),
          D(0),
        ),
      ),
    D(0),
  );
  const residual = total.minus(matched);
  const counterparts = receivable.flatMap((l) =>
    l.asDebit.map((r) => r.creditLine.entry.type),
  );
  const byCreditNoteOnly =
    counterparts.length > 0 &&
    counterparts.every((t) => t === EntryType.CREDIT_NOTE);
  return {
    id: e.id,
    number: e.number ?? '',
    type: e.type,
    invoiceKind: e.invoiceKind,
    state: e.state,
    date: isoDay(e.date),
    dueDate: (() => {
      const due = receivable
        .map((l) => l.dueDate)
        .filter((d): d is Date => d !== null)
        .sort((a, b) => a.getTime() - b.getTime())[0];
      return due ? isoDay(due) : null;
    })(),
    customer: e.customer,
    orderId: e.orderId,
    orderNumber: e.order?.orderNumber ?? null,
    total: total.toFixed(2),
    residual: residual.toFixed(2),
    creditedBy: e.reversal?.number ?? null,
    discounts: isInvoice
      ? receivable.flatMap((l) =>
          l.asDebit.flatMap(({ amount, creditLine: { entry: n } }) =>
            n.type === EntryType.CREDIT_NOTE && n.reversedEntryId === null
              ? [
                  {
                    id: n.id,
                    number: n.number ?? '',
                    label: n.label,
                    amount: amount.toFixed(2),
                  },
                ]
              : [],
          ),
        )
      : [],
    isDiscount: !isInvoice && e.reversedEntryId === null,
    paymentState: isInvoice
      ? paymentState(total, residual, byCreditNoteOnly)
      : residual.gt(0)
        ? 'partial'
        : 'paid',
    currencyCode: e.currencyCode,
  };
}
