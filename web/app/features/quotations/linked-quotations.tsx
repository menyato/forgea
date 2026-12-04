import {
  type LinkedQuotations as Quotations,
  type QuotationListItem,
  QuotationStatus,
} from '@forgea/types';
import { Link, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button, buttonClass } from '~/components/ui/button';
import { SelectField } from '~/components/ui/field';
import { useCan } from '~/features/admin/access';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';

/** Where a quotation stands, in words the team uses. */
export const STATE: Record<QuotationStatus, string> = {
  DRAFT: 'ready, not sent',
  SENT: 'with the customer',
  CONFIRMED: 'accepted',
  DECLINED: 'declined',
  CANCELLED: 'cancelled',
};

/**
 * The quotations of a lead or a custom request: each opens, a ready one is sent from here (the
 * lead and the request then move to Quoted), a new one is written, and one written before is
 * linked.
 */
export function LinkedQuotations({
  quotations,
  writeTo,
  alsoWrite = [],
}: {
  quotations: Quotations;
  /** Where a new one for this lead or request is written. */
  writeTo: string;
  /** Other ways to start one (a request's: from a product instead of its design). */
  alsoWrite?: readonly { label: string; to: string }[];
}) {
  const fetcher = useFetcher<SaveResult>();
  const manage = useCan()('quotations.manage');
  const busy = fetcher.state !== 'idle';
  return (
    <Panel title="Quotations">
      {quotations.linked.length === 0 ? (
        <p className="text-sm text-text-muted">None yet.</p>
      ) : (
        <p className="text-sm text-text-muted">{tally(quotations.linked)}</p>
      )}
      {quotations.linked.length === 0 ? null : (
        <ul className="grid gap-3 text-sm">
          {quotations.linked.map((q) => (
            <li key={q.id} className="grid gap-1.5">
              <span>
                <Link
                  to={`/admin/quotations/${q.id}`}
                  className="font-mono underline"
                >
                  {q.number}
                </Link>{' '}
                · {q.expired ? 'expired' : STATE[q.status]} ·{' '}
                <Money amount={q.total} /> ·{' '}
                <Link
                  to={`/admin/quotations/${q.id}/preview`}
                  className="underline"
                >
                  As the customer sees it
                </Link>
                {q.orderId && (
                  <>
                    {' '}
                    ·{' '}
                    <Link
                      to={`/admin/orders/${q.orderId}`}
                      className="font-mono underline"
                    >
                      {q.orderNumber}
                    </Link>
                  </>
                )}
              </span>
              {manage && isOpen(q) && (
                <fetcher.Form method="post" className="flex flex-wrap gap-2">
                  <input type="hidden" name="quotationId" value={q.id} />
                  <Button
                    type="submit"
                    name="intent"
                    value="send-quotation"
                    variant={
                      q.status === QuotationStatus.DRAFT
                        ? 'primary'
                        : 'secondary'
                    }
                    className="px-3 py-1 text-sm"
                    disabled={busy || q.expired}
                  >
                    {q.status === QuotationStatus.DRAFT
                      ? `Send ${q.number} to the customer`
                      : `Send ${q.number} again`}
                  </Button>
                  <Button
                    type="submit"
                    name="intent"
                    value="unlink-quotation"
                    variant="quiet"
                    className="px-2 py-1 text-sm"
                    disabled={busy}
                  >
                    Unlink
                  </Button>
                </fetcher.Form>
              )}
            </li>
          ))}
        </ul>
      )}
      {manage && (
        <div className="flex flex-wrap gap-2">
          <Link to={writeTo} className={buttonClass('secondary')}>
            Write a quotation
          </Link>
          {alsoWrite.map((a) => (
            <Link key={a.to} to={a.to} className={buttonClass('secondary')}>
              {a.label}
            </Link>
          ))}
        </div>
      )}
      {manage && quotations.others.length > 0 && (
        <fetcher.Form
          method="post"
          className="flex flex-wrap items-end gap-3 border-t border-border pt-4"
        >
          <input type="hidden" name="intent" value="link-quotation" />
          <SelectField
            label="Written before for this customer"
            name="quotationId"
          >
            {quotations.others.map((q) => (
              <option key={q.id} value={q.id}>
                {q.number} (${q.total}, {STATE[q.status]})
              </option>
            ))}
          </SelectField>
          <Button type="submit" variant="secondary" disabled={busy}>
            Link it here
          </Button>
        </fetcher.Form>
      )}
      <SaveStatus state={fetcher.state} result={fetcher.data} />
    </Panel>
  );
}

/** "3 quotations: 2 sent (1 accepted, 1 declined), 1 not sent". */
function tally(list: readonly QuotationListItem[]): string {
  const n = (s: QuotationStatus) => list.filter((q) => q.status === s).length;
  const accepted = n(QuotationStatus.CONFIRMED);
  const declined = n(QuotationStatus.DECLINED);
  const sent = n(QuotationStatus.SENT) + accepted + declined;
  const draft = n(QuotationStatus.DRAFT);
  const answers = [
    accepted > 0 ? `${accepted} accepted` : '',
    declined > 0 ? `${declined} declined` : '',
  ].filter(Boolean);
  return [
    `${list.length} quotation${list.length === 1 ? '' : 's'}: ${sent} sent${answers.length ? ` (${answers.join(', ')})` : ''}`,
    draft > 0 ? `${draft} not sent` : '',
  ]
    .filter(Boolean)
    .join(', ');
}

const isOpen = (q: QuotationListItem) =>
  q.status === QuotationStatus.DRAFT ||
  q.status === QuotationStatus.SENT ||
  q.status === QuotationStatus.DECLINED;
