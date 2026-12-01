import type { AdminShowcaseView } from '@forgea/types';
import { Link } from 'react-router';
import { buttonClass } from '~/components/ui/button';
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

const FILTERS = [
  { key: 'published', label: 'Published', only: 'published' },
  { key: 'draft', label: 'Not published', only: 'published' },
];

const DEFAULTS = { sorts: ['sortOrder', 'title'], order: 'asc' } as const;

const stage = (s: AdminShowcaseView) => (s.published ? 'published' : 'draft');

export async function loader({ url, context }: Route.LoaderArgs) {
  const state = listState(url.searchParams, DEFAULTS);
  const r = await context.get(apiContext).get<AdminShowcaseView[]>('/showcase');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  const wanted = FILTERS.map((f) => f.key).filter((k) =>
    state.filters.includes(k),
  );
  return {
    state,
    items: localList(
      r.data.filter((s) => wanted.length === 0 || wanted.includes(stage(s))),
      state,
      {
        text: (s) => `${s.title} ${s.slug} ${s.clientName ?? ''}`,
        sorts: { sortOrder: (s) => s.sortOrder, title: (s) => s.title },
      },
      state.view === 'kanban' ? 200 : 50,
    ),
  };
}

const STAGE_LABELS = {
  published: 'Published',
  draft: 'Not published',
} as const;

const href = (s: AdminShowcaseView) => `/admin/showcase/${s.id}`;

const COLUMNS: ListColumn<AdminShowcaseView>[] = [
  { key: 'title', label: 'Title', sort: 'title', cell: (s) => s.title },
  {
    key: 'client',
    label: 'Client',
    cell: (s) =>
      s.clientName
        ? `${s.clientName}${s.clientNameShown ? '' : ' (name hidden)'}`
        : '—',
  },
  {
    key: 'model',
    label: 'Model',
    cell: (s) => s.productName ?? (s.modelFileKey ? 'Its own file' : '—'),
  },
  {
    key: 'sortOrder',
    label: 'Order',
    sort: 'sortOrder',
    align: 'right',
    cell: (s) => s.sortOrder,
  },
  { key: 'stage', label: 'Now', cell: (s) => STAGE_LABELS[stage(s)] },
];

export default function Showcase({ loaderData }: Route.ComponentProps) {
  const { state, items } = loaderData;
  return (
    <>
      <AdminHeader
        title="Showcase"
        intro="Custom work shown to visitors: what the client gave beside the model we made and the print. The custom order page links to it once one is published."
        action={
          <Link to="/admin/showcase/new" className={buttonClass()}>
            New showcase page
          </Link>
        }
      />
      <ControlPanel
        state={state}
        search="Title or client"
        filters={FILTERS}
        views={['list', 'kanban']}
        {...(state.view === 'list'
          ? {
              page: {
                shown: items.items.length,
                total: items.total,
                nextCursor: items.nextCursor,
              },
            }
          : {})}
      />
      {state.view === 'kanban' ? (
        <KanbanView
          href={href}
          columns={(['published', 'draft'] as const).map((key) => ({
            key,
            title: STAGE_LABELS[key],
            items: items.items.filter((s) => stage(s) === key),
          }))}
          title={(s) => s.title}
          card={(s) => (
            <span className="text-text-muted">/showcase/{s.slug}</span>
          )}
        />
      ) : (
        <ListView
          remove="showcaseItem"
          label="Showcase"
          rows={items.items}
          columns={COLUMNS}
          href={href}
          state={state}
          empty="Nothing here. Add one with New showcase page."
        />
      )}
    </>
  );
}
