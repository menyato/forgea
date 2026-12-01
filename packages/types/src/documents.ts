import type { InvoiceKind, PaymentMethod } from './generated/prisma/enums.js';
import type { Money } from './lists.js';

/** The forms the studio prints (Dashboard → Printed forms). */
export const DOCUMENT_KINDS = [
  'INVOICE',
  'RECEIPT',
  'DELIVERY',
  'LABEL',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export const DOCUMENT_KIND_LABELS: Readonly<Record<DocumentKind, string>> = {
  INVOICE: 'Invoice',
  RECEIPT: 'Receipt',
  DELIVERY: 'Delivery note',
  LABEL: 'Parcel label',
};

/** Paper sizes, mm (a roll's length is only where the page is cut). */
export const PAPERS = {
  A4: { label: 'A4', width: 210, height: 297, margin: 14 },
  A5: { label: 'A5', width: 148, height: 210, margin: 10 },
  A6: { label: 'A6', width: 105, height: 148, margin: 7 },
  LABEL: { label: 'Label 100 × 150 mm', width: 100, height: 150, margin: 6 },
  ROLL: { label: 'Receipt roll 80 mm', width: 80, height: 200, margin: 5 },
} as const;
export type Paper = keyof typeof PAPERS;
export const PAPER_KEYS = Object.keys(PAPERS) as Paper[];

export const DOCUMENT_LOGOS = ['full', 'compact', 'mark', 'none'] as const;
export type DocumentLogo = (typeof DOCUMENT_LOGOS)[number];
export const DOCUMENT_HEADERS = ['BAND', 'LINE', 'PLAIN'] as const;
export type DocumentHeader = (typeof DOCUMENT_HEADERS)[number];
export const DOCUMENT_ALIGNS = ['left', 'center', 'right'] as const;
export type DocumentAlign = (typeof DOCUMENT_ALIGNS)[number];

export const DOCUMENT_LIMITS = {
  minLogoMm: 12,
  maxLogoMm: 90,
  minTextPercent: 75,
  maxTextPercent: 140,
  maxLabel: 120,
  maxText: 2000,
  maxLine: 200,
} as const;

/** Every word a form prints, with the standard one; the owner may change each. */
export const DOCUMENT_WORDS = {
  INVOICE: {
    includes: 'Includes',
    title: 'Invoice',
    depositTitle: 'Deposit invoice',
    creditTitle: 'Credit note',
    proformaTitle: 'Proforma invoice',
    draft: 'Draft',
    billTo: 'Billed to',
    deliverTo: 'Deliver to',
    number: 'Number',
    date: 'Date',
    due: 'Due',
    order: 'Order',
    credits: 'Credits',
    payment: 'Payment',
    item: 'Item',
    quantity: 'Qty',
    unitPrice: 'Unit price',
    amount: 'Amount',
    subtotal: 'Items',
    deposit: 'Deposit',
    tax: 'Includes',
    total: 'Total',
    discount: 'Discount',
    paid: 'Paid',
    balance: 'Amount due',
    toRefund: 'To refund',
    paidStamp: 'Paid',
    payTo: 'Pay by transfer to',
    signature: 'Signature',
  },
  RECEIPT: {
    title: 'Receipt',
    refundTitle: 'Refund receipt',
    receivedFrom: 'Received from',
    refundedTo: 'Refunded to',
    amount: 'Amount',
    inWords: 'In words',
    method: 'Paid by',
    cash: 'Cash',
    transfer: 'Money transfer',
    for: 'For',
    number: 'Number',
    date: 'Date',
    order: 'Order',
    balance: 'Still due',
    signature: 'Received by',
  },
  DELIVERY: {
    title: 'Delivery note',
    deliverTo: 'Deliver to',
    pickup: 'Pickup from Forgea Lab',
    order: 'Order',
    date: 'Date',
    ordered: 'Ordered',
    payment: 'Payment',
    item: 'Item',
    quantity: 'Qty',
    amount: 'Amount',
    packed: 'Packed',
    pieces: 'Pieces',
    collect: 'Collect on delivery',
    nothingToCollect: 'Paid: nothing to collect',
    payLater: 'Nothing to collect: paid to us by transfer',
    keeps: 'The delivery company keeps',
    toStudio: 'To hand to Forgea',
    notes: 'Delivery notes',
    rush: 'Rush',
    preparedBy: 'Prepared by',
    receivedBy: 'Received by',
    signature: 'Signature and date',
  },
  LABEL: {
    deliverTo: 'To',
    from: 'From',
    pickup: 'Pickup',
    order: 'Order',
    pieces: 'Pieces',
    collect: 'Collect',
    nothingToCollect: 'Paid: nothing to collect',
    payLater: 'Nothing to collect',
    keeps: 'Delivery keeps',
    toStudio: 'To Forgea',
    notes: 'Notes',
    rush: 'Rush',
    handle: 'Handle with care',
  },
} as const satisfies Record<DocumentKind, Record<string, string>>;

/** What each form may show or leave out, and whether it starts shown. */
export const DOCUMENT_PARTS = {
  INVOICE: {
    intro: ['Words above the items', true],
    email: ["The customer's email", true],
    phone: ["The customer's phone", true],
    address: ["The customer's address", true],
    due: ['The due date', true],
    payment: ['How they pay', true],
    details: ["Each item's choices (colours, names, logos)", true],
    includes: ['What each item includes (screws, parts)', true],
    unitPrice: ['Unit prices', true],
    tax: ['The tax included', true],
    currency: ['The total in the currency they pay in', true],
    stamp: ['A “Paid” stamp once paid', true],
    payTo: ['Where to send the money (while something is due)', true],
    signature: ['A line to sign', false],
    footer: ['Words at the bottom', true],
  },
  RECEIPT: {
    intro: ['Words above the amount', false],
    email: ["The customer's email", false],
    phone: ["The customer's phone", true],
    inWords: ['The amount in words', true],
    order: ['The order it is for', true],
    balance: ['What is still due', true],
    signature: ['A line to sign', true],
    footer: ['Words at the bottom', true],
  },
  DELIVERY: {
    intro: ['Words above the items', true],
    email: ["The customer's email", false],
    phone: ["The customer's phone", true],
    payment: ['How they pay', true],
    details: ["Each item's choices (colours, names, logos)", true],
    prices: ['Prices', false],
    packed: ['A box to tick for each item', true],
    collect: ['What the courier collects', true],
    share: ['What the delivery company keeps of it', true],
    notes: ["The customer's delivery notes", true],
    signature: ['Lines to sign', true],
    footer: ['Words at the bottom', true],
  },
  LABEL: {
    from: ['Who it comes from', true],
    phone: ["The customer's phone", true],
    pieces: ['How many pieces', true],
    items: ['What is inside', true],
    collect: ['What the courier collects', true],
    share: ['What the delivery company keeps of it', true],
    notes: ["The customer's delivery notes", true],
    handle: ['“Handle with care”', true],
    footer: ['Words at the bottom', false],
  },
} as const satisfies Record<
  DocumentKind,
  Record<string, readonly [string, boolean]>
>;

export type DocumentWord<K extends DocumentKind> =
  keyof (typeof DOCUMENT_WORDS)[K] & string;
export type DocumentPart<K extends DocumentKind> =
  keyof (typeof DOCUMENT_PARTS)[K] & string;

export interface DocumentForm<K extends DocumentKind = DocumentKind> {
  paper: Paper;
  intro: string;
  footer: string;
  /** Only the words the owner changed. */
  words: Partial<Record<DocumentWord<K>, string>>;
  /** Only the parts the owner switched. */
  parts: Partial<Record<DocumentPart<K>, boolean>>;
}

export interface DocumentSettings {
  business: {
    name: string;
    /** Under the name (what the studio does). */
    tagline: string;
    address: string;
    /** Empty: the shop's WhatsApp number. */
    phone: string;
    email: string;
    website: string;
    /** e.g. "VAT 123456-601". */
    taxNumber: string;
  };
  look: {
    logo: DocumentLogo;
    logoWidthMm: number;
    logoAlign: DocumentAlign;
    header: DocumentHeader;
    /** #rrggbb; null: the brand's own accent. */
    accent: string | null;
    textPercent: number;
  };
  forms: { [K in DocumentKind]: DocumentForm<K> };
}

const form = (paper: Paper, intro: string, footer: string) => ({
  paper,
  intro,
  footer,
  words: {},
  parts: {},
});

/** The forms until the owner changes them. */
export const DOCUMENT_DEFAULTS: DocumentSettings = {
  business: {
    name: 'Forgea Lab',
    tagline: '3D printing & design',
    address: 'Lebanon',
    phone: '',
    email: 'hello@forgea-lab.com',
    website: 'forgea-lab.com',
    taxNumber: '',
  },
  look: {
    logo: 'full',
    logoWidthMm: 54,
    logoAlign: 'left',
    header: 'BAND',
    accent: null,
    textPercent: 100,
  },
  forms: {
    INVOICE: form(
      'A4',
      '',
      'Thank you for choosing Forgea. Every piece is printed to order in our studio; if anything is not right, message us and we will fix it.',
    ),
    RECEIPT: form('A5', '', 'Thank you. Please keep this receipt.'),
    DELIVERY: form(
      'A4',
      'Please check the parcel with the courier before signing.',
      'Something missing or damaged? Message us within 48 hours with a photo.',
    ),
    LABEL: form('A6', '', ''),
  },
};

const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
const oneOf = <T extends string>(
  v: unknown,
  all: readonly T[],
  fallback: T,
): T => (all.includes(v as T) ? (v as T) : fallback);
const within = (v: unknown, min: number, max: number, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v)
    ? Math.min(max, Math.max(min, v))
    : fallback;
const textOf = (v: unknown, max: number, fallback: string) =>
  typeof v === 'string' ? v.trim().slice(0, max) : fallback;

/**
 * Whole settings from what is stored (or sent): anything missing or unknown takes the standard
 * value, so a form saved before something new was added still prints.
 */
export function documentSettings(stored: unknown): DocumentSettings {
  const s = record(stored);
  const D = DOCUMENT_DEFAULTS;
  const L = DOCUMENT_LIMITS;
  const business = record(s['business']);
  const look = record(s['look']);
  const forms = record(s['forms']);
  const line = (k: keyof DocumentSettings['business']) =>
    textOf(business[k], k === 'address' ? L.maxText : L.maxLine, D.business[k]);
  const accent = look['accent'];
  const formOf = <K extends DocumentKind>(kind: K): DocumentForm<K> => {
    const f = record(forms[kind]);
    const words = record(f['words']);
    const parts = record(f['parts']);
    const standard: Record<string, string> = DOCUMENT_WORDS[kind];
    const known: Record<string, readonly [string, boolean]> =
      DOCUMENT_PARTS[kind];
    return {
      paper: oneOf(f['paper'], PAPER_KEYS, D.forms[kind].paper),
      intro: textOf(f['intro'], L.maxText, D.forms[kind].intro),
      footer: textOf(f['footer'], L.maxText, D.forms[kind].footer),
      words: Object.fromEntries(
        Object.keys(standard).flatMap((k) => {
          const v = textOf(words[k], L.maxLabel, '');
          return v && v !== standard[k] ? [[k, v]] : [];
        }),
      ) as DocumentForm<K>['words'],
      parts: Object.fromEntries(
        Object.keys(known).flatMap((k) =>
          typeof parts[k] === 'boolean' && parts[k] !== known[k]![1]
            ? [[k, parts[k]]]
            : [],
        ),
      ) as DocumentForm<K>['parts'],
    };
  };
  return {
    business: {
      name: line('name'),
      tagline: line('tagline'),
      address: line('address'),
      phone: line('phone'),
      email: line('email'),
      website: line('website'),
      taxNumber: line('taxNumber'),
    },
    look: {
      logo: oneOf(look['logo'], DOCUMENT_LOGOS, D.look.logo),
      logoWidthMm: within(
        look['logoWidthMm'],
        L.minLogoMm,
        L.maxLogoMm,
        D.look.logoWidthMm,
      ),
      logoAlign: oneOf(look['logoAlign'], DOCUMENT_ALIGNS, D.look.logoAlign),
      header: oneOf(look['header'], DOCUMENT_HEADERS, D.look.header),
      accent:
        typeof accent === 'string' && /^#[0-9a-f]{6}$/i.test(accent)
          ? accent.toLowerCase()
          : null,
      textPercent: within(
        look['textPercent'],
        L.minTextPercent,
        L.maxTextPercent,
        D.look.textPercent,
      ),
    },
    forms: {
      INVOICE: formOf('INVOICE'),
      RECEIPT: formOf('RECEIPT'),
      DELIVERY: formOf('DELIVERY'),
      LABEL: formOf('LABEL'),
    },
  };
}

/** A form's word: the owner's, else the standard one. */
export const documentWord = <K extends DocumentKind>(
  settings: DocumentSettings,
  kind: K,
  word: DocumentWord<K>,
): string => {
  const own: Partial<Record<string, string>> = settings.forms[kind].words;
  const standard: Record<string, string> = DOCUMENT_WORDS[kind];
  return own[word] ?? standard[word] ?? '';
};

/** Whether a form shows a part. */
export const documentShows = <K extends DocumentKind>(
  settings: DocumentSettings,
  kind: K,
  part: DocumentPart<K>,
): boolean => {
  const own: Partial<Record<string, boolean>> = settings.forms[kind].parts;
  const standard: Record<string, readonly [string, boolean]> =
    DOCUMENT_PARTS[kind];
  return own[part] ?? standard[part]?.[1] ?? false;
};

export interface PrintParty {
  name: string;
  email: string | null;
  phone: string | null;
  /** Where it is delivered; null: picked up. */
  address: string | null;
}

export interface PrintLine {
  name: string;
  /** Its choices, personalisation and logos, in words. */
  details: string[];
  /** What it is put together with ("4 × M3 screw"). */
  includes: string[];
  quantity: number;
  unitPrice: Money;
  total: Money;
}

/** An invoice, credit note, draft or proforma (an order before its invoice), ready to print. */
export interface PrintInvoice {
  type: 'DEPOSIT' | 'FINAL' | 'CREDIT_NOTE' | 'PROFORMA';
  /** Null: a draft or a proforma. */
  number: string | null;
  date: string;
  dueDate: string | null;
  orderNumber: string | null;
  /** A credit note: the invoice it reverses. */
  credits: string | null;
  paymentMethod: PaymentMethod | null;
  customer: PrintParty;
  lines: PrintLine[];
  /** What it took besides, shown and not charged. */
  extras: string[];
  /** Delivery, rush: after the items. */
  charges: { label: string; amount: Money }[];
  /** The deposit already invoiced, taken off. */
  deposit: { number: string; amount: Money } | null;
  taxes: { name: string; amount: Money }[];
  total: Money;
  /** Taken off after it was posted. */
  discount: Money;
  paid: Money;
  balance: Money;
  /** When the customer pays in another currency. */
  currency: { code: string; rate: string; total: string } | null;
}

/** Money received or given back, ready to print. */
export interface PrintReceipt {
  type: 'PAYMENT' | 'REFUND';
  number: string;
  date: string;
  method: 'CASH' | 'BANK';
  amount: Money;
  customer: PrintParty;
  orderNumber: string | null;
  /** The invoices (or credit notes) it settles. */
  documents: string[];
  /** What is still owed on them. */
  balance: Money;
}

/** What goes with an order when it leaves: the delivery note and the parcel's label. */
export interface PrintDelivery {
  orderNumber: string;
  date: string;
  orderedOn: string;
  customer: PrintParty;
  delivery: boolean;
  rush: boolean;
  notes: string | null;
  paymentMethod: PaymentMethod;
  lines: PrintLine[];
  charges: { label: string; amount: Money }[];
  total: Money;
  pieces: number;
  /** What the courier collects, as the studio decided on the order ("0.00": nothing). */
  collect: Money;
  /** PAID: nothing more to pay; LATER: what is due is paid to the studio, not the courier. */
  collectState: 'COLLECT' | 'PAID' | 'LATER';
  /** Of what is collected: the delivery company's fee it keeps, and what comes to the studio. */
  keeps: Money;
  toStudio: Money;
  /** The same in the currency they pay in. */
  collectInCurrency: { code: string; amount: string } | null;
}

/** GET /documents/…: a document with the forms' settings and the shop's numbers. */
export interface Printable<T> {
  settings: DocumentSettings;
  /** The shop's WhatsApp number and where transfers go, for forms that show them. */
  store: {
    phone: string;
    transferPhone: string;
    transferInstructions: string | null;
  };
  document: T;
}

/** GET /accounting/orders/:id/payments: the money taken and given back on an order. */
export interface OrderPayment {
  id: string;
  number: string;
  date: string;
  type: PrintReceipt['type'];
  method: PrintReceipt['method'];
  amount: Money;
  invoiceIds: string[];
  documents: string[];
}

const ONES = (
  'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen ' +
  'fifteen sixteen seventeen eighteen nineteen'
).split(' ');
const TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(
  ' ',
);

function inWords(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100)
    return TENS[Math.floor(n / 10)]! + (n % 10 ? `-${ONES[n % 10]!}` : '');
  for (const [size, name] of [
    [1_000_000, 'million'],
    [1_000, 'thousand'],
    [100, 'hundred'],
  ] as const)
    if (n >= size) {
      const rest = n % size;
      return `${inWords(Math.floor(n / size))} ${name}${rest ? ` ${inWords(rest)}` : ''}`;
    }
  return '';
}

/** "125.50" → "One hundred twenty-five US dollars and fifty cents". */
export function dollarsInWords(amount: Money): string {
  const [whole = '0', cents = '00'] = amount.replace('-', '').split('.');
  const [d, c] = [Number(whole), Number(cents.padEnd(2, '0').slice(0, 2))];
  const said = `${inWords(d)} US dollar${d === 1 ? '' : 's'}${
    c ? ` and ${inWords(c)} cent${c === 1 ? '' : 's'}` : ''
  }`;
  return said.charAt(0).toUpperCase() + said.slice(1);
}
