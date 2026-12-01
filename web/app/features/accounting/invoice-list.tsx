import type { InvoiceListItem, PaymentState } from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { studioToday } from '~/lib/studio-time';

const STATE_LABELS: Record<PaymentState, { label: string; tone: string }> = {
  not_paid: { label: 'Not paid', tone: 'text-warning' },
  partial: { label: 'Partly paid', tone: 'text-warning' },
  paid: { label: 'Paid', tone: 'text-success' },
  reversed: { label: 'Credited', tone: 'text-text-muted' },
};

/** A credit note's open amount is money to give back, not money owed. */
export function stateOf(i: InvoiceListItem) {
  if (i.state === 'DRAFT') return { label: 'Draft', tone: 'text-text-muted' };
  if (i.type !== 'CREDIT_NOTE') return STATE_LABELS[i.paymentState];
  return Number(i.residual) > 0
    ? { label: 'To refund', tone: 'text-warning' }
    : { label: 'Settled', tone: 'text-text-muted' };
}

/** "Credit note", "Discount", "Deposit", "Extra" or "Invoice". */
export const kindOf = (i: InvoiceListItem) =>
  i.type === 'CREDIT_NOTE'
    ? i.isDiscount
      ? 'Discount'
      : 'Credit note'
    : i.invoiceKind === 'DEPOSIT'
      ? 'Deposit'
      : i.invoiceKind === 'EXTRA'
        ? 'Extra'
        : 'Invoice';

/** "INV/2026/00001", or "Draft" before it is posted. */
export const numberOf = (i: InvoiceListItem) =>
  i.state === 'DRAFT' ? 'Draft' : i.number;

const overdue = (i: InvoiceListItem) =>
  i.state === 'POSTED' &&
  i.type === 'INVOICE' &&
  Number(i.residual) > 0 &&
  !!i.dueDate &&
  i.dueDate < studioToday();

/** An order's invoices and credit notes with what is still owed. */
export function InvoiceList({
  invoices,
}: {
  invoices: readonly InvoiceListItem[];
}) {
  if (invoices.length === 0)
    return <p className="text-sm text-text-muted">No invoices yet.</p>;
  return (
    <ul className="grid gap-3 text-sm">
      {invoices.map((i) => (
        <li
          key={i.id}
          className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 border-t border-border pt-3 first:border-0 first:pt-0"
        >
          <Link
            to={`/admin/accounting/invoices/${i.id}`}
            className="font-mono underline underline-offset-4"
          >
            {numberOf(i)}
          </Link>
          <span className="text-right font-semibold">
            <Money amount={i.total} />
          </span>
          <span className="text-text-muted">
            {kindOf(i)} · {i.date}
            {i.dueDate && i.dueDate !== i.date && (
              <span className={overdue(i) ? 'text-danger' : ''}>
                {' '}
                · due {i.dueDate}
              </span>
            )}
          </span>
          <span className={`text-right ${stateOf(i).tone}`}>
            {stateOf(i).label}
          </span>
          {i.creditedBy && (
            <span className="col-span-2 text-text-muted">
              Credited by {i.creditedBy}
            </span>
          )}
          {i.state === 'POSTED' && Number(i.residual) > 0 && (
            <span className="col-span-2">
              {i.type === 'CREDIT_NOTE' ? 'To give back' : 'Still owed'}{' '}
              <Money amount={i.residual} />
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
