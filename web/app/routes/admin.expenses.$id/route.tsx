import {
  EXPENSE_EVERY,
  type ExpenseAccount,
  type ExpenseDetail,
  type ExpenseEvery,
} from '@forgea/types';
import { PayExpenseDto, SaveExpenseDto } from '@forgea/validation';
import { randomUUID } from 'node:crypto';
import { useState } from 'react';
import { data, Link, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { useCan } from '~/features/admin/access';
import {
  AdminHeader,
  Panel,
  SaveStatus,
  ViewOnly,
} from '~/features/admin/admin-ui';
import { DeleteRecord } from '~/features/admin/delete-record';
import { SmartButtons } from '~/features/admin/smart-buttons';
import {
  checked,
  type SaveResult,
  save,
  saveNew,
  text,
} from '~/features/admin/staff.server';
import { apiContext } from '~/lib/request.server';
import { studioToday } from '~/lib/studio-time';
import type { Route } from './+types/route';

/** One expense, or a new one at /admin/expenses/new. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [accounts, expense] = await Promise.all([
    api.get<ExpenseAccount[]>('/expenses/accounts'),
    params.id === 'new'
      ? null
      : api.get<ExpenseDetail>(`/expenses/${encodeURIComponent(params.id)}`),
  ]);
  if (expense && !expense.ok)
    throw new Response(expense.message, { status: expense.status });
  if (!accounts.ok)
    throw new Response(accounts.message, { status: accounts.status });
  return {
    requestKey: randomUUID(),
    accounts: accounts.data,
    expense: expense?.data ?? null,
  };
}

/** save | pay | unpay */
export async function action({ request, params, context }: Route.ActionArgs) {
  const form = await request.formData();
  const api = context.get(apiContext);
  const intent = form.get('intent');
  const path = `/expenses/${encodeURIComponent(params.id)}`;
  if (intent === 'pay')
    return save(
      PayExpenseDto,
      {
        requestKey: text(form, 'requestKey'),
        amount: text(form, 'amount'),
        paidFrom: text(form, 'paidFrom'),
        date: text(form, 'date'),
      },
      (dto) => api.post(`${path}/payments`, dto),
    );
  if (intent === 'unpay') {
    const r = await api.delete(
      `${path}/payments/${encodeURIComponent(text(form, 'id') ?? '')}`,
    );
    return r.ok
      ? data<SaveResult>({ ok: true })
      : data<SaveResult>({ error: r.message }, { status: r.status });
  }
  const isNew = params.id === 'new';
  return saveNew(
    SaveExpenseDto,
    {
      name: text(form, 'name'),
      every: text(form, 'every'),
      amount: text(form, 'amount'),
      accountId: text(form, 'accountId'),
      paidFrom: text(form, 'paidFrom'),
      dueOn: text(form, 'dueOn'),
      note: text(form, 'note'),
      active: checked(form, 'active'),
    },
    (dto) =>
      isNew
        ? api.post<ExpenseDetail>('/expenses', dto)
        : api.put<ExpenseDetail>(path, dto),
    (saved) => (isNew ? `/admin/expenses/${saved.id}` : null),
  );
}

export default function Expense({ loaderData }: Route.ComponentProps) {
  const { expense: e, accounts, requestKey } = loaderData;
  const manage = useCan()('books.manage');
  return (
    <>
      <AdminHeader
        title={e?.name ?? 'Add an expense'}
        intro={
          e
            ? `$${e.amount}, ${EXPENSE_EVERY[e.every].label.toLowerCase()}.`
            : 'A subscription, a yearly fee, or something paid once.'
        }
        trail={[{ label: 'Expenses', to: '/admin/expenses' }]}
      />
      {e && (
        <SmartButtons
          label="In figures"
          buttons={[
            {
              label: 'Next due',
              value: e.active ? (e.dueOn ?? 'Nothing to come') : 'Off',
              hint:
                e.state === 'LATE'
                  ? 'late'
                  : e.state === 'SOON'
                    ? 'soon'
                    : undefined,
            },
            { label: 'A month', value: <Money amount={e.perMonth} /> },
            { label: 'A year', value: <Money amount={e.perYear} /> },
            {
              label: 'Paid this year',
              value: <Money amount={e.paidThisYear} />,
            },
          ]}
        />
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <ViewOnly editable={manage}>
          <ExpenseForm key={e?.id ?? 'new'} expense={e} accounts={accounts} />
        </ViewOnly>
        {e && (
          <div className="grid min-w-0 grid-cols-1 content-start gap-6">
            {manage && (
              <Pay key={requestKey} expense={e} requestKey={requestKey} />
            )}
            <Payments expense={e} manage={manage} />
          </div>
        )}
      </div>
      {e && (
        <div className="mt-8 border-t border-border pt-4">
          <DeleteRecord kind="expense" id={e.id} what={'this expense'} />
        </div>
      )}
    </>
  );
}

function ExpenseForm({
  expense: e,
  accounts,
}: {
  expense: ExpenseDetail | null;
  accounts: readonly ExpenseAccount[];
}) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  const [every, setEvery] = useState<ExpenseEvery>(e?.every ?? 'MONTH');
  return (
    <fetcher.Form method="post" className="grid grid-cols-1">
      <Panel title="The expense">
        <input type="hidden" name="intent" value="save" />
        <Field
          label="Name"
          name="name"
          required
          placeholder="e.g. Google Workspace"
          defaultValue={e?.name}
          error={errors['name']}
        />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field
            label="Amount (USD)"
            name="amount"
            inputMode="decimal"
            required
            defaultValue={e?.amount}
            error={errors['amount']}
          />
          <SelectField
            label="Paid"
            name="every"
            value={every}
            onChange={(ev) => setEvery(ev.currentTarget.value as ExpenseEvery)}
            error={errors['every']}
          >
            {Object.entries(EXPENSE_EVERY).map(([key, { label }]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </SelectField>
          <Field
            label={every === 'ONCE' ? 'Due (optional)' : 'Next due'}
            name="dueOn"
            type="date"
            required={every !== 'ONCE' && !e}
            defaultValue={e ? (e.dueOn ?? '') : studioToday()}
            error={errors['dueOn']}
          />
          <SelectField
            label="Paid from"
            name="paidFrom"
            defaultValue={e?.paidFrom ?? 'BANK'}
            error={errors['paidFrom']}
          >
            <option value="BANK">Bank or card</option>
            <option value="CASH">Cash</option>
          </SelectField>
        </div>
        <SelectField
          label="Kind"
          name="accountId"
          defaultValue={
            e?.account.id ?? accounts.find((a) => a.code === '6100')?.id
          }
          hint="The expense account it is booked to"
          error={errors['accountId']}
        >
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
            </option>
          ))}
        </SelectField>
        <TextAreaField
          label="Note (optional)"
          name="note"
          rows={2}
          placeholder="The plan, the account it is under, where it is managed"
          defaultValue={e?.note}
        />
        <CheckboxField
          label="Still paid"
          name="active"
          defaultChecked={e?.active ?? true}
          hint="Off: cancelled, it no longer comes due or counts"
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            {e ? 'Save' : 'Add the expense'}
          </Button>
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </Panel>
    </fetcher.Form>
  );
}

function Pay({
  expense: e,
  requestKey,
}: {
  expense: ExpenseDetail;
  requestKey: string;
}) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  const today = studioToday();
  return (
    <Panel title="It was paid">
      <fetcher.Form method="post" className="grid grid-cols-1 gap-3">
        <input type="hidden" name="intent" value="pay" />
        <input type="hidden" name="requestKey" value={requestKey} />
        <Field
          label="They charged (USD)"
          name="amount"
          inputMode="decimal"
          required
          defaultValue={e.amount}
          error={errors['amount']}
        />
        <SelectField
          label="From"
          name="paidFrom"
          defaultValue={e.paidFrom}
          error={errors['paidFrom']}
        >
          <option value="BANK">Bank or card</option>
          <option value="CASH">Cash</option>
        </SelectField>
        <Field
          label="On"
          name="date"
          type="date"
          required
          max={today}
          defaultValue={e.dueOn && e.dueOn < today ? e.dueOn : today}
          error={errors['date']}
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            Book it as paid
          </Button>
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </fetcher.Form>
    </Panel>
  );
}

function Payments({
  expense: e,
  manage,
}: {
  expense: ExpenseDetail;
  manage: boolean;
}) {
  const fetcher = useFetcher<SaveResult>();
  return (
    <Panel title="Payments">
      {e.payments.length === 0 && (
        <p className="text-sm text-text-muted">Not paid yet.</p>
      )}
      <ul className="grid gap-2 text-sm">
        {e.payments.map((p) => (
          <li
            key={p.id}
            className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-border pt-2 first:border-0 first:pt-0"
          >
            <span>
              {p.paidOn}{' '}
              <Link
                to={`/admin/accounting/books/entries/${p.entry.id}`}
                className="font-mono underline underline-offset-4"
              >
                {p.entry.number}
              </Link>
              {p.by && <span className="text-text-muted"> · {p.by}</span>}
            </span>
            <span className="text-right">
              <Money amount={p.amount} />
              {manage && (
                <fetcher.Form method="post">
                  <input type="hidden" name="intent" value="unpay" />
                  <input type="hidden" name="id" value={p.id} />
                  <button
                    type="submit"
                    disabled={fetcher.state !== 'idle'}
                    className="text-text-muted underline underline-offset-4 hover:text-text"
                  >
                    Undo
                  </button>
                </fetcher.Form>
              )}
            </span>
          </li>
        ))}
      </ul>
      {fetcher.data?.error && (
        <p role="alert" className="text-sm text-danger">
          {fetcher.data.error}
        </p>
      )}
    </Panel>
  );
}
