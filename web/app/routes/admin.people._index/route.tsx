import type { PersonView } from '@forgea/types';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { buttonClass } from '~/components/ui/button';
import { useCan } from '~/features/admin/access';
import { AdminHeader } from '~/features/admin/admin-ui';
import { listState, localList } from '~/features/admin/list-state';
import {
  ControlPanel,
  KanbanView,
  type ListColumn,
  ListView,
} from '~/features/admin/views';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

const DEFAULTS = { sorts: ['name', 'owed'], order: 'asc' } as const;

export async function loader({ url, context }: Route.LoaderArgs) {
  const state = listState(url.searchParams, DEFAULTS);
  const r = await context.get(apiContext).get<PersonView[]>('/people');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return {
    state,
    people: localList(r.data, state, {
      text: (p) => `${p.name} ${p.role} ${p.phone ?? ''}`,
      sorts: {
        name: (p) => p.name.toLowerCase(),
        owed: (p) => Number(p.owed),
      },
    }),
  };
}

const COLUMNS: ListColumn<PersonView>[] = [
  { key: 'name', label: 'Name', sort: 'name', cell: (p) => p.name },
  { key: 'role', label: 'What they do', cell: (p) => p.role || '—' },
  { key: 'orders', label: 'Orders', align: 'right', cell: (p) => p.orders },
  {
    key: 'earned',
    label: 'Earned',
    align: 'right',
    cell: (p) => <Money amount={p.earned} />,
  },
  {
    key: 'paid',
    label: 'Paid',
    align: 'right',
    cell: (p) => <Money amount={p.paid} />,
  },
  {
    key: 'owed',
    label: 'Owed to them',
    sort: 'owed',
    align: 'right',
    cell: (p) => (
      <span className={Number(p.owed) > 0 ? 'text-warning' : ''}>
        <Money amount={p.owed} />
      </span>
    ),
  },
];

const href = (p: PersonView) => `/admin/people/${p.id}`;

export default function People({ loaderData }: Route.ComponentProps) {
  const { state, people } = loaderData;
  return (
    <>
      <AdminHeader
        title="Employees"
        intro="Everyone who gets a part of orders: what each earned, was paid and is still owed. Shares are given on an order or its invoice."
        action={
          useCan()('people.manage') && (
            <Link to="/admin/people/new" className={buttonClass()}>
              Add someone
            </Link>
          )
        }
      />
      <ControlPanel
        state={state}
        search="Name, what they do or phone"
        views={['list', 'kanban']}
        page={{
          shown: people.items.length,
          total: people.total,
          nextCursor: people.nextCursor,
        }}
      />
      {state.view === 'kanban' ? (
        <KanbanView
          href={href}
          columns={[
            {
              key: 'owed',
              title: 'Owed something',
              items: people.items.filter((p) => Number(p.owed) > 0),
            },
            {
              key: 'settled',
              title: 'Settled',
              items: people.items.filter((p) => Number(p.owed) <= 0),
            },
          ]}
          title={(p) => p.name}
          card={(p) => (
            <span className="text-xs text-text-muted">
              {p.role && `${p.role} · `}
              {p.orders} order{p.orders === 1 ? '' : 's'} · earned ${p.earned}
              {Number(p.owed) > 0 && ` · owed $${p.owed}`}
            </span>
          )}
        />
      ) : (
        <ListView
          label="Employees"
          rows={people.items}
          columns={COLUMNS}
          href={href}
          state={state}
          remove="person"
          empty="No one yet. Add someone, or give a share on an order."
        />
      )}
    </>
  );
}
