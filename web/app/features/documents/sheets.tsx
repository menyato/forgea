import {
  documentShows,
  documentWord,
  type DocumentPart,
  type DocumentWord,
  dollarsInWords,
  type Paper,
  PAPERS,
  PAYMENT_METHOD_LABELS,
  type Printable,
  type PrintDelivery,
  type PrintInvoice,
  type PrintReceipt,
} from '@forgea/types';
import { LinesTable, Totals } from './lines-table';
import {
  day,
  inCurrency,
  isNarrow,
  Party,
  Sheet,
  SheetFooter,
  SheetHeader,
  SignLine,
  SmallTitle,
  usd,
  Words,
} from './sheet-parts';

interface SheetProps<T> {
  p: Printable<T>;
  paper: Paper;
}

const TITLES = {
  FINAL: 'title',
  DEPOSIT: 'depositTitle',
  CREDIT_NOTE: 'creditTitle',
  PROFORMA: 'proformaTitle',
} as const satisfies Record<PrintInvoice['type'], DocumentWord<'INVOICE'>>;

export function InvoiceSheet({ p, paper }: SheetProps<PrintInvoice>) {
  const { document: d, settings } = p;
  const w = (k: DocumentWord<'INVOICE'>) =>
    documentWord(settings, 'INVOICE', k);
  const on = (k: DocumentPart<'INVOICE'>) =>
    documentShows(settings, 'INVOICE', k);
  const form = settings.forms.INVOICE;
  const narrow = isNarrow(paper);
  const credit = d.type === 'CREDIT_NOTE';
  const draft = d.number === null && d.type !== 'PROFORMA';
  const owed = Number(d.balance) > 0;
  const settled = !draft && d.type !== 'PROFORMA' && !credit && !owed;
  const address = on('address') ? d.customer.address : null;
  const items = d.lines.reduce(
    (s, l) => s + Math.round(Number(l.total) * 100),
    0,
  );
  return (
    <Sheet
      settings={settings}
      paper={paper}
      label={`${w(TITLES[d.type])} ${d.number ?? ''}`.trim()}
      footer={
        <>
          {on('signature') && (
            <div className="flex gap-[3em] pb-[1.6em]">
              <SignLine label={w('signature')} />
              {!narrow && <div className="flex-1" />}
            </div>
          )}
          {on('footer') && (
            <SheetFooter settings={settings} text={form.footer} />
          )}
        </>
      }
    >
      <SheetHeader
        p={p}
        paper={paper}
        title={w(TITLES[d.type])}
        facts={[
          [w('number'), d.number ?? (draft ? w('draft') : null)],
          [w('date'), day(d.date)],
          [w('due'), on('due') && d.dueDate && owed ? day(d.dueDate) : null],
          [w('order'), d.orderNumber],
          [w('credits'), d.credits],
        ]}
        stamp={on('stamp') && settled ? w('paidStamp') : null}
      />
      <div className="grid gap-[1.4em] py-[1.4em]">
        <div
          className={`grid gap-[1.4em] ${narrow ? '' : 'grid-cols-[repeat(2,minmax(0,1fr))]'}`}
        >
          <Party
            title={w('billTo')}
            party={d.customer}
            email={on('email')}
            phone={on('phone')}
            address={address}
          />
          {on('payment') && d.paymentMethod && (
            <section className={narrow ? '' : 'text-right'}>
              <SmallTitle>{w('payment')}</SmallTitle>
              <p>{PAYMENT_METHOD_LABELS[d.paymentMethod]}</p>
            </section>
          )}
        </div>
        {on('intro') && <Words>{form.intro}</Words>}
        <LinesTable
          lines={d.lines}
          words={{
            item: w('item'),
            quantity: w('quantity'),
            unitPrice: w('unitPrice'),
            amount: w('amount'),
          }}
          details={on('details')}
          includes={on('includes') ? w('includes') : null}
          extras={d.extras}
          unitPrice={on('unitPrice') && !narrow}
          amount
          tick={false}
        />
        <Totals
          rows={[
            ...(d.charges.length || d.deposit
              ? [
                  {
                    label: w('subtotal'),
                    amount: usd((items / 100).toFixed(2)),
                  },
                ]
              : []),
            ...d.charges.map((c) => ({
              label: c.label,
              amount: usd(c.amount),
            })),
            ...(d.deposit
              ? [
                  {
                    label: `${w('deposit')} (${d.deposit.number})`,
                    amount: `− ${usd(d.deposit.amount)}`,
                  },
                ]
              : []),
            { label: w('total'), amount: usd(d.total) },
            ...(on('tax')
              ? d.taxes.map((t) => ({
                  label: `${w('tax')} ${t.name}`,
                  amount: usd(t.amount),
                  muted: true,
                }))
              : []),
            ...(Number(d.discount) > 0
              ? [{ label: w('discount'), amount: `− ${usd(d.discount)}` }]
              : []),
            ...(Number(d.paid) > 0 && !credit
              ? [{ label: w('paid'), amount: `− ${usd(d.paid)}` }]
              : []),
          ]}
          strong={{
            label: credit ? w('toRefund') : w('balance'),
            amount: usd(d.balance),
            note:
              on('currency') && d.currency && owed
                ? `${w('total')}: ${inCurrency(d.currency.total, d.currency.code)}`
                : null,
          }}
        />
        {on('payTo') && owed && !credit && (
          <section className="break-inside-avoid">
            <SmallTitle>{w('payTo')}</SmallTitle>
            <p className="font-semibold tabular-nums">
              {p.store.transferPhone}
            </p>
            {p.store.transferInstructions && (
              <p className="text-[0.9em]">{p.store.transferInstructions}</p>
            )}
          </section>
        )}
      </div>
    </Sheet>
  );
}

export function ReceiptSheet({ p, paper }: SheetProps<PrintReceipt>) {
  const { document: d, settings } = p;
  const w = (k: DocumentWord<'RECEIPT'>) =>
    documentWord(settings, 'RECEIPT', k);
  const on = (k: DocumentPart<'RECEIPT'>) =>
    documentShows(settings, 'RECEIPT', k);
  const form = settings.forms.RECEIPT;
  const refund = d.type === 'REFUND';
  const title = w(refund ? 'refundTitle' : 'title');
  const facts = [
    [w('method'), d.method === 'CASH' ? w('cash') : w('transfer')],
    [w('for'), d.documents.join(', ')],
    [w('order'), on('order') ? d.orderNumber : null],
    [
      w('balance'),
      on('balance') && Number(d.balance) > 0 && !refund ? usd(d.balance) : null,
    ],
  ] as const;
  return (
    <Sheet
      settings={settings}
      paper={paper}
      label={`${title} ${d.number}`}
      footer={
        <>
          {on('signature') && (
            <div className="flex gap-[3em] pb-[1.6em]">
              <SignLine label={w('signature')} />
              {!isNarrow(paper) && <div className="flex-1" />}
            </div>
          )}
          {on('footer') && (
            <SheetFooter settings={settings} text={form.footer} />
          )}
        </>
      }
    >
      <SheetHeader
        p={p}
        paper={paper}
        title={title}
        facts={[
          [w('number'), d.number],
          [w('date'), day(d.date)],
        ]}
      />
      <div className="grid gap-[1.4em] py-[1.4em]">
        <Party
          title={w(refund ? 'refundedTo' : 'receivedFrom')}
          party={d.customer}
          email={on('email')}
          phone={on('phone')}
          address={null}
        />
        {on('intro') && <Words>{form.intro}</Words>}
        <div className="rounded-[0.6em] border-l-[0.5em] border-[var(--sheet-accent)] bg-[var(--forgea-color-surface)] p-[1.2em]">
          <SmallTitle>{w('amount')}</SmallTitle>
          <p className="font-display text-[2.8em] leading-none font-extrabold tabular-nums">
            {usd(d.amount)}
          </p>
          {on('inWords') && (
            <p className="pt-[0.6em]">
              <span className="text-[var(--forgea-color-text-muted)]">
                {w('inWords')}:{' '}
              </span>
              {dollarsInWords(d.amount)}
            </p>
          )}
        </div>
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-[1.6em] gap-y-[0.4em]">
          {facts.map(
            ([k, v]) =>
              v && (
                <div key={k} className="contents">
                  <dt className="text-[var(--forgea-color-text-muted)]">{k}</dt>
                  <dd className="font-semibold">{v}</dd>
                </div>
              ),
          )}
        </dl>
      </div>
    </Sheet>
  );
}

export function DeliverySheet({ p, paper }: SheetProps<PrintDelivery>) {
  const { document: d, settings } = p;
  const w = (k: DocumentWord<'DELIVERY'>) =>
    documentWord(settings, 'DELIVERY', k);
  const on = (k: DocumentPart<'DELIVERY'>) =>
    documentShows(settings, 'DELIVERY', k);
  const form = settings.forms.DELIVERY;
  const narrow = isNarrow(paper);
  return (
    <Sheet
      settings={settings}
      paper={paper}
      label={`${w('title')} ${d.orderNumber}`}
      footer={
        <>
          {on('signature') && (
            <div
              className={`flex pb-[1.6em] ${narrow ? 'flex-col gap-[0.6em]' : 'gap-[2em]'}`}
            >
              <SignLine label={w('preparedBy')} />
              <SignLine label={w('receivedBy')} />
              <SignLine label={w('signature')} />
            </div>
          )}
          {on('footer') && (
            <SheetFooter settings={settings} text={form.footer} />
          )}
        </>
      }
    >
      <SheetHeader
        p={p}
        paper={paper}
        title={w('title')}
        facts={[
          [w('order'), d.orderNumber],
          [w('date'), day(d.date)],
          [w('ordered'), day(d.orderedOn)],
          [w('pieces'), String(d.pieces)],
        ]}
        stamp={d.rush ? w('rush') : null}
      />
      <div className="grid gap-[1.4em] py-[1.4em]">
        <div
          className={`grid gap-[1.4em] ${narrow ? '' : 'grid-cols-[repeat(2,minmax(0,1fr))]'}`}
        >
          <Party
            title={w('deliverTo')}
            party={d.customer}
            email={on('email')}
            phone={on('phone')}
            address={d.delivery ? d.customer.address : w('pickup')}
          />
          {on('payment') && (
            <section className={narrow ? '' : 'text-right'}>
              <SmallTitle>{w('payment')}</SmallTitle>
              <p>{PAYMENT_METHOD_LABELS[d.paymentMethod]}</p>
            </section>
          )}
        </div>
        {on('notes') && d.notes && (
          <section className="rounded-[0.4em] border border-[var(--forgea-color-border)] p-[0.8em]">
            <SmallTitle>{w('notes')}</SmallTitle>
            <p dir="auto">{d.notes}</p>
          </section>
        )}
        {on('intro') && <Words>{form.intro}</Words>}
        <LinesTable
          lines={d.lines}
          words={{
            item: w('item'),
            quantity: w('quantity'),
            amount: w('amount'),
            tick: w('packed'),
          }}
          details={on('details')}
          unitPrice={false}
          amount={on('prices')}
          tick={on('packed')}
        />
        {on('collect') && (
          <Totals
            rows={
              on('prices')
                ? d.charges.map((c) => ({
                    label: c.label,
                    amount: usd(c.amount),
                  }))
                : []
            }
            strong={
              Number(d.collect) > 0
                ? {
                    label: w('collect'),
                    amount: usd(d.collect),
                    note: d.collectInCurrency
                      ? inCurrency(
                          d.collectInCurrency.amount,
                          d.collectInCurrency.code,
                        )
                      : null,
                  }
                : {
                    label: w(
                      d.collectState === 'LATER'
                        ? 'payLater'
                        : 'nothingToCollect',
                    ),
                    amount: usd('0.00'),
                  }
            }
            after={
              on('share') && Number(d.collect) > 0 && Number(d.keeps) > 0
                ? [
                    { label: w('keeps'), amount: usd(d.keeps) },
                    { label: w('toStudio'), amount: usd(d.toStudio) },
                  ]
                : []
            }
          />
        )}
      </div>
    </Sheet>
  );
}

export function LabelSheet({ p, paper }: SheetProps<PrintDelivery>) {
  const { document: d, settings, store } = p;
  const w = (k: DocumentWord<'LABEL'>) => documentWord(settings, 'LABEL', k);
  const on = (k: DocumentPart<'LABEL'>) => documentShows(settings, 'LABEL', k);
  const form = settings.forms.LABEL;
  const { business, look } = settings;
  return (
    <Sheet
      settings={{
        ...settings,
        look: { ...look, logoAlign: 'center' },
      }}
      paper={paper}
      tight
      label={`${w('deliverTo')} ${d.customer.name}`}
      footer={
        <>
          {on('handle') && (
            <p className="rounded-[0.4em] border-[0.2em] border-[var(--forgea-color-text)] py-[0.4em] text-center font-display text-[1.3em] font-extrabold tracking-wide uppercase">
              {w('handle')}
            </p>
          )}
          {on('footer') && form.footer && (
            <div className="pt-[0.6em] text-[0.9em]">
              <Words>{form.footer}</Words>
            </div>
          )}
        </>
      }
    >
      <SheetHeader
        p={{
          ...p,
          settings: {
            ...settings,
            // Room for the address and what to collect: a smaller logo, which says the name.
            look: {
              ...look,
              logoWidthMm: Math.min(
                look.logoWidthMm,
                PAPERS[paper].width * 0.38,
              ),
            },
            // Who it comes from is said once, below the address.
            business: on('from')
              ? {
                  ...business,
                  tagline: '',
                  name: look.logo === 'full' ? '' : business.name,
                }
              : {
                  name: '',
                  tagline: '',
                  address: '',
                  phone: ' ',
                  email: '',
                  website: '',
                  taxNumber: '',
                },
          },
        }}
        paper={paper}
        title={d.orderNumber}
        facts={[]}
        stamp={d.rush ? w('rush') : null}
      />
      <div className="grid gap-[1em] py-[1em]">
        {on('phone') || d.customer.address ? (
          <Party
            big
            title={w('deliverTo')}
            party={d.customer}
            email={false}
            phone={on('phone')}
            address={d.delivery ? d.customer.address : w('pickup')}
          />
        ) : null}
        {on('notes') && d.notes && (
          <section>
            <SmallTitle>{w('notes')}</SmallTitle>
            <p dir="auto">{d.notes}</p>
          </section>
        )}
        {on('items') && (
          <p className="text-[0.95em]">
            {d.lines.map((l) => `${l.quantity} × ${l.name}`).join(', ')}
          </p>
        )}
        <div className="grid grid-cols-[repeat(2,minmax(0,1fr))] gap-[1em]">
          {on('pieces') && (
            <section>
              <SmallTitle>{w('pieces')}</SmallTitle>
              <p className="font-display text-[1.6em] leading-none font-extrabold">
                {d.pieces}
              </p>
            </section>
          )}
          {on('collect') && (
            <section className="rounded-[0.4em] border-l-[0.4em] border-[var(--sheet-accent)] bg-[var(--forgea-color-surface)] p-[0.6em]">
              {Number(d.collect) > 0 ? (
                <>
                  <SmallTitle>{w('collect')}</SmallTitle>
                  <p className="font-display text-[1.6em] leading-none font-extrabold tabular-nums">
                    {usd(d.collect)}
                  </p>
                  {d.collectInCurrency && (
                    <p className="pt-[0.3em] tabular-nums">
                      {inCurrency(
                        d.collectInCurrency.amount,
                        d.collectInCurrency.code,
                      )}
                    </p>
                  )}
                </>
              ) : (
                <p className="font-semibold">
                  {w(
                    d.collectState === 'LATER'
                      ? 'payLater'
                      : 'nothingToCollect',
                  )}
                </p>
              )}
            </section>
          )}
        </div>
        {on('collect') &&
          on('share') &&
          Number(d.collect) > 0 &&
          Number(d.keeps) > 0 && (
            <p className="-mt-[0.4em] flex flex-wrap justify-between gap-x-[1em] text-[0.9em] leading-tight tabular-nums">
              <span>
                {w('keeps')} {usd(d.keeps)}
              </span>
              <span className="font-semibold">
                {w('toStudio')} {usd(d.toStudio)}
              </span>
            </p>
          )}
        {on('from') && (
          <p className="sr-only">
            {w('from')}: {business.name} {business.phone || store.phone}
          </p>
        )}
      </div>
    </Sheet>
  );
}
