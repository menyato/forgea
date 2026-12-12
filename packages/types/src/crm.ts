import type {
  ActivityKind,
  EntryType,
  InvoiceKind,
  LeadSource,
  PaymentMethod,
  QuotationStatus,
} from './generated/prisma/enums.js';
import type { PrintFile } from './catalog.js';
import type { ClientFilament } from './client-filament.js';
import type { Money } from './lists.js';

// CRM (Phase 11) ------------------------------------------------------------

export interface LeadStageView {
  id: string;
  name: string;
  sortOrder: number;
  isWon: boolean;
  /** Leads move here when one of their quotations is sent. */
  isQuoted: boolean;
  defaultProbability: number;
  active: boolean;
}

export interface LostReasonView {
  id: string;
  name: string;
  active: boolean;
}

/** Open, won (in the won stage, closed) or lost (closed with a reason). */
export type LeadState = 'open' | 'won' | 'lost';

export interface LeadListItem {
  id: string;
  /** Nobody in the team has opened it yet. */
  isNew: boolean;
  name: string;
  email: string;
  phone: string | null;
  /** First 200 characters; the full message is on the lead's page. */
  messagePreview: string;
  source: LeadSource;
  stage: { id: string; name: string; isWon: boolean };
  state: LeadState;
  probability: number;
  expectedRevenue: Money | null;
  /** Expected revenue × probability. */
  proratedRevenue: Money | null;
  deadline: string | null;
  assignedTo: { id: string; email: string; name: string | null } | null;
  /** The earliest follow-up not done yet. */
  nextActivity: { kind: ActivityKind; summary: string; dueAt: string } | null;
  /**
   * What the team must decide, e.g. after the customer declined a quotation (lost, or keep it
   * open). Null when nothing waits on them.
   */
  decisionNeeded: string | null;
  createdAt: string;
}

export interface LeadDetail extends LeadListItem {
  message: string;
  budgetRange: string | null;
  hasReferenceImage: boolean;
  customer: { id: string; email: string; name: string | null } | null;
  customRequestNumber: string | null;
  lostReason: string | null;
  closedAt: string | null;
  activities: {
    id: string;
    kind: ActivityKind;
    summary: string;
    dueAt: string;
    doneAt: string | null;
    assignedTo: string | null;
  }[];
  /** The lead's log, oldest first: notes and what happened. */
  notes: {
    id: string;
    body: string;
    author: string | null;
    createdAt: string;
  }[];
  quotations: {
    id: string;
    number: string;
    status: QuotationStatus;
    total: Money;
  }[];
}

// Sales -------------------------------------------------------------------

/** How often a product (and each of its variants) was quoted: GET /quotations/for-product/:id. */
export interface ProductQuotations {
  /** Quotations with a line of this product, by where they stand. */
  counts: QuotationTally;
  /** The same per variant, in the product's order; `null` id: lines with no variant chosen. */
  variants: { sizeId: string | null; label: string; counts: QuotationTally }[];
  /** The latest ones (up to 10), newest first. */
  recent: {
    id: string;
    number: string;
    status: QuotationStatus;
    customer: string;
    /** The variants it quotes, by name. */
    variants: string[];
    total: Money;
    createdAt: string;
    /** Answering a custom request: its number. */
    requestNumber: string | null;
  }[];
}

/** Quotations counted by where they stand: sent (answered or not), accepted, declined… */
export interface QuotationTally {
  /** Every one written (cancelled ones too). */
  written: number;
  draft: number;
  sent: number;
  accepted: number;
  declined: number;
  cancelled: number;
}

export interface QuotationLineView {
  id: string;
  productId: string | null;
  /** The product's variant (size) it quotes, and its name ("All silver"); null: none chosen. */
  productSizeId: string | null;
  variant: string | null;
  description: string;
  quantity: number;
  unitPrice: Money;
  discountPercent: string;
  /** quantity × unit price, less the discount. */
  lineTotal: Money;
  isCustom: boolean;
  /** The printed size in cm, e.g. { x: "12.5", y: "8", z: "4.2" }, or null when not given. */
  size: { x: string; y: string; z: string } | null;
  /** Made from a 3MF (team views only; customers never get it). */
  printFile: PrintFile | null;
  /** The filament the client sends us for this line, colour by colour (none: we give it all). */
  clientFilament: ClientFilament[];
  /**
   * The line's 3D model: its uploaded file, else its product's model (null: neither). Browsers
   * load only its compressed copy (`ModelViewer`), never the file itself.
   */
  model: string | null;
}

/** POST /quotations/print-file: a 3MF read for a quotation line. */
export interface QuotationPrintFileView {
  printFile: PrintFile;
  /** The file's size, cm. */
  size: { x: string; y: string; z: string };
  /** What one piece sells at in the shop's pricing (the team may change it on the line). */
  unitPrice: Money;
  /** The materials it can print in, the chosen one first. */
  materials: { id: string; code: string; name: string }[];
}

export interface QuotationListItem {
  id: string;
  number: string;
  status: QuotationStatus;
  /** `id` is null while they have no account: the quotation reaches them by email. */
  customer: { id: string | null; email: string; name: string | null };
  total: Money;
  validUntil: string;
  expired: boolean;
  /** Its sales order, once confirmed (kept when both are cancelled). */
  orderId: string | null;
  orderNumber: string | null;
  createdAt: string;
}

export interface QuotationDetail extends QuotationListItem {
  /** When it last changed: accepting sends it back, so an edit since then is noticed. */
  version: string;
  leadId: string | null;
  /** The custom request it answers. */
  customRequestId: string | null;
  note: string | null;
  customerName: string;
  phone: string;
  paymentMethod: PaymentMethod;
  delivery: boolean;
  city: string | null;
  addressLine: string | null;
  lines: QuotationLineView[];
  history: {
    status: QuotationStatus;
    changedAt: string;
    note: string | null;
  }[];
}

/** A lead's or a custom request's quotations, and the customer's others (linked to nothing). */
export interface LinkedQuotations {
  linked: QuotationListItem[];
  others: QuotationListItem[];
}

/** What a quotation may be linked to: one of its customer's leads or custom requests. */
export interface QuotationLinkChoice {
  leadId: string | null;
  customRequestId: string | null;
  label: string;
}

// Accounting --------------------------------------------------------------

export type PaymentState = 'not_paid' | 'partial' | 'paid' | 'reversed';

export interface InvoiceListItem {
  id: string;
  number: string;
  type: EntryType;
  invoiceKind: InvoiceKind | null;
  /** Draft: no number yet, outside the books, its dates still editable. */
  state: 'DRAFT' | 'POSTED';
  /** The invoice date (the accounting date). */
  date: string;
  /** When the customer should have paid it. */
  dueDate: string | null;
  customer: { id: string; email: string; name: string | null } | null;
  orderId: string | null;
  orderNumber: string | null;
  total: Money;
  /** What is still owed on it. */
  residual: Money;
  paymentState: PaymentState;
  /** On an invoice: the number of the credit note that reversed it. */
  creditedBy: string | null;
  /** On an invoice: what was taken off it after it was posted. */
  discounts: { id: string; number: string; label: string; amount: Money }[];
  /** On a credit note: it takes an amount off, reversing no invoice. */
  isDiscount: boolean;
  currencyCode: string;
}

/** The invoice list's filters, counted over every invoice, and what customers still owe. */
export interface InvoiceCounts {
  draft: number;
  unpaid: number;
  paid: number;
  credit: number;
  owed: Money;
}

export interface JournalEntryView {
  id: string;
  number: string;
  type: EntryType;
  journal: { code: string; name: string };
  date: string;
  label: string;
  customer: { id: string; email: string } | null;
  orderNumber: string | null;
  currencyCode: string;
  exchangeRate: string;
  reversedEntryNumber: string | null;
  lines: {
    account: { code: string; name: string };
    label: string;
    debit: Money;
    credit: Money;
  }[];
}

export interface AccountView {
  id: string;
  code: string;
  name: string;
  type: string;
  active: boolean;
  /** Debit − credit of posted lines. */
  balance: Money;
}

export interface ReportLine {
  code: string;
  name: string;
  amount: Money;
}

export interface ProfitAndLoss {
  from: string;
  to: string;
  income: ReportLine[];
  expenses: ReportLine[];
  totalIncome: Money;
  totalExpenses: Money;
  netProfit: Money;
}

export interface BalanceSheet {
  asOf: string;
  assets: ReportLine[];
  liabilities: ReportLine[];
  equity: ReportLine[];
  totalAssets: Money;
  totalLiabilitiesAndEquity: Money;
}

export interface AgedReceivables {
  asOf: string;
  rows: {
    customer: { id: string; email: string; name: string | null };
    notDue: Money;
    days1to30: Money;
    days31to60: Money;
    days61to90: Money;
    older: Money;
    total: Money;
  }[];
}

export interface AccountingSettingsView {
  salesTax: { id: string; name: string; ratePercent: string } | null;
  taxes: { id: string; name: string; ratePercent: string }[];
  lockDate: string | null;
}

/** What the studio already knows about someone, to fill a new quotation (staff only). */
export interface QuotationContact {
  name: string | null;
  phone: string | null;
  /** Their last delivery area and address, when they had something delivered. */
  city: string | null;
  addressLine: string | null;
}

/** A follow-up not done yet, on the to-do page. */
export interface TodoItem {
  id: string;
  kind: ActivityKind;
  summary: string;
  dueAt: string;
  assignedTo: string | null;
  lead: { id: string; name: string; stage: string };
}
