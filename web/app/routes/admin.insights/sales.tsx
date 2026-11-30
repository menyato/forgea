import type { InsightsSale } from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';

/** Each sale the period's revenue is made of, what it is for, and whether it is paid. */
export function Sales({ sales }: { sales: readonly InsightsSale[] }) {
  if (sales.length === 0)
    return (
      <p className="text-sm text-text-muted">
        Nothing invoiced in this period.
      </p>
    );
  return (
    <div className="grid grid-cols-1 gap-3">
      <p className="text-sm text-text-muted">
        A sale counts as revenue on its invoice&apos;s date, whether or not the
        money has arrived; what hasn&apos;t shows as owed.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-text-muted">
            <tr>
              <th className="py-2 pr-4 font-medium">Sale</th>
              <th className="py-2 pr-4 font-medium">For</th>
              <th className="py-2 pr-4 text-right font-medium">Revenue</th>
              <th className="py-2 text-right font-medium">Paid</th>
            </tr>
          </thead>
          <tbody>
            {sales.map((s) => (
              <tr key={s.entryId} className="border-t border-border align-top">
                <td className="py-2 pr-4">
                  <Link
                    to={
                      s.invoice
                        ? `/admin/accounting/invoices/${s.entryId}`
                        : `/admin/accounting/books/entries/${s.entryId}`
                    }
                    className="font-mono whitespace-nowrap hover:underline"
                  >
                    {s.number}
                  </Link>
                  <span className="block text-xs text-text-muted">
                    {s.date}
                    {s.customer && ` · ${s.customer}`}
                  </span>
                  {s.order && (
                    <Link
                      to={`/admin/orders/${s.order.id}`}
                      className="font-mono text-xs underline"
                    >
                      {s.order.number}
                    </Link>
                  )}
                </td>
                <td className="py-2 pr-4">
                  <ul className="grid gap-1">
                    {s.lines.map((l, n) => (
                      <li key={n}>
                        {l.label} · <Money amount={l.amount} />
                        <span className="block text-xs text-text-muted">
                          {l.account}
                        </span>
                      </li>
                    ))}
                  </ul>
                </td>
                <td className="py-2 pr-4 text-right">
                  <Money amount={s.amount} />
                </td>
                <td className="py-2 text-right whitespace-nowrap">
                  {Number(s.owed) > 0 ? (
                    <span className="text-warning">
                      <Money amount={s.owed} /> owed
                    </span>
                  ) : (
                    <span className="text-success">
                      {Number(s.amount) < 0 ? 'Credited' : 'Paid'}
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
