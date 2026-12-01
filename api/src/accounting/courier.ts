import type { InvoiceListItem, OrderCourier } from '@forgea/types';
import { Prisma } from '../generated/prisma/client.js';
import { OrderCollect, PaymentMethod } from '../generated/prisma/enums.js';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

/** What an order's delivery money is worked out from. */
export interface CourierOrder {
  paymentMethod: PaymentMethod;
  delivery: boolean;
  total: Prisma.Decimal;
  deliveryFee: Prisma.Decimal;
  collect: OrderCollect;
  collectAmount: Prisma.Decimal | null;
  courierKeepsFee: boolean | null;
  selfDelivery: boolean;
}

/**
 * What the customer has paid on an order: its invoices' settled part (credited ones aside, and
 * what was charged on top of the order).
 */
export function paidOn(invoices: readonly InvoiceListItem[]): Prisma.Decimal {
  return invoices
    .filter(
      (i) =>
        i.type === 'INVOICE' &&
        i.state === 'POSTED' &&
        i.invoiceKind !== 'EXTRA' &&
        !i.creditedBy,
    )
    .reduce((s, i) => s.plus(D(i.total).minus(i.residual)), D(0));
}

/**
 * What the courier collects, as the studio decided on the order (never more than is still
 * unpaid), and what of it the delivery company keeps. The one rule for the order's page, its
 * papers and the money recorded when it is delivered.
 */
export function courierMoney(
  o: CourierOrder,
  paid: Prisma.Decimal,
  keepsByDefault: boolean,
): OrderCourier {
  const unpaid = Prisma.Decimal.max(0, o.total.minus(paid));
  const asked =
    o.collect === OrderCollect.AMOUNT
      ? (o.collectAmount ?? D(0))
      : o.collect === OrderCollect.AUTO && o.paymentMethod === PaymentMethod.COD
        ? unpaid
        : D(0);
  const collects = Prisma.Decimal.min(asked, unpaid);
  const keepsFee = o.courierKeepsFee ?? keepsByDefault;
  const keeps =
    o.delivery && keepsFee && !o.selfDelivery ? o.deliveryFee : D(0);
  return {
    choice: o.collect,
    amount: o.collectAmount?.toFixed(2) ?? null,
    unpaid: unpaid.toFixed(2),
    collect: collects.toFixed(2),
    state: collects.gt(0)
      ? 'COLLECT'
      : unpaid.isZero() || o.collect === OrderCollect.PAID
        ? 'PAID'
        : 'LATER',
    fee: o.delivery ? o.deliveryFee.toFixed(2) : '0.00',
    keepsFee: o.courierKeepsFee,
    keepsByDefault,
    selfDelivery: o.selfDelivery,
    keeps: keeps.toFixed(2),
    toStudio: Prisma.Decimal.max(0, collects.minus(keeps)).toFixed(2),
  };
}
