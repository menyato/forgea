import type { PartView } from '@forgea/types';
import { Link } from 'react-router';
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

const DEFAULTS = { sorts: ['name'], order: 'asc' } as const;

export async function loader({ url, context }: Route.LoaderArgs) {
  const state = listState(url.searchParams, DEFAULTS);
  const r = await context.get(apiContext).get<PartView[]>('/parts');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return {
    state,
    parts: localList(r.data, state, {
      text: (p) => `${p.name} ${p.note}`,
      sorts: { name: (p) => p.name.toLowerCase() },
    }),
  };
}

const COLUMNS: ListColumn<PartView>[] = [
  { key: 'name', label: 'Part', sort: 'name', cell: (p) => p.name },
  {
    key: 'onHand',
    label: 'On the shelf',
    align: 'right',
    cell: (p) => (
      <span className={p.needsRestock ? 'text-warning' : ''}>
        {p.onHand} {p.unit}
      </span>
    ),
  },
  {
    key: 'unitCost',
    label: 'One costs',
    align: 'right',
    cell: (p) => `$${Number(p.unitCost).toFixed(3)}`,
  },
  {
    key: 'usedIn',
    label: 'Used in',
    align: 'right',
    cell: (p) =>
      `${p.usedIn.length} product${p.usedIn.length === 1 ? '' : 's'}`,
  },
];

const href = (p: PartView) => `/admin/parts/${p.id}`;

export default function Parts({ loaderData }: Route.ComponentProps) {
  const { state, parts } = loaderData;
  return (
    <>
      <AdminHeader
        title="Parts"
        intro="What you buy and don't print: screws, magnets, cables, boxes. Products list the parts they take; an order takes them off the shelf when it goes into production."
        action={
          useCan()('stock.manage') && (
            <Link to="/admin/parts/new" className={buttonClass()}>
              Add a part
            </Link>
          )
        }
      />
      <ControlPanel
        state={state}
        search="Name or note"
        views={['list', 'kanban']}
        page={{
          shown: parts.items.length,
          total: parts.total,
          nextCursor: parts.nextCursor,
        }}
      />
      {state.view === 'kanban' ? (
        <KanbanView
          href={href}
          columns={[
            {
              key: 'buy',
              title: 'To buy',
              items: parts.items.filter((p) => p.needsRestock),
            },
            {
              key: 'in',
              title: 'On the shelf',
              items: parts.items.filter((p) => !p.needsRestock),
            },
          ]}
          title={(p) => p.name}
          card={(p) => (
            <span className="text-xs text-text-muted">
              {p.onHand} {p.unit} · ${Number(p.unitCost).toFixed(3)} each
            </span>
          )}
        />
      ) : (
        <ListView
          label="Parts"
          rows={parts.items}
          columns={COLUMNS}
          href={href}
          state={state}
          remove="part"
          empty="No parts yet. Add the screws, magnets and boxes your products take."
        />
      )}
    </>
  );
}
