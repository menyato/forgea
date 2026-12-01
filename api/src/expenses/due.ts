import { ExpenseEvery } from '../generated/prisma/enums.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** The day `n` periods after the anchor (a 31st stays the month's last day where it has none). */
function after(anchor: Date, every: ExpenseEvery, n: number): Date {
  if (every === ExpenseEvery.WEEK)
    return new Date(anchor.getTime() + n * 7 * DAY_MS);
  const months =
    n *
    (every === ExpenseEvery.MONTH
      ? 1
      : every === ExpenseEvery.QUARTER
        ? 3
        : 12);
  const first = new Date(
    Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() + months, 1),
  );
  const last = new Date(
    Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0),
  ).getUTCDate();
  first.setUTCDate(Math.min(anchor.getUTCDate(), last));
  return first;
}

/** The next day it is due after `paid`; null for something paid once. */
export function nextDue(
  anchor: Date,
  every: ExpenseEvery,
  paid: Date,
): Date | null {
  if (every === ExpenseEvery.ONCE) return null;
  for (let n = 0; ; n++) {
    const day = after(anchor, every, n);
    if (day > paid) return day;
  }
}
