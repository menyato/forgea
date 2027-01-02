import { DATE_LOCALES } from '~/features/language/language';
import { useLanguage, useT } from '~/features/language/use-t';
import {
  type CheckoutResult,
  type CurrencyQuote,
  formatSizeCm,
  PAYMENT_METHOD_LABELS,
  type QuotationDetail,
  QuotationStatus,
} from '@forgea/types';
import { Form, useNavigation, useRouteLoaderData } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import { OrderConfirmation } from '~/features/orders/order-confirmation';
import { ModelViewer } from '~/features/model-viewer/model-viewer';
import type { loader as rootLoader } from '~/root';
import { FilamentToSend } from './filament-to-send';

/**
 * A quotation as the customer reads it — on their account page or from the emailed link:
 * each piece in 3D (its file, or the shop product's model), every line with its printed size,
 * delivery, the amount to pay, and the accept button (or declining it, with a reason if they
 * like).
 */
export function QuotationDocument({
  quotation: q,
  deliveryFee,
  currencies,
  result,
  error,
  signInNote,
  preview = false,
}: {
  quotation: QuotationDetail;
  deliveryFee: string | null;
  currencies: CurrencyQuote[];
  result: CheckoutResult | null | undefined;
  error: string | null | undefined;
  /** Shown under the button when accepting needs an account first. */
  signInNote?: string | undefined;
  /** The dashboard's "See it as the customer": the same page without their buttons. */
  preview?: boolean;
}) {
  const t = useT();
  const language = useLanguage();
  const store = useRouteLoaderData<typeof rootLoader>('root')?.store ?? null;
  const accepting = useNavigation().state === 'submitting';
  if (result) {
    return (
      <OrderConfirmation
        result={result}
        currencies={currencies}
        store={store}
      />
    );
  }
  const open = !preview && q.status === QuotationStatus.SENT && !q.expired;
  const toPay = (Number(q.total) + Number(deliveryFee ?? 0)).toFixed(2);
  const shown = q.lines.filter(
    (l): l is typeof l & { model: string } => l.model !== null,
  );
  return (
    <main className={`${PAGE_WIDTH} grid max-w-4xl gap-8 py-10`}>
      <header className="grid gap-2">
        <p className="text-sm font-semibold uppercase tracking-wide text-text-muted">
          {t('Quotation for')} {q.customerName}
        </p>
        <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold tracking-tight">
          {t('Quotation')} {q.number}
        </h1>
        <p className="text-text-muted">
          {q.status === QuotationStatus.CONFIRMED
            ? t('Accepted: order {0}.', q.orderNumber)
            : q.status === QuotationStatus.CANCELLED
              ? t('This quotation was withdrawn.')
              : q.status === QuotationStatus.DECLINED
                ? t(
                    'You declined this quotation. Thank you for letting us know; we may send you a new one.',
                  )
                : q.expired
                  ? t('This quotation has expired. Ask us for a new date.')
                  : t(
                      'Valid until {0}.',
                      new Date(q.validUntil).toLocaleDateString(
                        DATE_LOCALES[language],
                        {
                          day: 'numeric',
                          month: 'long',
                          year: 'numeric',
                          timeZone: 'UTC',
                        },
                      ),
                    )}
        </p>
      </header>
      {shown.length > 0 && (
        <section aria-label={t('What you will receive')} className="grid gap-4">
          <h2 className="text-lg font-semibold">
            {t('What you will receive')}
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {shown.map((l) => (
              <figure
                key={l.id}
                className="grid min-w-0 gap-2 rounded-lg bg-surface p-3"
              >
                <ModelViewer
                  modelKey={l.model}
                  label={l.description}
                  className="aspect-square max-h-[24rem] rounded-md"
                />
                <figcaption className="text-sm">
                  {l.description}
                  {l.size && (
                    <span className="block text-text-muted">
                      <bdi dir="ltr">{formatSizeCm(l.size)}</bdi>
                    </span>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
      <div className="overflow-x-auto rounded-lg bg-surface p-5">
        <table className="w-full text-sm">
          <thead className="text-start text-text-muted">
            <tr>
              <th className="pb-2 pe-4 font-medium">{t('What')}</th>
              <th className="pb-2 pe-4 font-medium">
                {t('Size')} <span className="font-normal">(W × D × H)</span>
              </th>
              <th className="pb-2 pe-4 text-end font-medium">{t('Qty')}</th>
              <th className="pb-2 pe-4 text-end font-medium">
                {t('Unit price')}
              </th>
              <th className="pb-2 pe-4 text-end font-medium">
                {t('Discount')}
              </th>
              <th className="pb-2 text-end font-medium">{t('Total')}</th>
            </tr>
          </thead>
          <tbody>
            {q.lines.map((l) => (
              <tr key={l.id} className="border-t border-border">
                <td className="py-2 pe-4">
                  {l.description}
                  {l.isCustom && (
                    <span className="ms-2 text-xs text-text-muted">
                      {t('made to order')}
                    </span>
                  )}
                </td>
                <td className="py-2 pe-4 whitespace-nowrap">
                  {l.size ? <bdi dir="ltr">{formatSizeCm(l.size)}</bdi> : '—'}
                </td>
                <td className="py-2 pe-4 text-end">{l.quantity}</td>
                <td className="py-2 pe-4 text-end">
                  <Money amount={l.unitPrice} />
                </td>
                <td className="py-2 pe-4 text-end">
                  {Number(l.discountPercent) > 0
                    ? `${Number(l.discountPercent)}%`
                    : ''}
                </td>
                <td className="py-2 text-end">
                  <Money amount={l.lineTotal} />
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            {deliveryFee !== null && Number(deliveryFee) > 0 && (
              <tr className="border-t border-border">
                <td className="pt-3" colSpan={5}>
                  {t('Delivery')}
                </td>
                <td className="pt-3 text-end">
                  <Money amount={deliveryFee} />
                </td>
              </tr>
            )}
            <tr className="border-t border-border font-semibold">
              <td className="pt-3" colSpan={5}>
                {t('To pay')}
              </td>
              <td className="pt-3 text-end">
                <Money amount={toPay} />
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <FilamentToSend lines={q.lines} />
      {q.note && <p className="max-w-[65ch] whitespace-pre-line">{q.note}</p>}
      <p className="text-sm text-text-muted">
        {q.delivery
          ? t('Delivered to {0}, {1}.', q.addressLine, q.city)
          : t('Picked up from Forgea Lab.')}{' '}
        {t('Payment:')}{' '}
        {t(PAYMENT_METHOD_LABELS[q.paymentMethod]).toLowerCase()}.
      </p>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        {open && (
          <Form method="post">
            <input type="hidden" name="seen" value={q.version} />
            <Button
              type="submit"
              disabled={accepting}
              className="px-6 py-3 text-base"
            >
              {accepting
                ? t('Placing the order…')
                : t('Accept and place the order')}
            </Button>
          </Form>
        )}
        {store && (
          <WhatsAppLink
            phone={store.whatsappPhone}
            message={t('Hello Forgea! About quotation {0}.', q.number)}
            className="text-sm underline underline-offset-4"
          >
            {t('Questions? Ask us on WhatsApp')}
          </WhatsAppLink>
        )}
      </div>
      {open && signInNote && (
        <p className="text-sm text-text-muted">{signInNote}</p>
      )}
      {open && (
        <details className="grid gap-3 text-sm">
          <summary className="cursor-pointer text-text-muted underline underline-offset-4">
            {t('Not right for you? Decline it')}
          </summary>
          <Form method="post" className="mt-3 grid max-w-xl gap-3">
            <input type="hidden" name="intent" value="decline" />
            <label className="grid gap-1.5">
              <span className="font-medium">{t('Why not? (optional)')}</span>
              <textarea
                name="reason"
                maxLength={500}
                rows={3}
                className="rounded-md border border-border bg-bg px-3 py-2"
              />
            </label>
            <Button
              type="submit"
              variant="secondary"
              disabled={accepting}
              className="justify-self-start"
            >
              {t('Decline this quotation')}
            </Button>
          </Form>
        </details>
      )}
    </main>
  );
}
