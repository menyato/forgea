import {
  EXPENSE_EVERY,
  type ExpenseEvery,
  type ExpenseList,
  type ExpenseView,
} from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { buttonClass } from '~/components/ui/button';
import { useCan } from '~/features/admin/access';
import { AdminHeader } from '~/features/admin/admin-ui';
import { listState, localList } from '~/features/admin/list-state';
import { SmartButtons } from '~/features/admin/smart-buttons';
import {
  ControlPanel,
  KanbanView,
  type ListColumn,
  ListView,
} from '~/features/admin/views';
import { DueDay } from '~/features/expenses/due-day';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

const DEFAULTS = {
  sorts: ['due', 'name', 'year', 'kind'],
  order: 'asc',
} as const;

export async function loader({ url, context }: Route.LoaderArgs) {
  const state = listState(url.searchParams, DEFAULTS);
  const r = await context.get(apiContext).get<ExpenseList>('/expenses');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  const { items, ...sums } = r.data;
  return {
    state,
    sums,
    expenses: localList(items, state, {
      text: (e) => `${e.name} ${e.account.name} ${e.note}`,
      sorts: {
        due: (e) => (e.active && e.dueOn) || '9999',
        name: (e) => e.name.toLowerCase(),
        year: (e) => Number(e.perYear),
        kind: (e) => e.account.name.toLowerCase(),
      },
    }),
  };
}

const COLUMNS: ListColumn<ExpenseView>[] = [
  {
    key: 'name',
    label: 'Name',
    sort: 'name',
    cell: (e) => (
      <span className={e.active ? '' : 'text-text-muted'}>
        {e.name}
        {!e.active && ' (off)'}
      </span>
    ),
  },
  { key: 'kind', label: 'Kind', sort: 'kind', cell: (e) => e.account.name },
  {
    key: 'amount',
    label: 'Amount',
    align: 'right',
    cell: (e) => <Money amount={e.amount} />,
  },
  { key: 'every', label: 'Paid', cell: (e) => EXPENSE_EVERY[e.every].label },
  {
    key: 'due',
    label: 'Next due',
    sort: 'due',
    cell: (e) => <DueDay expense={e} />,
  },
  {
    key: 'year',
    label: 'A year',
    sort: 'year',
    align: 'right',
    cell: (e) => <Money amount={e.perYear} />,
  },
];

const href = (e: ExpenseView) => `/admin/expenses/${e.id}`;

export default function Expenses({ loaderData }: Route.ComponentProps) {
  const { state, expenses, sums } = loaderData;
  return (
    <>
      <AdminHeader
        title="Expenses"
        intro="What the studio pays to run: subscriptions by the month or year, fees and one-offs. Mark one paid and it is booked; its next day moves on."
        action={
          useCan()('books.manage') && (
            <Link to="/admin/expenses/new" className={buttonClass()}>
              Add an expense
            </Link>
          )
        }
      />
      <SmartButtons
        label="In figures"
        buttons={[
          { label: 'A month', value: <Money amount={sums.perMonth} /> },
          { label: 'A year', value: <Money amount={sums.perYear} /> },
          {
            label: 'Due now',
            value: <Money amount={sums.due.amount} />,
            hint:
              sums.due.count === 1 ? '1 expense' : `${sums.due.count} expenses`,
          },
          {
            label: 'Paid this year',
            value: <Money amount={sums.paidThisYear} />,
          },
        ]}
      />
      <ControlPanel
        state={state}
        search="Name, kind or note"
        views={['list', 'kanban']}
        page={{
          shown: expenses.items.length,
          total: expenses.total,
          nextCursor: expenses.nextCursor,
        }}
      />
      {state.view === 'kanban' ? (
        <KanbanView
          href={href}
          columns={(Object.keys(EXPENSE_EVERY) as ExpenseEvery[]).map(
            (every) => ({
              key: every,
              title: EXPENSE_EVERY[every].label,
              items: expenses.items.filter((e) => e.every === every),
            }),
          )}
          title={(e) => e.name}
          card={(e) => (
            <span className="text-xs text-text-muted">
              ${e.amount} · <DueDay expense={e} />
            </span>
          )}
        />
      ) : (
        <ListView
          label="Expenses"
          rows={expenses.items}
          columns={COLUMNS}
          href={href}
          state={state}
          remove="expense"
          empty="Nothing yet. Add what you pay for: hosting, the domain, email, subscriptions."
        />
      )}
    </>
  );
}
