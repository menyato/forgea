import { type PersonDetail, SHARE_REASONS } from '@forgea/types';
import { PaySharesDto, SavePersonDto } from '@forgea/validation';
import { randomUUID } from 'node:crypto';
import { data, Link, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { Field, SelectField } from '~/components/ui/field';
import { useCan } from '~/features/admin/access';
import { AdminHeader, Panel, SaveStatus } from '~/features/admin/admin-ui';
import { DeleteRecord } from '~/features/admin/delete-record';
import { SmartButtons } from '~/features/admin/smart-buttons';
import {
  checked,
  type SaveResult,
  save,
  saveNew,
  text,
} from '~/features/admin/staff.server';
import { PersonForm } from '~/features/people/person-form';
import { apiContext } from '~/lib/request.server';
import { studioDate, studioToday } from '~/lib/studio-time';
import type { Route } from './+types/route';

/** One person, or someone new at /admin/people/new. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const requestKey = randomUUID();
  if (params.id === 'new') return { person: null, requestKey };
  const r = await context
    .get(apiContext)
    .get<PersonDetail>(`/people/${encodeURIComponent(params.id)}`);
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { person: r.data, requestKey };
}

/** save | pay (the shares ticked) | unpay */
export async function action({ request, params, context }: Route.ActionArgs) {
  const form = await request.formData();
  const api = context.get(apiContext);
  const intent = form.get('intent');
  const path = `/people/${encodeURIComponent(params.id)}`;
  if (intent === 'pay')
    return save(
      PaySharesDto,
      {
        requestKey: text(form, 'requestKey'),
        shareIds: form.getAll('share').filter((v) => typeof v === 'string'),
        paidFrom: text(form, 'paidFrom'),
        date: text(form, 'date'),
      },
      (dto) => api.post(`${path}/payments`, dto),
    );
  if (intent === 'unpay') {
    const r = await api.delete(
      `/people/shares/${encodeURIComponent(text(form, 'id') ?? '')}/payment`,
    );
    return r.ok
      ? data<SaveResult>({ ok: true })
      : data<SaveResult>({ error: r.message }, { status: r.status });
  }
  const isNew = params.id === 'new';
  const percent = text(form, 'percent');
  return saveNew(
    SavePersonDto,
    {
      name: text(form, 'name'),
      role: text(form, 'role'),
      phone: text(form, 'phone'),
      note: text(form, 'note'),
      ...(percent ? { percent, base: text(form, 'base') } : {}),
      active: checked(form, 'active'),
    },
    (dto) =>
      isNew
        ? api.post<PersonDetail>('/people', dto)
        : api.put<PersonDetail>(path, dto),
    (saved) => (isNew ? `/admin/people/${saved.id}` : null),
  );
}

export default function Person({ loaderData }: Route.ComponentProps) {
  const { person: p, requestKey } = loaderData;
  return (
    <>
      <AdminHeader
        title={p?.name ?? 'Add someone'}
        intro={p?.role || 'Someone who gets a part of orders.'}
        trail={[{ label: 'Employees', to: '/admin/people' }]}
      />
      {p && (
        <SmartButtons
          label="In figures"
          buttons={[
            { label: 'Orders', value: p.orders },
            { label: 'Earned', value: <Money amount={p.earned} /> },
            { label: 'Paid', value: <Money amount={p.paid} /> },
            {
              label: 'Owed to them',
              value: <Money amount={p.owed} />,
              to: '#shares',
            },
          ]}
        />
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        {p && <Shares key={requestKey} person={p} requestKey={requestKey} />}
        <PersonForm key={p?.id ?? 'new'} person={p} />
      </div>
      {p && (
        <div className="mt-8 border-t border-border pt-4">
          <DeleteRecord kind="person" id={p.id} what={p.name} />
        </div>
      )}
    </>
  );
}

/** What they got of each order; what is still owed is ticked and paid in one go. */
function Shares({
  person: p,
  requestKey,
}: {
  person: PersonDetail;
  requestKey: string;
}) {
  const fetcher = useFetcher<SaveResult>();
  const manage = useCan()('people.manage');
  const owed = p.shares.some((s) => !s.paid);
  return (
    <Panel title="What they got" anchor="shares">
      {p.shares.length === 0 && (
        <p className="text-sm text-text-muted">
          Nothing yet: give them a share on an order.
        </p>
      )}
      <fetcher.Form method="post" className="grid grid-cols-1 gap-4">
        <input type="hidden" name="requestKey" value={requestKey} />
        <ul className="grid grid-cols-1 gap-3 text-sm">
          {p.shares.map((s) => (
            <li
              key={s.id}
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 border-t border-border pt-3 first:border-0 first:pt-0"
            >
              {manage && !s.paid ? (
                <input
                  type="checkbox"
                  name="share"
                  value={s.id}
                  id={`share-${s.id}`}
                  aria-label={`${s.order.orderNumber}, $${s.amount}`}
                  defaultChecked
                />
              ) : (
                <span />
              )}
              <div>
                <Link
                  to={`/admin/orders/${s.order.id}#order-money`}
                  className="font-mono underline underline-offset-4"
                >
                  {s.order.orderNumber}
                </Link>{' '}
                {s.order.customer}
                <p className="text-text-muted">
                  {SHARE_REASONS[s.reason]}
                  {s.percent && ` · ${s.percent}%`}
                  {s.note && ` · ${s.note}`} · {studioDate(s.createdAt)}
                </p>
              </div>
              <div className="text-right">
                <p className="font-semibold">
                  <Money amount={s.amount} />
                </p>
                <p className={s.paid ? 'text-success' : 'text-warning'}>
                  {s.paid ? `Paid ${s.paid.date}` : 'Owed'}
                </p>
              </div>
            </li>
          ))}
        </ul>
        {manage && owed && (
          <div className="grid grid-cols-1 gap-3 border-t border-border pt-4 sm:grid-cols-[repeat(3,minmax(0,1fr))] sm:items-end">
            <SelectField label="Paid" name="paidFrom" defaultValue="CASH">
              <option value="CASH">In cash</option>
              <option value="BANK">By transfer</option>
            </SelectField>
            <Field
              label="Date"
              name="date"
              type="date"
              required
              max={studioToday()}
              defaultValue={studioToday()}
            />
            <Button
              type="submit"
              name="intent"
              value="pay"
              disabled={fetcher.state !== 'idle'}
            >
              Pay what is ticked
            </Button>
          </div>
        )}
        <SaveStatus state={fetcher.state} result={fetcher.data} />
      </fetcher.Form>
    </Panel>
  );
}
