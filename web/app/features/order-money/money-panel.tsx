import {
  type MoneyReceived,
  type OrderMoney,
  PaymentMethod,
  SHARE_BASES,
  SHARE_REASONS,
  type ShareBase,
  ShareReason,
  type ShareView,
} from '@forgea/types';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button, buttonClass } from '~/components/ui/button';
import { CheckboxField, Field, SelectField } from '~/components/ui/field';
import { useCan } from '~/features/admin/access';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';
import { studioToday } from '~/lib/studio-time';

const cents = (v: string | null) => Math.round(Number(v ?? 0) * 100);
const usd = (c: number) => (c / 100).toFixed(2);

type Open = 'receive' | 'discount' | 'cost' | 'share' | null;

/** A save's answer: `received` only from Receive money. */
type StepResult =
  | SaveResult
  | {
      ok: true;
      received: MoneyReceived;
      error?: undefined;
      errors?: undefined;
    };

/**
 * Everything that came in and went out of one order, as one sum: what the customer paid, what
 * it cost, who got what, and what is left for Forgea. Each step is one short form.
 */
export function MoneyPanel(props: {
  money: OrderMoney;
  /** The page's one-time key: a form sent twice counts once. */
  requestKey: string;
}) {
  // The steps start afresh with each new key, which comes with the save's own refresh, so
  // the receive form is gone before it could say what it recorded: its answer is read here,
  // through its fetcher's key. An answer already there when the page opened is an old one.
  const fetcher = useFetcher<StepResult>({ key: receiveKey(props.money) });
  const old = useRef(fetcher.data);
  const [received, setReceived] = useState<MoneyReceived | null>(null);
  useEffect(() => {
    const answer = fetcher.data;
    if (fetcher.state !== 'idle' || !answer || answer === old.current) return;
    old.current = answer;
    if ('received' in answer) setReceived(answer.received);
  }, [fetcher.state, fetcher.data]);
  return (
    <MoneySteps
      key={props.requestKey}
      {...props}
      received={received}
      setReceived={setReceived}
    />
  );
}

const receiveKey = (m: OrderMoney) => `money-receive:${m.orderId}`;

function MoneySteps({
  money: m,
  requestKey,
  received,
  setReceived,
}: {
  money: OrderMoney;
  requestKey: string;
  received: MoneyReceived | null;
  setReceived: (received: MoneyReceived | null) => void;
}) {
  const can = useCan();
  const [open, setOpen] = useState<Open>(null);
  const manage = can('people.manage') && !m.cancelled;
  const receive = can('payments.record') && m.invoiced && !m.cancelled;
  const toggle = (what: Open) => {
    setReceived(null);
    setOpen(open === what ? null : what);
  };
  const steps: { key: Open; label: string; show: boolean }[] = [
    { key: 'receive', label: 'Receive money', show: receive },
    {
      key: 'discount',
      label: 'Give a discount',
      show: can('books.manage') && !m.cancelled && cents(m.openInvoices) > 0,
    },
    { key: 'cost', label: 'Add a cost', show: manage },
    { key: 'share', label: 'Give a share', show: manage },
  ];
  // A saved form closes: what it did is in the sum.
  const done = () => setOpen(null);
  return (
    <Panel title="Money and shares" anchor="order-money">
      <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-2 text-sm">
        <Row label="The order" amount={m.total} />
        {m.extras.map((e) => (
          <Row
            key={e.id}
            label={
              <Link
                to={`/admin/accounting/invoices/${e.id}`}
                className="underline underline-offset-4"
              >
                {e.label}
              </Link>
            }
            hint="charged on top"
            amount={e.amount}
          />
        ))}
        {m.discounts.map((d) => (
          <Row
            key={d.id}
            label={
              <Link
                to={`/admin/accounting/invoices/${d.id}`}
                className="underline underline-offset-4"
              >
                {d.label}
              </Link>
            }
            hint="discount"
            amount={d.amount}
            minus
          />
        ))}
        {cents(m.keeps) > 0 && (
          <Row label="Kept by the delivery company" amount={m.keeps} minus />
        )}
        {m.costs.map((c) => (
          <Row
            key={c.id}
            label={c.label}
            hint={
              c.part
                ? 'from the parts'
                : c.entry
                  ? `paid, ${c.entry.number}`
                  : 'not booked'
            }
            amount={c.amount}
            minus
            action={
              manage && (
                <Quick intent="money-cost-remove" id={c.id}>
                  Remove
                </Quick>
              )
            }
          />
        ))}
        {m.shares.map((s) => (
          <ShareRow
            key={s.id}
            share={s}
            manage={manage}
            requestKey={requestKey}
          />
        ))}
        <Total label="Left for Forgea" amount={m.left} />
        {m.making !== null && (
          <>
            <Row label="To make it" hint="estimated" amount={m.making} minus />
            <Total label="Profit" amount={m.profit ?? '0.00'} />
          </>
        )}
      </dl>
      <p className="text-sm text-text-muted">
        Paid so far: <Money amount={m.received} />
        {cents(m.owed) > 0 && (
          <span className="text-warning">
            {' '}
            · <Money amount={m.owed} /> still owed
          </span>
        )}
        {!m.invoiced && ' · post the invoice to record what they pay'}
      </p>
      <div className="flex flex-wrap gap-2">
        {steps
          .filter((s) => s.show)
          .map((s) => (
            <Button
              key={s.key}
              variant="secondary"
              aria-expanded={open === s.key}
              onClick={() => toggle(s.key)}
            >
              {s.label}
            </Button>
          ))}
      </div>
      {received && (
        <ReceivedCard received={received} close={() => setReceived(null)} />
      )}
      {open === 'receive' && (
        <ReceiveForm money={m} requestKey={requestKey} done={done} />
      )}
      {open === 'discount' && (
        <DiscountForm money={m} requestKey={requestKey} done={done} />
      )}
      {open === 'cost' && (
        <CostForm money={m} requestKey={requestKey} done={done} />
      )}
      {open === 'share' && (
        <ShareForm money={m} requestKey={requestKey} done={done} />
      )}
    </Panel>
  );
}

function Row({
  label,
  hint,
  amount,
  minus = false,
  action,
}: {
  label: ReactNode;
  hint?: string;
  amount: string;
  minus?: boolean;
  action?: ReactNode;
}) {
  return (
    <>
      <dt className="min-w-0 break-words">
        {label}
        {hint && <span className="text-text-muted"> · {hint}</span>}
        {action && <span className="ml-2 inline-block">{action}</span>}
      </dt>
      <dd className="text-right tabular-nums">
        {minus && '− '}
        <Money amount={amount} />
      </dd>
    </>
  );
}

function Total({ label, amount }: { label: string; amount: string }) {
  return (
    <>
      <dt className="border-t border-border pt-2 font-semibold">{label}</dt>
      <dd
        className={`border-t border-border pt-2 text-right font-semibold tabular-nums ${
          cents(amount) < 0 ? 'text-danger' : ''
        }`}
      >
        <Money amount={amount} />
      </dd>
    </>
  );
}

/** A small button that does one thing to one row. */
function Quick({
  intent,
  id,
  fields = {},
  children,
}: {
  intent: string;
  id: string;
  fields?: Record<string, string>;
  children: ReactNode;
}) {
  const fetcher = useFetcher<SaveResult>();
  return (
    <fetcher.Form method="post" className="inline">
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="id" value={id} />
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <button
        type="submit"
        disabled={fetcher.state !== 'idle'}
        className="text-text-muted underline underline-offset-4 hover:text-text"
      >
        {children}
      </button>
      {fetcher.data?.error && (
        <span role="alert" className="ml-2 text-danger">
          {fetcher.data.error}
        </span>
      )}
    </fetcher.Form>
  );
}

function ShareRow({
  share: s,
  manage,
  requestKey,
}: {
  share: ShareView;
  manage: boolean;
  requestKey: string;
}) {
  const pay = (paidFrom: string) => ({
    shareId: s.id,
    personId: s.person.id,
    paidFrom,
    date: studioToday(),
    requestKey,
  });
  return (
    <Row
      label={
        <Link
          to={`/admin/people/${s.person.id}`}
          className="underline underline-offset-4"
        >
          {s.person.name}
        </Link>
      }
      hint={[
        s.reason === ShareReason.OTHER && s.note
          ? s.note
          : SHARE_REASONS[s.reason].toLowerCase(),
        s.percent && s.base ? `${s.percent}% of ${SHARE_BASES[s.base]}` : '',
        s.paid ? `paid ${s.paid.date}` : 'not paid yet',
      ]
        .filter(Boolean)
        .join(', ')}
      amount={s.amount}
      minus
      action={
        manage &&
        (s.paid ? (
          <Quick intent="money-unpay" id={s.id}>
            Undo the payment
          </Quick>
        ) : (
          <span className="inline-flex flex-wrap gap-x-3">
            <Quick intent="money-pay" id={s.id} fields={pay('CASH')}>
              Pay cash
            </Quick>
            <Quick intent="money-pay" id={s.id} fields={pay('BANK')}>
              Pay by transfer
            </Quick>
            <Quick intent="money-share-remove" id={s.id}>
              Remove
            </Quick>
          </span>
        ))
      }
    />
  );
}

interface FormProps {
  money: OrderMoney;
  requestKey: string;
  done: () => void;
}

/** A step's form: one intent, the one-time key, and closed once saved. */
function StepForm({
  intent,
  requestKey,
  done,
  fetcherKey,
  submit,
  children,
}: {
  intent: string;
  requestKey: string;
  done: () => void;
  /** Lets the panel read the answer once this form is gone. */
  fetcherKey?: string;
  submit: string;
  children: (errors: Partial<Record<string, string>>) => ReactNode;
}) {
  const fetcher = useFetcher<StepResult>({ key: fetcherKey });
  const ok = fetcher.state === 'idle' && fetcher.data?.ok === true;
  useEffect(() => {
    if (ok) done();
  }, [ok, done]);
  return (
    <fetcher.Form
      method="post"
      className="grid grid-cols-1 gap-3 rounded-md border border-border p-4"
    >
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="requestKey" value={requestKey} />
      {children(fetcher.data?.errors ?? {})}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={fetcher.state !== 'idle'}>
          {submit}
        </Button>
        <SaveStatus state={fetcher.state} result={fetcher.data} />
      </div>
    </fetcher.Form>
  );
}

const DayField = () => (
  <Field
    label="Date"
    name="date"
    type="date"
    required
    max={studioToday()}
    defaultValue={studioToday()}
  />
);

/** What the customer gave: their invoice is paid first, anything above it charged on top. */
function ReceiveForm({ money: m, requestKey, done }: FormProps) {
  const [amount, setAmount] = useState(m.openInvoices);
  const extra = cents(amount) - cents(m.openInvoices);
  return (
    <StepForm
      intent="money-receive"
      requestKey={requestKey}
      fetcherKey={receiveKey(m)}
      done={done}
      submit="Record it"
    >
      {(errors) => (
        <>
          <Field
            label="They gave (USD)"
            name="amount"
            inputMode="decimal"
            required
            value={amount}
            onChange={(e) => setAmount(e.currentTarget.value)}
            error={errors['amount']}
            hint={`$${m.openInvoices} is owed; type more if they paid more`}
          />
          {extra > 0 && (
            <fieldset className="grid gap-3 rounded-md border-l-4 border-accent bg-surface p-3">
              <legend className="sr-only">The extra</legend>
              <p className="text-sm font-semibold">
                ${usd(extra)} more than they owe
              </p>
              <SelectField
                label="The extra is for"
                name="extraFor"
                defaultValue="DELIVERY"
                error={errors['extraFor']}
              >
                <option value="DELIVERY">The delivery</option>
                <option value="GOODS">The pieces, or a tip</option>
              </SelectField>
              <Field
                label="What the invoice says"
                name="extraLabel"
                defaultValue="Extra for the delivery"
                error={errors['extraLabel']}
              />
            </fieldset>
          )}
          <MethodChoice
            // Starts at how they said they pay: a transfer order, a transfer.
            initial={
              m.paymentMethod === PaymentMethod.TRANSFER ? 'BANK' : 'CASH'
            }
          />
          <DayField />
          {m.customerEmail && (
            <CheckboxField
              label={`Email the invoice to ${m.customerEmail}`}
              name="emailInvoice"
              defaultChecked
              hint="With this payment on it, and what is still to pay"
            />
          )}
        </>
      )}
    </StepForm>
  );
}

const METHODS = [
  { value: 'CASH', label: 'Cash' },
  { value: 'BANK', label: 'Money transfer' },
] as const;

/** How the money came: one tap, never a list to open. */
function MethodChoice({ initial }: { initial: 'CASH' | 'BANK' }) {
  const [method, setMethod] = useState<'CASH' | 'BANK'>(initial);
  return (
    <fieldset className="grid gap-1">
      <legend className="mb-1 text-sm font-medium">How they paid</legend>
      <input type="hidden" name="method" value={method} />
      <div role="radiogroup" aria-label="How they paid" className="flex gap-2">
        {METHODS.map((o) => (
          <Button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={method === o.value}
            variant={method === o.value ? 'primary' : 'secondary'}
            className="flex-1"
            onClick={() => setMethod(o.value)}
          >
            {o.label}
          </Button>
        ))}
      </div>
    </fieldset>
  );
}

/** Taken off what they still owe: part of it, or all the rest. */
function DiscountForm({ money: m, requestKey, done }: FormProps) {
  return (
    <StepForm
      intent="money-discount"
      requestKey={requestKey}
      done={done}
      submit="Give the discount"
    >
      {(errors) => (
        <>
          <Field
            label="Take off (USD)"
            name="amount"
            inputMode="decimal"
            required
            defaultValue={m.openInvoices}
            error={errors['amount']}
            hint={`$${m.openInvoices} is still owed: all of it forgives the rest`}
          />
          <Field
            label="Why"
            name="reason"
            required
            defaultValue="Discount"
            hint="Said on the credit note"
            error={errors['reason']}
          />
          <DayField />
        </>
      )}
    </StepForm>
  );
}

/** Something the order cost besides making it. */
function CostForm({ money: m, requestKey, done }: FormProps) {
  const [partId, setPartId] = useState('');
  const part = m.parts.find((p) => p.id === partId);
  return (
    <StepForm
      intent="money-cost"
      requestKey={requestKey}
      done={done}
      submit="Add the cost"
    >
      {(errors) => (
        <>
          {m.parts.length > 0 && (
            <SelectField
              label="What"
              name="partId"
              value={partId}
              onChange={(e) => setPartId(e.currentTarget.value)}
              error={errors['partId']}
            >
              <option value="">Something else…</option>
              {m.parts.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (${Number(p.unitCost).toFixed(2)} a {p.unit},{' '}
                  {p.onHand} on the shelf)
                </option>
              ))}
            </SelectField>
          )}
          {part ? (
            <Field
              label={`How many (${part.unit})`}
              name="quantity"
              inputMode="decimal"
              required
              defaultValue="1"
              error={errors['quantity']}
            />
          ) : (
            <>
              <Field
                label="What it is"
                name="label"
                required
                placeholder="e.g. Screws, a taxi"
                error={errors['label']}
              />
              <Field
                label="It cost (USD)"
                name="amount"
                inputMode="decimal"
                required
                error={errors['amount']}
              />
              <SelectField
                label="Paid"
                name="paidFrom"
                defaultValue="CASH"
                hint="Paid now, it is booked as an expense"
              >
                <option value="CASH">In cash</option>
                <option value="BANK">By transfer</option>
                <option value="">Already paid and booked: only count it</option>
              </SelectField>
              <DayField />
            </>
          )}
          <CheckboxField
            label="Show it on the invoice"
            name="onInvoice"
            hint="Named under the items, without an amount"
          />
        </>
      )}
    </StepForm>
  );
}

/** Someone's part of the order: an amount or a percentage, paid now or owed to them. */
function ShareForm({ money: m, requestKey, done }: FormProps) {
  const [who, setWho] = useState(m.people[0]?.id ?? 'new');
  const person = m.people.find((p) => p.id === who);
  const [how, setHow] = useState<'AMOUNT' | 'PERCENT'>(
    person?.percent ? 'PERCENT' : 'AMOUNT',
  );
  const [percent, setPercent] = useState(person?.percent ?? '10');
  const [base, setBase] = useState<ShareBase>(person?.base ?? 'GOODS');
  const choose = (id: string) => {
    setWho(id);
    const p = m.people.find((x) => x.id === id);
    if (!p?.percent || !p.base) return;
    setHow('PERCENT');
    setPercent(p.percent);
    setBase(p.base);
  };
  const of = m.bases[base];
  const comes =
    of === null ? null : usd(Math.round((cents(of) * Number(percent)) / 100));
  return (
    <StepForm
      intent="money-share"
      requestKey={requestKey}
      done={done}
      submit="Give the share"
    >
      {(errors) => (
        <>
          <SelectField
            label="Who"
            name="personId"
            value={who}
            onChange={(e) => choose(e.currentTarget.value)}
            error={errors['personId']}
          >
            {m.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
            <option value="new">Someone new…</option>
          </SelectField>
          {who === 'new' && (
            <Field
              label="Their name"
              name="newPerson"
              required
              error={errors['newPerson']}
            />
          )}
          <SelectField label="For" name="reason" defaultValue="SALE">
            {Object.entries(SHARE_REASONS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
          <SelectField
            label="How much"
            name="how"
            value={how}
            onChange={(e) => setHow(e.currentTarget.value as typeof how)}
          >
            <option value="AMOUNT">An amount</option>
            <option value="PERCENT">A percentage</option>
          </SelectField>
          {how === 'AMOUNT' ? (
            <Field
              label="Amount (USD)"
              name="amount"
              inputMode="decimal"
              required
              error={errors['amount']}
            />
          ) : (
            <>
              <Field
                label="Percent"
                name="percent"
                inputMode="decimal"
                required
                value={percent}
                onChange={(e) => setPercent(e.currentTarget.value)}
                error={errors['percent']}
              />
              <SelectField
                label="Of"
                name="base"
                value={base}
                onChange={(e) => setBase(e.currentTarget.value as ShareBase)}
                error={errors['base']}
                hint={comes === null ? undefined : `Comes to $${comes}`}
              >
                {(Object.keys(SHARE_BASES) as ShareBase[])
                  .filter((b) => m.bases[b] !== null)
                  .map((b) => (
                    <option key={b} value={b}>
                      {SHARE_BASES[b]} (${m.bases[b]})
                    </option>
                  ))}
              </SelectField>
            </>
          )}
          <Field label="Note (optional)" name="note" />
          <SelectField label="Paid" name="paidFrom" defaultValue="">
            <option value="">Not yet: we owe it to them</option>
            <option value="CASH">Yes, in cash</option>
            <option value="BANK">Yes, by transfer</option>
          </SelectField>
          <DayField />
        </>
      )}
    </StepForm>
  );
}

/**
 * Right after money is recorded: its papers, one tap each (a receipt per payment, the invoice
 * as it now stands), and where the invoice was emailed.
 */
function ReceivedCard({
  received: r,
  close,
}: {
  received: MoneyReceived;
  close: () => void;
}) {
  return (
    <section
      aria-label="Money recorded"
      className="grid gap-3 rounded-md border-l-4 border-success bg-surface p-4"
    >
      <p className="text-sm font-semibold">
        Money recorded
        {r.emailedTo && (
          <span className="font-normal text-text-muted">
            {' '}
            · invoice emailed to {r.emailedTo}
          </span>
        )}
      </p>
      <div className="flex flex-wrap gap-2">
        {r.receipts.map((id, n) => (
          <Link
            key={id}
            to={`/admin/print/receipt/${id}`}
            target="_blank"
            rel="noopener"
            className={buttonClass(n === 0 ? 'primary' : 'secondary')}
          >
            {r.receipts.length > 1
              ? `Print receipt ${n + 1} of ${r.receipts.length}`
              : 'Print receipt'}
          </Link>
        ))}
        {r.invoiceId && (
          <Link
            to={`/admin/print/invoice/${r.invoiceId}`}
            target="_blank"
            rel="noopener"
            className={buttonClass('secondary')}
          >
            Print invoice
          </Link>
        )}
        <Button variant="quiet" onClick={close}>
          Done
        </Button>
      </div>
    </section>
  );
}
