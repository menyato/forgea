import type { PartDetail, PartMovementKind } from '@forgea/types';
import { MovePartsDto, ReceivePartsDto, SavePartDto } from '@forgea/validation';
import { randomUUID } from 'node:crypto';
import { Link, useFetcher } from 'react-router';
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
import {
  checked,
  type SaveResult,
  save,
  saveNew,
  text,
} from '~/features/admin/staff.server';
import { apiContext } from '~/lib/request.server';
import { studioDateTime, studioToday } from '~/lib/studio-time';
import type { Route } from './+types/route';

/** One part, or a new one at /admin/parts/new. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const requestKey = randomUUID();
  if (params.id === 'new') return { part: null, requestKey };
  const r = await context
    .get(apiContext)
    .get<PartDetail>(`/parts/${encodeURIComponent(params.id)}`);
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { part: r.data, requestKey };
}

/** save | receive | move (counted or used) */
export async function action({ request, params, context }: Route.ActionArgs) {
  const form = await request.formData();
  const api = context.get(apiContext);
  const intent = form.get('intent');
  const path = `/parts/${encodeURIComponent(params.id)}`;
  if (intent === 'receive')
    return save(
      ReceivePartsDto,
      {
        requestKey: text(form, 'requestKey'),
        quantity: text(form, 'quantity'),
        total: text(form, 'total'),
        paidFrom: text(form, 'paidFrom'),
        date: text(form, 'date'),
        note: text(form, 'note'),
      },
      (dto) => api.post(`${path}/deliveries`, dto),
    );
  if (intent === 'move')
    return save(
      MovePartsDto,
      {
        kind: text(form, 'kind'),
        quantity: text(form, 'quantity'),
        note: text(form, 'note'),
      },
      (dto) => api.post(`${path}/movements`, dto),
    );
  const isNew = params.id === 'new';
  return saveNew(
    SavePartDto,
    {
      name: text(form, 'name'),
      unit: text(form, 'unit'),
      unitCost: text(form, 'unitCost'),
      lowStock: text(form, 'lowStock'),
      note: text(form, 'note'),
      active: checked(form, 'active'),
    },
    (dto) =>
      isNew
        ? api.post<PartDetail>('/parts', dto)
        : api.put<PartDetail>(path, dto),
    (saved) => (isNew ? `/admin/parts/${saved.id}` : null),
  );
}

const KINDS: Record<PartMovementKind, string> = {
  RECEIVED: 'Received',
  ORDER: 'Taken for an order',
  RETURNED: 'Back on the shelf',
  USED: 'Used',
  COUNTED: 'Counted',
};

export default function Part({ loaderData }: Route.ComponentProps) {
  const { part: p, requestKey } = loaderData;
  const manage = useCan()('stock.manage');
  return (
    <>
      <AdminHeader
        title={p?.name ?? 'Add a part'}
        intro={
          p
            ? `${p.onHand} ${p.unit} on the shelf, $${Number(p.unitCost).toFixed(3)} each.`
            : 'Something you buy and products are made of.'
        }
        trail={[{ label: 'Parts', to: '/admin/parts' }]}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        {p && (
          <div className="grid min-w-0 grid-cols-1 content-start gap-6">
            <Panel title="Made with it">
              {p.usedIn.length === 0 ? (
                <p className="text-sm text-text-muted">
                  No product lists it yet: open a product, “Made of”.
                </p>
              ) : (
                <ul className="grid gap-1 text-sm">
                  {p.usedIn.map((u) => (
                    <li key={u.id}>
                      {u.quantity} ×{' '}
                      <Link
                        to={`/admin/products/${u.id}`}
                        className="underline underline-offset-4"
                      >
                        {u.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>
            <Panel title="In and out">
              {p.movements.length === 0 && (
                <p className="text-sm text-text-muted">Nothing yet.</p>
              )}
              <ul className="grid gap-2 text-sm">
                {p.movements.map((m) => (
                  <li
                    key={m.id}
                    className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-t border-border pt-2 first:border-0 first:pt-0"
                  >
                    <span>
                      {KINDS[m.kind]}
                      {m.order && (
                        <>
                          {' '}
                          <Link
                            to={`/admin/orders/${m.order.id}`}
                            className="font-mono underline underline-offset-4"
                          >
                            {m.order.orderNumber}
                          </Link>
                        </>
                      )}
                      <span className="block text-text-muted">
                        {studioDateTime(m.createdAt)}
                        {m.by && ` · ${m.by}`}
                        {m.note && ` · ${m.note}`}
                      </span>
                    </span>
                    <span className="text-right tabular-nums">
                      {Number(m.quantity) > 0 && '+'}
                      {m.quantity} {p.unit}
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          </div>
        )}
        <div className="grid min-w-0 grid-cols-1 content-start gap-6">
          {p && manage && (
            <>
              <Receive key={`r${requestKey}`} requestKey={requestKey} />
              <Move key={`m${requestKey}`} unit={p.unit} />
            </>
          )}
          <ViewOnly editable={manage}>
            <PartForm key={p?.id ?? 'new'} part={p} />
          </ViewOnly>
        </div>
      </div>
      {p && (
        <div className="mt-8 border-t border-border pt-4">
          <DeleteRecord kind="part" id={p.id} what={'this part'} />
        </div>
      )}
    </>
  );
}

function Receive({ requestKey }: { requestKey: string }) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  return (
    <Panel title="Bought">
      <fetcher.Form method="post" className="grid grid-cols-1 gap-3">
        <input type="hidden" name="intent" value="receive" />
        <input type="hidden" name="requestKey" value={requestKey} />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="How many"
            name="quantity"
            inputMode="decimal"
            required
            error={errors['quantity']}
          />
          <Field
            label="For all (USD)"
            name="total"
            inputMode="decimal"
            required
            error={errors['total']}
          />
        </div>
        <SelectField label="Paid" name="paidFrom" defaultValue="CASH">
          <option value="CASH">In cash</option>
          <option value="BANK">By transfer</option>
          <option value="">Already booked</option>
        </SelectField>
        <Field
          label="Date"
          name="date"
          type="date"
          required
          max={studioToday()}
          defaultValue={studioToday()}
        />
        <Field label="Note (optional)" name="note" />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            Put on the shelf
          </Button>
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </fetcher.Form>
    </Panel>
  );
}

function Move({ unit }: { unit: string }) {
  const fetcher = useFetcher<SaveResult>();
  return (
    <Panel title="Count or use">
      <fetcher.Form method="post" className="grid grid-cols-1 gap-3">
        <input type="hidden" name="intent" value="move" />
        <SelectField label="What" name="kind" defaultValue="COUNTED">
          <option value="COUNTED">Counted: there are</option>
          <option value="USED">Used</option>
        </SelectField>
        <Field
          label={`How many (${unit})`}
          name="quantity"
          inputMode="decimal"
          required
          error={fetcher.data?.errors?.['quantity']}
          hint="A count replaces what was shown"
        />
        <Field label="Note (optional)" name="note" />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            Save
          </Button>
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </fetcher.Form>
    </Panel>
  );
}

function PartForm({ part }: { part: PartDetail | null }) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  return (
    <fetcher.Form method="post" className="grid grid-cols-1">
      <Panel title="The part">
        <input type="hidden" name="intent" value="save" />
        <Field
          label="Name"
          name="name"
          required
          placeholder="e.g. M3 screw 8 mm"
          defaultValue={part?.name}
          error={errors['name']}
        />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Counted in"
            name="unit"
            required
            defaultValue={part?.unit ?? 'piece'}
            error={errors['unit']}
          />
          <Field
            label="One costs (USD)"
            name="unitCost"
            inputMode="decimal"
            required
            defaultValue={part ? Number(part.unitCost).toString() : undefined}
            error={errors['unitCost']}
          />
        </div>
        <Field
          label="Buy more at (optional)"
          name="lowStock"
          inputMode="decimal"
          defaultValue={part?.lowStock ?? undefined}
          error={errors['lowStock']}
        />
        <TextAreaField
          label="Where you buy it, notes (optional)"
          name="note"
          rows={2}
          defaultValue={part?.note}
        />
        <CheckboxField
          label="In use"
          name="active"
          defaultChecked={part?.active ?? true}
          hint="Off: not offered for new products"
        />
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            {part ? 'Save' : 'Add the part'}
          </Button>
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </Panel>
    </fetcher.Form>
  );
}
