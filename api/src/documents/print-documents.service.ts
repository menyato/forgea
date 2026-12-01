import { Injectable, NotFoundException } from '@nestjs/common';
import type {
  InvoiceListItem,
  Printable,
  PrintDelivery,
  PrintInvoice,
  PrintParty,
  PrintReceipt,
} from '@forgea/types';
import { courierMoney, paidOn } from '../accounting/courier.js';
import { Invoicing } from '../accounting/invoicing.service.js';
import { studioDay } from '../common/studio-day.js';
import { Prisma } from '../generated/prisma/client.js';
import { AccountType, InvoiceKind } from '../generated/prisma/enums.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { DocumentSettingsService } from './document-settings.service.js';
import {
  DocumentsRepository,
  type PrintEntryRow,
  type PrintOrderRow,
} from './documents.repository.js';
import { printLine } from './line-details.js';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

/**
 * Documents ready to print, read from the books and the order: nothing here changes anything.
 * An invoice's money is always its posted entry's; its lines are the order's as bought.
 */
@Injectable()
export class PrintDocuments {
  constructor(
    private readonly documents: DocumentsRepository,
    private readonly settings: DocumentSettingsService,
    private readonly store: StoreSettingsService,
    private readonly invoicing: Invoicing,
  ) {}

  async invoice(id: string): Promise<Printable<PrintInvoice>> {
    const entry = await this.documents.invoice(id);
    if (!entry) throw new NotFoundException('Invoice not found');
    return this.printable(invoiceOf(entry, await this.invoicing.one(id)));
  }

  async proforma(orderId: string): Promise<Printable<PrintInvoice>> {
    const o = await this.order(orderId);
    const paid = paidOn(await this.invoicing.forOrder(orderId));
    const balance = Prisma.Decimal.max(0, o.total.minus(paid));
    return this.printable({
      type: 'PROFORMA',
      number: null,
      date: studioDay(),
      dueDate: null,
      orderNumber: o.orderNumber,
      credits: null,
      paymentMethod: o.paymentMethod,
      customer: partyOf(o),
      lines: o.items.map(printLine),
      extras: o.costs.map((c) => c.label),
      charges: chargesOf(o),
      deposit: null,
      taxes: [],
      total: o.total.toFixed(2),
      discount: '0.00',
      paid: paid.toFixed(2),
      balance: balance.toFixed(2),
      currency: currencyOf(o, o.total),
    });
  }

  async receipt(id: string): Promise<Printable<PrintReceipt>> {
    const entry = await this.documents.payment(id);
    if (!entry) throw new NotFoundException('Receipt not found');
    const own = (await this.invoicing.payments({ id }))[0];
    if (!own) throw new NotFoundException('Receipt not found');
    const settled = await Promise.all(
      own.invoiceIds.map((i) => this.invoicing.one(i)),
    );
    return this.printable({
      type: own.type,
      number: own.number,
      date: own.date,
      method: own.method,
      amount: own.amount,
      customer: entry.order
        ? partyOf(entry.order)
        : {
            name: entry.customer?.name ?? entry.customer?.email ?? '',
            email: entry.customer?.email ?? null,
            phone: entry.customer?.phone ?? null,
            address: null,
          },
      orderNumber: entry.order?.orderNumber ?? null,
      documents: own.documents,
      balance: settled.reduce((s, i) => s.plus(i.residual), D(0)).toFixed(2),
    });
  }

  async delivery(orderId: string): Promise<Printable<PrintDelivery>> {
    const o = await this.order(orderId);
    const [invoices, rules] = await Promise.all([
      this.invoicing.forOrder(orderId),
      this.store.orderRules(),
    ]);
    const courier = courierMoney(o, paidOn(invoices), rules.courierKeepsFee);
    const collect = D(courier.collect);
    const currency = currencyOf(o, collect);
    return this.printable({
      orderNumber: o.orderNumber,
      date: studioDay(),
      orderedOn: studioDay(o.createdAt),
      customer: partyOf(o),
      delivery: o.delivery,
      rush: o.rush,
      notes: o.deliveryNotes,
      paymentMethod: o.paymentMethod,
      lines: o.items.map(printLine),
      charges: chargesOf(o),
      total: o.total.toFixed(2),
      pieces: o.items.reduce((n, i) => n + i.quantity, 0),
      collect: courier.collect,
      collectState: courier.state,
      keeps: courier.keeps,
      toStudio: courier.toStudio,
      collectInCurrency:
        currency && collect.gt(0)
          ? { code: currency.code, amount: currency.total }
          : null,
    });
  }

  private async order(id: string): Promise<PrintOrderRow> {
    const order = await this.documents.order(id);
    if (!order) throw new NotFoundException('Order not found');
    return order;
  }

  private async printable<T>(document: T): Promise<Printable<T>> {
    const [settings, store] = await Promise.all([
      this.settings.get(),
      this.store.get(),
    ]);
    return {
      settings,
      store: {
        phone: store.whatsappPhone,
        transferPhone: store.transferPhone,
        transferInstructions: store.transferInstructions,
      },
      document,
    };
  }
}

function partyOf(o: PrintOrderRow): PrintParty {
  return {
    name: o.customerName,
    email: o.user.email,
    phone: o.phone,
    address: o.delivery
      ? [o.addressLine, o.city].filter(Boolean).join(', ') || null
      : null,
  };
}

/** Rush and delivery, as the customer saw them (discounts are in the lines' own totals). */
function chargesOf(o: PrintOrderRow): { label: string; amount: string }[] {
  const lines = o.priceBreakdown as unknown as {
    kind: string;
    label: string;
    amount: string;
  }[];
  return lines
    .filter((l) => l.kind === 'rush-fee' || l.kind === 'delivery-fee')
    .map((l) => ({ label: l.label, amount: D(l.amount).toFixed(2) }));
}

/** An amount in the order's currency, at its own rate (null: it is paid in dollars). */
function currencyOf(o: PrintOrderRow, amount: Prisma.Decimal) {
  if (o.currencyCode === 'USD') return null;
  return {
    code: o.currencyCode,
    rate: o.exchangeRate.toString(),
    // The order's own rounded total when it is the whole order.
    total: amount.eq(o.total)
      ? o.totalInCurrency.toString()
      : amount.times(o.exchangeRate).toDecimalPlaces(2).toString(),
  };
}

/** A posted (or draft) invoice or credit note: its entry's money, its order's lines. */
function invoiceOf(e: PrintEntryRow, item: InvoiceListItem): PrintInvoice {
  const credit = e.type === 'CREDIT_NOTE';
  const kind = e.invoiceKind ?? InvoiceKind.FINAL;
  const rest = e.lines.filter((l) => l.account.type !== AccountType.RECEIVABLE);
  // An invoice's income and tax are credits (a credit note turns them round); a final
  // invoice's deposit comes off on the other side.
  const added = rest.map((l) => ({
    l,
    amount: credit ? l.debit.minus(l.credit) : l.credit.minus(l.debit),
  }));
  const taken = added.filter((a) => a.amount.lt(0));
  const taxes = new Map<string, Prisma.Decimal>();
  for (const { l, amount } of added)
    if (l.tax)
      taxes.set(l.tax.name, (taxes.get(l.tax.name) ?? D(0)).plus(amount));
  const o = e.order;
  const total = D(item.total);
  const gross = added
    .filter((a) => a.amount.gt(0))
    .reduce((s, a) => s.plus(a.amount), D(0));
  const deposit = taken.reduce((s, a) => s.minus(a.amount), D(0));
  const off = item.discounts.reduce((s, d) => s.plus(d.amount), D(0));
  // The order's own lines, when the entry is for all of it; else the entry's.
  const whole = kind === InvoiceKind.FINAL && o !== null && gross.eq(o.total);
  return {
    type: credit
      ? 'CREDIT_NOTE'
      : kind === InvoiceKind.EXTRA
        ? InvoiceKind.FINAL
        : kind,
    number: e.number,
    date: item.date,
    dueDate: credit ? null : item.dueDate,
    orderNumber: o?.orderNumber ?? null,
    credits: e.reversedEntry?.number ?? null,
    paymentMethod: o?.paymentMethod ?? null,
    customer: o
      ? partyOf(o)
      : {
          name: e.customer?.name ?? e.customer?.email ?? '',
          email: e.customer?.email ?? null,
          phone: e.customer?.phone ?? null,
          address: null,
        },
    lines: whole
      ? o.items.map(printLine)
      : [
          {
            name:
              kind === InvoiceKind.DEPOSIT
                ? `Deposit for order ${o?.orderNumber ?? ''}`.trim()
                : e.label,
            details: [],
            includes: [],
            quantity: 1,
            unitPrice: gross.toFixed(2),
            total: gross.toFixed(2),
          },
        ],
    // Shown, not charged: what it took besides, when the studio wants it seen.
    extras: whole ? o.costs.map((c) => c.label) : [],
    charges: whole ? chargesOf(o) : [],
    deposit: deposit.gt(0)
      ? {
          number:
            /(\S+\/\S+)$/.exec(taken[0]!.l.label)?.[1] ?? taken[0]!.l.label,
          amount: deposit.toFixed(2),
        }
      : null,
    taxes: [...taxes]
      .filter(([, amount]) => amount.gt(0))
      .map(([name, amount]) => ({ name, amount: amount.toFixed(2) })),
    total: total.toFixed(2),
    discount: off.toFixed(2),
    paid: total.minus(item.residual).minus(off).toFixed(2),
    balance: item.residual,
    currency: o ? currencyOf(o, total) : null,
  };
}
