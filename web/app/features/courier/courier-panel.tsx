import { OrderCollect, type StaffOrder } from '@forgea/types';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Field, SelectField } from '~/components/ui/field';
import { useCan } from '~/features/admin/access';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';

/**
 * What the courier does with the order's money, decided here: what to collect (or nothing) and
 * whether the delivery company keeps the delivery fee. The delivery note, the parcel label and
 * the payment recorded when it is delivered all follow it.
 */
export function CourierPanel({
  order: o,
  mayChange,
}: {
  order: Pick<
    StaffOrder,
    'courier' | 'nextStatuses' | 'delivery' | 'paymentMethod'
  >;
  mayChange: boolean;
}) {
  const c = o.courier;
  const fetcher = useFetcher<SaveResult>();
  const [choice, setChoice] = useState(c.choice);
  const errors = fetcher.data?.errors ?? {};
  const open = o.nextStatuses.length > 0;
  const who = !o.delivery
    ? 'At pickup, the studio'
    : c.selfDelivery
      ? 'Forgea delivers and'
      : 'The courier';
  const keeps = c.keepsFee ?? c.keepsByDefault;
  const owed = Number(c.unpaid) > 0;
  const automatic =
    o.paymentMethod === 'COD'
      ? `Automatic: what is unpaid ($${c.unpaid})`
      : 'Automatic: nothing, they pay by transfer';
  return (
    <Panel title={o.delivery ? 'Delivery money' : 'Pickup money'}>
      <div
        id="courier"
        className="grid gap-1 rounded-md border-l-4 border-accent bg-surface p-3 text-sm"
      >
        <p className="font-semibold">
          {c.state === 'COLLECT' ? (
            <>
              {who} collects <Money amount={c.collect} />
            </>
          ) : c.state === 'PAID' ? (
            'Paid: nothing to collect'
          ) : (
            <>
              Nothing to collect, <Money amount={c.unpaid} /> not paid yet
            </>
          )}
        </p>
        {Number(c.keeps) > 0 ? (
          <p>
            The delivery company keeps <Money amount={c.keeps} />
            {c.state === 'COLLECT' ? (
              <>
                {' '}
                and hands you <Money amount={c.toStudio} />
              </>
            ) : (
              ': you pay it to them'
            )}
          </p>
        ) : (
          Number(c.fee) > 0 && (
            <p className="text-text-muted">
              The <Money amount={c.fee} /> delivery fee comes to you
            </p>
          )
        )}
      </div>
      {open && mayChange && (
        <fetcher.Form method="post" className="grid gap-3">
          <input type="hidden" name="intent" value="courier" />
          <SelectField
            label="What to collect"
            name="collect"
            value={choice}
            onChange={(e) => setChoice(e.currentTarget.value as OrderCollect)}
            error={errors['collect']}
          >
            <option value={OrderCollect.AUTO}>{automatic}</option>
            <option value={OrderCollect.PAID}>
              Already paid: nothing to collect
            </option>
            <option value={OrderCollect.NOTHING}>
              Not paid yet, but collect nothing
            </option>
            <option value={OrderCollect.AMOUNT}>Collect this amount…</option>
          </SelectField>
          {choice === OrderCollect.AMOUNT && (
            <Field
              label="Amount to collect (USD)"
              name="amount"
              inputMode="decimal"
              required
              defaultValue={c.amount ?? c.unpaid}
              error={errors['amount']}
              hint={`$${c.unpaid} is still to be paid`}
            />
          )}
          {choice === OrderCollect.PAID && owed && (
            <p className="text-sm text-warning">
              The books still show <Money amount={c.unpaid} /> unpaid: record
              the payment under Invoices too.
            </p>
          )}
          {Number(c.fee) > 0 && (
            <SelectField
              label={`Who delivers, and who keeps the $${c.fee} fee`}
              name="who"
              defaultValue={
                c.selfDelivery ? 'studio' : keeps ? 'keeps' : 'company'
              }
              hint="Kept by the delivery company, it is booked as a delivery cost once delivered"
            >
              <option value="studio">We deliver it: the fee is Forgea’s</option>
              <option value="company">
                Delivery company, the fee is Forgea’s
              </option>
              <option value="keeps">Delivery company, it keeps the fee</option>
            </SelectField>
          )}
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={fetcher.state !== 'idle'}>
              Save
            </Button>
            <SaveStatus state={fetcher.state} result={fetcher.data} />
          </div>
        </fetcher.Form>
      )}
    </Panel>
  );
}

/** The courier panel beside an order's delivery papers; nothing when the order can't be read. */
export function PapersCourier({ order }: { order: StaffOrder | null }) {
  const can = useCan();
  return order ? (
    <CourierPanel
      key={JSON.stringify(order.courier)}
      order={order}
      mayChange={can('orders.manage')}
    />
  ) : null;
}
