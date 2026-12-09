import type {
  PartMovementKind,
  PaymentMethod,
  ShareBase,
  ShareReason,
} from './generated/prisma/enums.js';
import type { Money } from './lists.js';

/** Why someone gets a share, in words. */
export const SHARE_REASONS: Record<ShareReason, string> = {
  SALE: 'Brought the customer',
  WORK: 'Made it',
  DESIGN: 'Designed it',
  DELIVERY: 'Delivered it',
  OTHER: 'Something else',
};

/** What a share's percentage is of, in words. */
export const SHARE_BASES: Record<ShareBase, string> = {
  GOODS: 'the goods, without delivery',
  DELIVERY: 'the delivery',
  ALL: 'everything the customer pays',
  PROFIT: 'the profit',
};

/** GET /people — who works with the studio, with what they got of orders. */
export interface PersonView {
  id: string;
  name: string;
  role: string;
  phone: string | null;
  note: string;
  /** Suggested when they are given a share. */
  percent: string | null;
  base: ShareBase | null;
  active: boolean;
  orders: number;
  earned: Money;
  paid: Money;
  owed: Money;
}

export interface ShareView {
  id: string;
  person: { id: string; name: string };
  order: { id: string; orderNumber: string; customer: string };
  reason: ShareReason;
  amount: Money;
  percent: string | null;
  base: ShareBase | null;
  note: string;
  createdAt: string;
  /** The entry it was paid with; null: still owed. */
  paid: { entryId: string; number: string; date: string } | null;
}

/** GET /people/:id */
export interface PersonDetail extends PersonView {
  shares: ShareView[];
}

export interface OrderCostView {
  id: string;
  label: string;
  amount: Money;
  onInvoice: boolean;
  /** How it was paid: booked, taken from the parts, or neither (only counted). */
  entry: { id: string; number: string } | null;
  part: { id: string; name: string; quantity: string } | null;
}

/** GET /orders/:id/money — everything that came in and went out of one order. */
/** POST /orders/:id/receive: what was recorded, to print and to say. */
export interface MoneyReceived {
  /** A receipt per payment made (the invoice, then anything charged on top); none: a repeat. */
  receipts: string[];
  /** The order's invoice, to print; null: none yet. */
  invoiceId: string | null;
  /** Where the invoice was emailed; null: not emailed. */
  emailedTo: string | null;
}

export interface OrderMoney {
  orderId: string;
  orderNumber: string;
  cancelled: boolean;
  /** How the customer said they pay: what receiving money starts at. */
  paymentMethod: PaymentMethod;
  /** Where the invoice is emailed when money is received; null: no address. */
  customerEmail: string | null;
  /** The order's total and what was charged on top of it. */
  total: Money;
  extras: { id: string; number: string; label: string; amount: Money }[];
  /** Taken off after the invoice was posted. */
  discounts: { id: string; number: string; label: string; amount: Money }[];
  received: Money;
  owed: Money;
  /** Open posted invoices' total: what a payment settles first. */
  openInvoices: Money;
  invoiced: boolean;
  costs: OrderCostView[];
  /** What the delivery company keeps. */
  keeps: Money;
  shares: ShareView[];
  /** What making it costs, estimated; null: unknown, or not the caller's to see. */
  making: Money | null;
  /** The charges less the costs, the company's part and the shares; then less making it. */
  left: Money;
  profit: Money | null;
  /** What each base comes to, for a percentage. */
  bases: Record<ShareBase, Money | null>;
  people: {
    id: string;
    name: string;
    percent: string | null;
    base: ShareBase | null;
  }[];
  parts: {
    id: string;
    name: string;
    unit: string;
    unitCost: string;
    onHand: string;
  }[];
}

/** GET /parts */
export interface PartView {
  id: string;
  name: string;
  unit: string;
  unitCost: string;
  onHand: string;
  lowStock: string | null;
  needsRestock: boolean;
  note: string;
  active: boolean;
  /** Products made with it. */
  usedIn: { id: string; name: string; quantity: string }[];
}

export interface PartMovementView {
  id: string;
  kind: PartMovementKind;
  quantity: string;
  unitCost: string;
  note: string;
  order: { id: string; orderNumber: string } | null;
  by: string | null;
  createdAt: string;
}

/** GET /parts/:id */
export interface PartDetail extends PartView {
  movements: PartMovementView[];
}

/** A part or product one unit of an order line is made of (OrderItem.includes). */
export interface OrderedPart {
  partId: string | null;
  name: string;
  unit: string;
  quantity: string;
}

/** What one piece of a product is made of, in the dashboard. */
export interface ProductComponentView {
  partId: string | null;
  componentId: string | null;
  name: string;
  unit: string;
  quantity: string;
  /** What one of it costs, USD. */
  unitCost: string;
}

/** GET /products/components — what a product may be made of. */
export interface ComponentChoices {
  parts: { id: string; name: string; unit: string; unitCost: string }[];
  products: { id: string; name: string; unitCost: string }[];
}
