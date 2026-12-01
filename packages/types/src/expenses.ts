import type { ExpenseEvery, ExpenseSource } from './generated/prisma/enums.js';
import type { Money } from './lists.js';

/** How often, in words, and how many times a year. */
export const EXPENSE_EVERY: Record<
  ExpenseEvery,
  { label: string; unit: string; perYear: number }
> = {
  MONTH: { label: 'Every month', unit: 'month', perYear: 12 },
  YEAR: { label: 'Every year', unit: 'year', perYear: 1 },
  QUARTER: { label: 'Every 3 months', unit: '3 months', perYear: 4 },
  WEEK: { label: 'Every week', unit: 'week', perYear: 52 },
  ONCE: { label: 'Once', unit: 'once', perYear: 0 },
};

/** An expense due in this many days is shown as coming up. */
export const EXPENSE_SOON_DAYS = 14;

/** GET /expenses */
export interface ExpenseView {
  id: string;
  name: string;
  every: ExpenseEvery;
  amount: Money;
  account: { id: string; code: string; name: string };
  paidFrom: ExpenseSource;
  dueOn: string | null;
  /** Past its day, or due within the next days; null: neither, or switched off. */
  state: 'LATE' | 'SOON' | null;
  note: string;
  active: boolean;
  /** What it comes to over a year and a month (0 once only, or switched off). */
  perYear: Money;
  perMonth: Money;
  lastPaidOn: string | null;
  /** Paid since 1 January. */
  paidThisYear: Money;
}

export interface ExpenseList {
  items: ExpenseView[];
  perMonth: Money;
  perYear: Money;
  paidThisYear: Money;
  /** Due today or before. */
  due: { count: number; amount: Money };
}

/** GET /expenses/:id */
export interface ExpenseDetail extends ExpenseView {
  payments: {
    id: string;
    amount: Money;
    paidOn: string;
    entry: { id: string; number: string };
    by: string | null;
  }[];
}

/** The accounts an expense may be booked to. */
export interface ExpenseAccount {
  id: string;
  code: string;
  name: string;
}
