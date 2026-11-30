import type { OrderPayment, StaffOrder } from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { buttonClass } from '~/components/ui/button';
import { kindOf, numberOf } from '~/features/accounting/invoice-table';
import { Panel } from '~/features/admin/admin-ui';

/**
 * Every paper of an order: what travels with the parcel, its invoices (a proforma until it has
 * its own) and a receipt for each payment. Money papers only for whoever sees invoices.
 */
export function PrintPanel({
  order: o,
  payments,
}: {
  order: StaffOrder;
  payments: readonly OrderPayment[] | null;
}) {
  const hasFinal = o.invoices?.some(
    (i) => i.type === 'INVOICE' && i.invoiceKind === 'FINAL',
  );
  return (
    <Panel title="Print">
      <div className="flex flex-wrap gap-2">
        <Link
          to={`/admin/print/delivery/${o.id}`}
          className={buttonClass('primary')}
        >
          Delivery note
        </Link>
        <Link
          to={`/admin/print/label/${o.id}`}
          className={buttonClass('secondary')}
        >
          Parcel label
        </Link>
        {o.invoices && !hasFinal && (
          <Link
            to={`/admin/print/proforma/${o.id}`}
            className={buttonClass('secondary')}
          >
            Proforma invoice
          </Link>
        )}
      </div>
      {((o.invoices && o.invoices.length > 0) ||
        (payments && payments.length > 0)) && (
        <ul className="grid gap-2 text-sm">
          {o.invoices?.map((i) => (
            <li key={i.id}>
              <Link
                to={`/admin/print/invoice/${i.id}`}
                className="underline underline-offset-4"
              >
                {kindOf(i)} {numberOf(i)}
              </Link>{' '}
              · <Money amount={i.total} />
            </li>
          ))}
          {payments?.map((p) => (
            <li key={p.id}>
              <Link
                to={`/admin/print/receipt/${p.id}`}
                className="underline underline-offset-4"
              >
                {p.type === 'REFUND' ? 'Refund receipt' : 'Receipt'} {p.number}
              </Link>{' '}
              · <Money amount={p.amount} /> on {p.date}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
