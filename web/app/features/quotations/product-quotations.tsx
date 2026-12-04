import type { ProductQuotations, QuotationTally } from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { Panel } from '~/features/admin/admin-ui';
import { SmartButtons } from '~/features/admin/smart-buttons';
import { STATE } from './linked-quotations';

const rate = (t: QuotationTally) =>
  t.sent > 0
    ? `${Math.round((t.accepted / t.sent) * 100)}% accepted`
    : undefined;

/**
 * How often a product was quoted, at a glance at the top of its page: written, sent, accepted,
 * declined. Each figure opens where it comes from (the panel below).
 */
export function ProductQuoteFigures({ q }: { q: ProductQuotations }) {
  if (q.counts.written === 0) return null;
  const c = q.counts;
  return (
    <SmartButtons
      label="This product in quotations"
      buttons={[
        { label: 'Quotations', value: c.written, to: '#product-quotations' },
        {
          label: 'Sent',
          value: c.sent,
          hint: rate(c),
          to: '#product-quotations',
        },
        { label: 'Accepted', value: c.accepted, to: '#product-quotations' },
        { label: 'Declined', value: c.declined, to: '#product-quotations' },
        ...(c.draft > 0
          ? [
              {
                label: 'Not sent yet',
                value: c.draft,
                to: '#product-quotations',
              },
            ]
          : []),
      ]}
    />
  );
}

/**
 * The product's quotations: per variant how many were sent and how they were answered, and the
 * latest ones, each opening the quotation (and its customer view from there).
 */
export function ProductQuotationsPanel({ q }: { q: ProductQuotations }) {
  return (
    <Panel title="Quotations" anchor="product-quotations">
      {q.counts.written === 0 ? (
        <p className="text-sm text-text-muted">
          Not quoted yet. Quote it from a custom request (Quotation from a
          product) or from Quotations → New.
        </p>
      ) : (
        <div className="grid gap-5 text-sm">
          {q.variants.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[28rem] text-left tabular-nums">
                <caption className="sr-only">Quotations per variant</caption>
                <thead className="text-xs text-text-muted uppercase">
                  <tr>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Variant
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Sent
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Accepted
                    </th>
                    <th scope="col" className="py-1 pr-3 font-medium">
                      Declined
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Not sent
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {q.variants.map((v) => (
                    <tr
                      key={v.sizeId ?? 'none'}
                      className="border-t border-border"
                    >
                      <th scope="row" className="py-1.5 pr-3 font-medium">
                        {v.label}
                      </th>
                      <td className="py-1.5 pr-3">{v.counts.sent}</td>
                      <td className="py-1.5 pr-3">{v.counts.accepted}</td>
                      <td className="py-1.5 pr-3">{v.counts.declined}</td>
                      <td className="py-1.5">{v.counts.draft}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="grid gap-2">
            <h3 className="font-medium">Latest</h3>
            <ul className="grid gap-2">
              {q.recent.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 border-b border-border pb-2"
                >
                  <span>
                    <Link
                      to={`/admin/quotations/${r.id}`}
                      className="font-mono underline"
                    >
                      {r.number}
                    </Link>{' '}
                    · {r.customer}
                    {r.variants.length > 0 && ` · ${r.variants.join(', ')}`}
                    {r.requestNumber && (
                      <span className="text-text-muted">
                        {' '}
                        · request {r.requestNumber}
                      </span>
                    )}
                  </span>
                  <span className="flex items-baseline gap-3">
                    <span className="text-text-muted">{STATE[r.status]}</span>
                    <Money amount={r.total} />
                    <Link
                      to={`/admin/quotations/${r.id}/preview`}
                      className="underline"
                    >
                      As the customer sees it
                    </Link>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </Panel>
  );
}
