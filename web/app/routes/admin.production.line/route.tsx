import type { MakingView } from '@forgea/types';
import { data, Link, useFetcher } from 'react-router';
import { Button, buttonClass } from '~/components/ui/button';
import { useCan } from '~/features/admin/access';
import { AdminHeader } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';
import { MakingLine } from '~/features/production/making';
import { movePart } from '~/features/production/making.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

export async function loader({ context }: Route.LoaderArgs) {
  const r = await context.get(apiContext).get<MakingView[]>('/pieces/making');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { lines: r.data };
}

type FillResult = { filled: string[] } | { error: string };

/** part (a part moved along) | fill (every product's parts read from its files) */
export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const api = context.get(apiContext);
  if (form.get('intent') === 'fill') {
    const r = await api.post<{ products: string[] }>('/products/parts/fill');
    return r.ok
      ? data<FillResult>({ filled: r.data.products })
      : data<FillResult>({ error: r.message }, { status: r.status });
  }
  return movePart(api, form);
}

export default function ProductionLine({ loaderData }: Route.ComponentProps) {
  const { lines } = loaderData;
  const can = useCan();
  return (
    <>
      <AdminHeader
        title="Production line"
        intro="Everything being made, whole: the assembled piece, each of its parts from To print to Done, and the time left."
        trail={[{ label: 'Production', to: '/admin/production' }]}
        action={
          can('stock.manage') && (
            <Link to="/admin/stock/print" className={buttonClass()}>
              Start one for the studio
            </Link>
          )
        }
      />
      {lines.length === 0 ? (
        <p className="mb-6 text-text-muted">
          Nothing is being made. Orders come here when they go into production.
        </p>
      ) : (
        <div className="mb-6 grid grid-cols-1 gap-4">
          {lines.map((l) => (
            <MakingLine key={l.key} line={l} mayMove={can('stock.manage')} />
          ))}
        </div>
      )}
      {can('catalog.manage') && <FillParts />}
    </>
  );
}

/** Parts read from the files of every product that has none yet. */
function FillParts() {
  const fetcher = useFetcher<FillResult>();
  const r = fetcher.data;
  return (
    <fetcher.Form
      method="post"
      className="grid justify-items-start gap-2 border-t border-border pt-4 text-sm"
    >
      <input type="hidden" name="intent" value="fill" />
      <Button
        type="submit"
        variant="secondary"
        disabled={fetcher.state !== 'idle'}
      >
        {fetcher.state === 'idle'
          ? 'Read every product’s parts from its files'
          : 'Reading the files…'}
      </Button>
      <p className="text-text-muted">
        For products without parts yet; the ones you set stay as they are.
      </p>
      <p aria-live="polite">
        {r && 'error' in r
          ? r.error
          : r
            ? r.filled.length > 0
              ? `Parts read for ${r.filled.join(', ')}.`
              : 'No product has more parts in its files.'
            : null}
      </p>
    </fetcher.Form>
  );
}
