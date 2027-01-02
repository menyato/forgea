import { DATE_LOCALES } from '~/features/language/language';
import { useLanguage, useT } from '~/features/language/use-t';
import { ORDER_STATUS_LABELS, type CustomerOrder } from '@forgea/types';
import { Form, useNavigation } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { DesignLines } from '~/features/text-studio/design-lines';
import { SlotLines } from '~/features/design-slots/slot-lines';
import { LightLines } from '~/features/light-maker/light-lines';
import { OrderTimeline } from './order-timeline';
import { STUDIO_TIME_ZONE } from '~/lib/studio-time';

/** One order with its items, totals and status history — used by "My orders" and "Track". */
export function CustomerOrderCard({ order }: { order: CustomerOrder }) {
  const t = useT();
  const language = useLanguage();
  const status = ORDER_STATUS_LABELS[order.status];
  const depositOutstanding =
    Number(order.depositRequired) > 0 && !order.depositPaid;

  return (
    <article
      aria-labelledby={`order-${order.orderNumber}`}
      className="grid gap-5 rounded-lg border border-border bg-surface p-5 md:grid-cols-[minmax(0,1fr)_16rem]"
    >
      <div className="grid content-start gap-4">
        <header className="flex flex-wrap items-baseline justify-between gap-2">
          <h2
            id={`order-${order.orderNumber}`}
            className="font-mono text-lg font-semibold"
          >
            {order.orderNumber}
          </h2>
          <p className="text-sm text-text-muted">
            {t('Placed')}{' '}
            {new Date(order.createdAt).toLocaleDateString(
              DATE_LOCALES[language],
              {
                dateStyle: 'long',
                timeZone: STUDIO_TIME_ZONE,
              },
            )}
          </p>
        </header>
        <p>
          <span className="rounded-pill bg-background px-3 py-1 text-sm font-semibold">
            {t(status.title)}
          </span>
        </p>
        <ul className="grid gap-1 text-sm">
          {order.items.map((item, n) => (
            <li key={n} className="flex justify-between gap-4">
              <span className="min-w-0">
                {item.quantity} × {t(item.name)}
                {item.design && <DesignLines design={item.design} />}
                <SlotLines slots={item.slots} />
                <LightLines light={item.light} />
                {item.options.length > 0 && (
                  <span className="block text-text-muted">
                    {item.options
                      .map((o) => `${t(o.group)}: ${t(o.value)}`)
                      .join(' · ')}
                  </span>
                )}
              </span>
              <Money amount={item.lineTotal} />
            </li>
          ))}
        </ul>
        <p className="flex justify-between gap-4 border-t border-border pt-3 font-semibold">
          <span>{t('Total')}</span>
          <span>
            <Money amount={order.total} />
            {order.currencyCode !== 'USD' && (
              <span className="ms-2 text-sm font-normal text-text-muted">
                ({Number(order.totalInCurrency).toLocaleString('en-US')}{' '}
                {order.currencyCode})
              </span>
            )}
          </span>
        </p>
        {depositOutstanding && (
          <p className="rounded-md bg-background p-3 text-sm">
            {t.rich(
              'Deposit of {0} needed before we start — the transfer details are in your email.',
              <Money amount={order.depositRequired} />,
            )}
          </p>
        )}
        <p className="text-sm text-text-muted">
          {order.delivery ? t('Delivery') : t('Pickup from Forgea Lab')} ·{' '}
          {order.paymentMethod === 'COD'
            ? t('cash on delivery')
            : t('bank transfer')}
        </p>
      </div>
      {order.invoices.length > 0 && (
        <section aria-label={t('Invoices')} className="grid gap-2">
          <h3 className="text-sm font-semibold">{t('Invoices')}</h3>
          <ul className="grid gap-1 text-sm">
            {order.invoices.map((i) => (
              <li
                key={i.number}
                className="flex flex-wrap justify-between gap-2"
              >
                <span>
                  <span className="font-mono">{i.number}</span>{' '}
                  <span className="text-text-muted">
                    · {t(i.kind)} ·{' '}
                    {new Date(`${i.date}T00:00:00Z`).toLocaleDateString(
                      DATE_LOCALES[language],
                      {
                        timeZone: 'UTC',
                      },
                    )}
                  </span>
                </span>
                <span>
                  <Money amount={i.total} />{' '}
                  {i.kind === 'credit note' ? (
                    Number(i.residual) > 0 ? (
                      <span className="text-warning">
                        <Money amount={i.residual} /> {t('coming back to you')}
                      </span>
                    ) : (
                      <span className="text-text-muted">{t('settled')}</span>
                    )
                  ) : i.paid ? (
                    <span className="text-success">{t('paid')}</span>
                  ) : (
                    <span className="text-warning">
                      <Money amount={i.residual} /> {t('to pay')}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <OrderActions order={order} />
      <section aria-label={t('Status history')}>
        <h3 className="mb-3 text-sm font-semibold">{t('Progress')}</h3>
        <OrderTimeline history={order.history} />
      </section>
    </article>
  );
}

/** "Order again", and cancelling while the studio hasn't started (the API checks both). */
function OrderActions({ order }: { order: CustomerOrder }) {
  const t = useT();
  const busy = useNavigation().state !== 'idle';
  return (
    <div className="flex flex-wrap gap-3">
      <Form method="post">
        <input type="hidden" name="number" value={order.orderNumber} />
        <Button
          type="submit"
          name="intent"
          value="reorder"
          variant="secondary"
          disabled={busy}
        >
          {t('Order again')}
        </Button>
      </Form>
      {order.canCancel && (
        <Form
          method="post"
          onSubmit={(e) => {
            if (!window.confirm(t('Cancel order {0}?', order.orderNumber)))
              e.preventDefault();
          }}
        >
          <input type="hidden" name="number" value={order.orderNumber} />
          <Button
            type="submit"
            name="intent"
            value="cancel"
            variant="quiet"
            disabled={busy}
          >
            {t('Cancel this order')}
          </Button>
        </Form>
      )}
    </div>
  );
}
