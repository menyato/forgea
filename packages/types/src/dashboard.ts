import type { ChosenOption, PrintFile, SizeCm } from './catalog.js';
import type { ClientFilament } from './client-filament.js';
import type {
  CustomRequestStatus,
  OrderStatus,
  PaymentMethod,
  QuotationStatus,
  Role,
} from './generated/prisma/enums.js';
import type { Money } from './lists.js';
import type { PriceLine } from './custom-requests.js';
import type { DesignSummary } from './text-studio.js';

/** What the studio decided the courier does with an order's money (PUT /orders/:id/courier). */
export interface OrderCourier {
  choice: import('./generated/prisma/enums.js').OrderCollect;
  /** With AMOUNT only. */
  amount: Money | null;
  /** Still to be paid on the order. */
  unpaid: Money;
  /** What the courier collects ("0.00": nothing). */
  collect: Money;
  /** COLLECT: there is money to take; PAID: it is paid; LATER: they pay the studio otherwise. */
  state: 'COLLECT' | 'PAID' | 'LATER';
  /** The order's delivery fee. */
  fee: Money;
  /** Whether the delivery company keeps it: the order's own choice (null: the default). */
  keepsFee: boolean | null;
  keepsByDefault: boolean;
  /** The studio delivers it itself. */
  selfDelivery: boolean;
  /** What the delivery company keeps, and what it hands to the studio. */
  keeps: Money;
  toStudio: Money;
}

/** GET /orders/:id — everything staff need to prepare, deliver and get paid for an order. */
export interface StaffOrder {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  /** The steps staff may take from here (the shared status flow). */
  nextStatuses: OrderStatus[];
  paymentMethod: PaymentMethod;
  customer: { name: string; email: string; phone: string };
  delivery: boolean;
  rush: boolean;
  city: string | null;
  addressLine: string | null;
  deliveryNotes: string | null;
  items: {
    id: string;
    name: string;
    quantity: number;
    unitPrice: Money;
    lineTotal: Money;
    isCustom: boolean;
    options: ChosenOption[];
    /** The product's page, when it was bought from the catalog. */
    productSlug: string | null;
    /** A personalised piece: what to print, with its print files (one STL per colour). */
    design:
      (DesignSummary & { itemId: string; files: { colour: string }[] }) | null;
    /** The product's 3MF print project can be downloaded (a catalog product with one). */
    printProject: boolean;
    /** Its product's sliced print files, each downloadable from the order. */
    printFiles: { id: string; name: string }[];
    /** Its text and logos as ordered (the model with them downloads as one 3MF). */
    slots: import('./text-studio.js').SlotSummary[];
    /** Its own light panel as ordered: its print project downloads (estimated grams and time). */
    light:
      | (import('./light.js').LightSummary & {
          grams: string;
          printHours: string;
          /** The product's print it is printed instead of. */
          replaces: string | null;
        })
      | null;
  }[];
  /** The labelled lines the customer saw (subtotal, rush fee, discounts, delivery…). */
  priceBreakdown: { label: string; amount: Money }[];
  total: Money;
  depositRequired: Money;
  depositPaid: boolean;
  currencyCode: string;
  exchangeRate: string;
  totalInCurrency: string;
  depositInCurrency: string;
  /** Oldest first, with who made each change. */
  history: {
    status: OrderStatus;
    changedAt: string;
    note: string | null;
    changedBy: string | null;
  }[];
  /**
   * Its invoices and credit notes (deposit, final), with what is still owed. Null for someone
   * without permission to see invoices: the API leaves them out.
   */
  invoices: import('./crm.js').InvoiceListItem[] | null;
  /** What the courier collects, and what of it the delivery company keeps. */
  courier: OrderCourier;
  /** How far its printing is. */
  prints: import('./order-status.js').PrintProgress;
  /** When the order came from accepting a custom request's quote. */
  customRequestNumber: string | null;
  createdAt: string;
}

/** One admin-set exchange rate in a currency's history (newest first). */
export interface ExchangeRateEntry {
  rate: string;
  effectiveFrom: string;
  setBy: string | null;
}

/** GET /users — accounts, for the team page. */
export interface UserListItem {
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  role: Role;
  /** How they sign in. Team accounts only ever have "google". */
  signIn: ('google' | 'password')[];
  /** A team member whose access was switched off. */
  disabled: boolean;
  createdAt: string;
}

/** A custom request as its customer sees it ("My requests"). */
export interface CustomRequestView {
  requestNumber: string;
  status: CustomRequestStatus;
  /** A quote nobody answered in time: it can't be accepted any more. */
  expired: boolean;
  title: string;
  description: string;
  quantity: number;
  material: { id: string; code: string; name: string } | null;
  colour: string | null;
  /** The attached file's object key, and whether it is a 3D model or a photo. */
  file: { key: string; kind: 'model' | 'image' } | null;
  /** The studio's design for it (3D model or image), once a designer has added one. */
  design: { key: string; kind: 'model' | 'image' } | null;
  /** The instant range (USD, all units) computed from an attached STL. */
  estimate: { low: Money; high: Money } | null;
  quote: {
    price: Money;
    note: string | null;
    quotedAt: string;
    expiresAt: string;
  } | null;
  /** The quotation that is its quote: answered on its own page. */
  quotationNumber: string | null;
  /** The order made by accepting the quote. */
  orderNumber: string | null;
  /** The colours of their 3MF they said they send themselves, and how much of each to send. */
  clientFilament: ClientFilament[];
  history: {
    status: CustomRequestStatus;
    changedAt: string;
    note: string | null;
  }[];
  createdAt: string;
}

/** The same request in the dashboard, with who asked. */
export interface StaffCustomRequest extends CustomRequestView {
  id: string;
  customer: { name: string | null; email: string; phone: string | null };
  /**
   * What one piece takes, from the file that prices the quote and that the order prints: the
   * studio's design when it is a 3MF, else the customer's 3MF; null for other files.
   */
  printFigures: {
    source: 'design' | 'customer';
    /** The slicer's own grams and time; false: estimated from the model's volume. */
    sliced: boolean;
    grams: string;
    printHours: string;
    /** `client`: the customer said they send it themselves. */
    colours: { colour: string; hex: string; grams: string; client?: true }[];
  } | null;
  /** The price the owner kept for its quotation; only to `pricing.manage` (it shows costs). */
  pricing: KeptRequestPrice | null;
}

/**
 * POST /custom-requests/:id/price (`pricing.manage`): the request priced by the shop's rules from
 * `printFigures`, for all its pieces, with the owner's lines switched off and costs added.
 */
/**
 * Anything priced, line by line, as the one engine works it out (`quoteWith` in
 * @forgea/pricing): a product being edited, a custom request, a quotation line. Costs show
 * only to `pricing.manage`.
 */
export interface PriceBreakdown {
  pieces: number;
  /** In `PRICE_LINES` order, each at its full amount; `on` false: left out. */
  lines: { key: PriceLine; amount: Money; on: boolean }[];
  /** The piece's own extra parts (a product's extra costs and what it is made of). */
  extra: Money;
  /** Costs the owner added (a request's, for all its pieces). */
  added: { label: string; amount: Money }[];
  /** What it costs: the lines on (but profit), extra parts and added costs. */
  subtotal: Money;
  /** What it earns; at the owner's own price, what is left at it (negative: a loss). */
  profit: Money;
  profitRule: { kind: 'PERCENT' | 'FIXED'; value: string };
  /** One piece (the owner's own price, else the shop's, at its price step), and all of them. */
  unitPrice: Money;
  price: Money;
  /** What the rules work out to a piece, whatever the owner's own price. */
  calculatedUnitPrice: Money;
  ownPrice: boolean;
}

export interface RequestPrice extends PriceBreakdown {
  source: 'design' | 'customer';
  sliced: boolean;
}

/** The owner's changes to the shop's price of one request (`RequestPriceDto`). */
export interface RequestPriceAdjustments {
  off: PriceLine[];
  added: { label: string; amount: Money }[];
  /** This quote's own profit rule; null: the shop's. */
  profit: { kind: 'PERCENT' | 'FIXED'; value: string } | null;
  /** The owner's own price for one piece; null: the one worked out. */
  ownUnitPrice: Money | null;
  /**
   * The file's colours the client sends themselves (not charged); kept before 2026-12-12:
   * absent, none.
   */
  clientColours?: string[];
}

/**
 * A request's price as the owner kept it (`PUT /custom-requests/:id/pricing`, `pricing.manage`):
 * a quotation line made from `fileKey` starts at its `unitPrice`, and the quotation shows its cost
 * and the profit left at the price quoted.
 */
export interface KeptRequestPrice extends RequestPrice {
  adjustments: RequestPriceAdjustments;
  /** The file it was priced from. */
  fileKey: string;
  keptAt: string;
  /** Who kept it (name, else email). */
  keptBy: string;
}

export interface CustomRequestListItem {
  id: string;
  requestNumber: string;
  status: CustomRequestStatus;
  expired: boolean;
  title: string;
  customerEmail: string;
  quotedPrice: Money | null;
  hasFile: boolean;
  createdAt: string;
}

/** POST /custom-requests/estimate — the instant range shown before a request is sent. */
export interface RequestEstimate {
  /** The range shown to the customer, around `price`. */
  low: Money;
  high: Money;
  /**
   * The price the shop's own calculation gives (the same as a product with these grams, time and
   * filaments): the middle of the range, and the quote when sliced files are quoted at once.
   */
  price: Money;
  /** A sliced 3MF: the slicer's own grams and time (not estimated from the volume). */
  exact: boolean;
  grams: string;
  printHours: string;
  material: { code: string; name: string };
  /** A 3MF's colours (none for an STL), those the customer sends themselves marked `client`. */
  colours: PrintFile['colours'];
  /** The model's measurements as its file says (cm); null when they can't be read. */
  size: SizeCm | null;
}

/**
 * A filament colour on the shop's shelf (GET /custom-requests/colours), for the request form:
 * its material's code, the reel's name and look; never how much is left or what it cost.
 */
export interface ShelfColour {
  material: string;
  colour: string;
  hex: string | null;
}

/**
 * A record connected to the one on screen (its lead, quotation, order, custom request, or the
 * customer), for the dashboard's "Related" links. A customer is named by email: people without
 * an account (leads, quotations sent to an address) are customers too.
 */
/**
 * GET /orders/:id/production: what an order takes to make. Filament and time are estimated
 * from its products (their sliced files, sizes and the options bought), as stock is; `taken`
 * is what stock really gave it. `money` (estimated with today's pricing) only for those who
 * see the books, and only when every line can be costed.
 */
export interface OrderProduction {
  lines: {
    itemId: string;
    name: string;
    quantity: number;
    /** For the whole line; null when it can't be estimated. */
    grams: string | null;
    printHours: string | null;
    /** `client`: the client sends it, so stock never takes it. */
    colours: { colour: string; grams: string; client?: true }[];
    cost: Money | null;
    /**
     * True: no product estimates it, so these are what its finished print runs really took
     * (grams by reel, hours, recorded cost). False: estimated from its product.
     */
    measured: boolean;
  }[];
  grams: string;
  printHours: string;
  /** Filament taken from stock for it (less what was returned), per reel. */
  taken: { material: string; colour: string; grams: number }[];
  /**
   * What its products need, per filament, against what the shelf holds now: `onShelf` null
   * when no reel of that material and colour is on the shelf; `short` when it holds less.
   */
  shelf: {
    material: string;
    colour: string;
    needed: number;
    onShelf: number | null;
    short: boolean;
  }[];
  money: {
    /** The lines' total without tax. */
    revenue: Money;
    cost: Money;
    profit: Money;
    marginPercent: string | null;
  } | null;
}

export interface RelatedRecord {
  kind: 'lead' | 'quotation' | 'order' | 'request' | 'customer';
  /** The record's id; for a customer, their email address. */
  id: string;
  label: string;
}

/**
 * A customer as the dashboard lists them: a person known by their email address, with an
 * account or without one (someone who sent the website form, or was sent a quotation).
 */
export interface CustomerListItem {
  /** Their email address (a customer without an account has no other id). */
  id: string;
  email: string;
  name: string | null;
  phone: string | null;
  /** Null: no account (yet). */
  account: {
    id: string;
    /** How they sign in; empty for an account the studio made (a quotation confirmed for them). */
    signIn: ('password' | 'Google')[];
    confirmed: boolean;
    since: string;
  } | null;
  orders: number;
  /** USD, orders not cancelled. */
  spent: Money;
  quotations: number;
  requests: number;
  leads: number;
  lastActivity: string;
  /** When they last used the site signed in (null: never, or no account). */
  lastSeen: string | null;
}

export interface CustomerList {
  items: CustomerListItem[];
  nextCursor: string | null;
  /** Everyone matching the search and filter. */
  total: number;
  /** Carts of visitors who never signed in (no address to know them by), with something in them. */
  guestCarts: number;
}

/** One customer: everything they did with the studio, newest first. */
export interface CustomerDetail extends CustomerListItem {
  history: {
    orders: {
      id: string;
      number: string;
      status: OrderStatus;
      total: Money;
      createdAt: string;
    }[];
    quotations: {
      id: string;
      number: string;
      status: QuotationStatus;
      total: Money;
      createdAt: string;
    }[];
    requests: {
      id: string;
      number: string;
      title: string;
      status: CustomRequestStatus;
      createdAt: string;
    }[];
    leads: {
      id: string;
      name: string;
      stage: string;
      state: 'open' | 'won' | 'lost';
      createdAt: string;
    }[];
  };
  /** What is in their cart now (signed in), if anything. */
  cart: { lines: number; updatedAt: string } | null;
  /** Their sign-ins, newest first (the last 10): when, on what, and whether still signed in. */
  signIns: {
    startedAt: string;
    lastSeen: string;
    /** e.g. "Chrome on Windows", "Safari on iPhone". */
    device: string;
    ipAddress: string | null;
    active: boolean;
  }[];
}

/** The dashboard Overview's customer numbers. */
export interface CustomerSummary {
  accounts: number;
  newThisWeek: number;
  seenThisWeek: number;
  /** People known only by email (the website form, a quotation sent to them). */
  withoutAccount: number;
  /** Visitors with something in a cart who never signed in. */
  guestCarts: number;
}

/** One backup on the server: the database and every uploaded file, encrypted, in one file. */
export interface BackupItem {
  file: string;
  createdAt: string;
  sizeBytes: number;
  /** The nightly one, one made with "Back up now", or the one made just before a restore. */
  kind: 'nightly' | 'manual' | 'before-restore';
}

/** Something the server did with backups, and how it went. */
export interface BackupEvent {
  action: 'backup' | 'restore' | 'delete';
  file: string;
  ok: boolean;
  message: string;
  /** Who asked (their email), "nightly", or "server" (by hand on the server). */
  by: string;
  at: string;
}

export interface BackupRunning {
  action: BackupEvent['action'];
  file: string;
  since: string;
}

/** The dashboard's Backups page. */
export type BackupsView =
  | { configured: false }
  | {
      configured: true;
      /** The server's disk (shared by both environments and their backups). */
      disk: { totalBytes: number; freeBytes: number; backupsBytes: number };
      /** How many backups are kept; older ones are deleted after each new one. */
      keep: number;
      /** Newest first. */
      items: BackupItem[];
      running: BackupRunning | null;
      /** The latest results, newest first. */
      last: BackupEvent[];
      /** Requests waiting for the server (it picks them up within seconds). */
      pending: number;
    };

/** What deleting one record does, shown before it is deleted. */
export interface DeletionImpact {
  id: string;
  /** The record as its list names it ("PLA Red", "Twist lamp"). */
  name: string;
  /** History that keeps it: while any is here it can't be deleted. */
  blockedBy: DeletionUse[];
  /** What goes with it (its sizes, colours, cart lines…). */
  removes: DeletionUse[];
  /** What stays but stops pointing at it (a colour no longer "printed from" this reel). */
  unlinks: DeletionUse[];
  /** What to do instead when it can't be deleted. */
  instead: string | null;
  deletable: boolean;
}

export interface DeletionUse {
  count: number;
  /** "order lines", "products". */
  what: string;
}

/** GET /orders/:id/removal: what removing a test order takes away, and what stops it. */
export interface OrderRemovalPreview {
  orderNumber: string;
  lines: number;
  printRuns: number;
  stockMovements: number;
  pieces: number;
  /** Its invoices, credit notes and the payments matched to them ("INV/2026/00002"). */
  documents: string[];
  /** The quotation or custom request it was made from: removed with it ("quotation Q-2026-0006"). */
  madeFrom: string[];
  /** Why it can't be removed; empty when it can. */
  blockedBy: string[];
}
