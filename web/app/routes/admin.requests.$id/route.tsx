import {
  CUSTOM_REQUEST_STATUS_LABELS,
  CustomRequestStatus,
  type ProfitKind,
  type RequestPrice,
  type StaffCustomRequest,
} from '@forgea/types';
import { ConfirmButton } from '~/components/ui/confirm-button';
import { CloseCustomRequestDto, RequestPriceDto } from '@forgea/validation';
import { data, Link, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { TextAreaField } from '~/components/ui/field';
import { can } from '~/features/admin/access';
import { AdminHeader, Panel, SaveStatus } from '~/features/admin/admin-ui';
import {
  type SaveResult,
  save,
  staffContext,
  text,
} from '~/features/admin/staff.server';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import { RequestFileView } from '~/features/custom-requests/request-file-view';
import { RequestTimeline } from '~/features/custom-requests/request-timeline';
import { StatusBar } from '~/features/admin/views';
import { relatedOf } from '~/features/admin/related.server';
import { LinkedQuotations } from '~/features/quotations/linked-quotations';
import {
  linkedQuotations,
  quotationAction,
} from '~/features/quotations/linked-quotations.server';
import { jsonField, validateForm } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';
import { type PriceResult, PricePanel, PrintFigures } from './price-panel';

export { unlessAsking as shouldRevalidate } from '~/lib/revalidate';

export async function loader({ params, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const staff = context.get(staffContext);
  const canPrice = can(staff, 'pricing.manage');
  const [r, related, quotations, pricing] = await Promise.all([
    api.get<StaffCustomRequest>(
      `/custom-requests/${encodeURIComponent(params.id)}`,
    ),
    relatedOf(api, 'request', params.id),
    linkedQuotations(api, { customRequestId: params.id }),
    // The shop's profit rule, offered first in the price (pricing.manage only).
    canPrice
      ? api.get<{ cost: { profit: { kind: ProfitKind; value: string } } }>(
          '/pricing/settings',
        )
      : null,
  ]);
  if (!r.ok) throw new Response(r.message, { status: r.status });
  // Only what their permissions allow is offered (the API checks it too).
  return {
    request: r.data,
    related,
    quotations,
    canQuote: can(staff, 'requests.quote'),
    canDesign: can(staff, 'requests.design'),
    // The price's lines show the studio's costs.
    canPrice,
    shopProfit: pricing?.ok ? pricing.data.cost.profit : null,
  };
}

/** send-, link- or unlink-quotation | design (upload) | preview (the price, nothing saved) | cancel */
export async function action({ request, params, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const base = `/custom-requests/${encodeURIComponent(params.id)}`;
  const form = await request.formData();
  const intent = form.get('intent');
  if (
    intent === 'send-quotation' ||
    intent === 'link-quotation' ||
    intent === 'unlink-quotation'
  )
    return quotationAction(api, form, { customRequestId: params.id });
  if (intent === 'design') {
    const file = form.get('file');
    if (!(file instanceof File) || file.size === 0) {
      return data<SaveResult>({ error: 'Choose a file' }, { status: 400 });
    }
    const upload = new FormData();
    upload.set('file', file, file.name);
    const r = await api.postForm(`${base}/design`, upload);
    return r.ok
      ? data<SaveResult>({ ok: true })
      : data<SaveResult>({ error: r.message }, { status: r.status });
  }
  if (intent === 'preview' || intent === 'keep') {
    // The same fields as every price form (`priceAsk`): the shop's profit unless this quote
    // has its own, the price worked out unless the owner set one.
    const profitKind = text(form, 'profitKind');
    const ownUnitPrice = text(form, 'priceOverride');
    const parsed = validateForm(RequestPriceDto, {
      off: jsonField(form, 'priceLinesOff') ?? [],
      added: jsonField(form, 'extraCosts') ?? [],
      clientColours: jsonField(form, 'clientColours') ?? [],
      ...(profitKind
        ? { profitKind, profitValue: text(form, 'profitValue') ?? '' }
        : {}),
      ...(ownUnitPrice ? { ownUnitPrice } : {}),
    });
    if (!parsed.ok) {
      return data<PriceResult>(
        {
          error: Object.values(parsed.errors)[0] ?? 'Check the costs',
          errors: parsed.errors,
        },
        { status: 400 },
      );
    }
    if (intent === 'keep') {
      const r = await api.put(`${base}/pricing`, parsed.value);
      return r.ok
        ? data<PriceResult>({ kept: true })
        : data<PriceResult>({ error: r.message }, { status: r.status });
    }
    const r = await api.post<RequestPrice>(`${base}/price`, parsed.value);
    return r.ok
      ? data<PriceResult>({ price: r.data })
      : data<PriceResult>({ error: r.message }, { status: r.status });
  }
  if (intent === 'cancel') {
    return save(CloseCustomRequestDto, { note: text(form, 'note') }, (dto) =>
      api.post(`${base}/cancel`, dto),
    );
  }
  // Quotes are made and sent as quotations (the builder), never from here.
  return data<SaveResult>({ error: 'Unknown action' }, { status: 400 });
}

export default function RequestAdmin({ loaderData }: Route.ComponentProps) {
  const {
    request: r,
    quotations,
    canQuote,
    canDesign,
    canPrice,
    shopProfit,
  } = loaderData;
  const open =
    r.status === CustomRequestStatus.SUBMITTED ||
    r.status === CustomRequestStatus.QUOTED;
  // A quotation is its quote: priced, answered and cancelled there.
  const byQuotation =
    r.status === CustomRequestStatus.QUOTED && r.quotationNumber !== null;

  return (
    <>
      <AdminHeader
        trail={[{ label: 'Custom requests', to: '/admin/requests' }]}
        related={loaderData.related}
        title={r.title}
        intro={`${r.requestNumber} · ${r.expired ? 'Quote expired' : CUSTOM_REQUEST_STATUS_LABELS[r.status].title} · ${new Date(r.createdAt).toLocaleString('en-GB')}`}
        action={
          <span className="flex flex-wrap gap-4">
            <Link
              to={`/admin/requests/${r.id}/preview`}
              className="text-sm underline underline-offset-4"
            >
              See it as the customer
            </Link>
            <Link
              to="/admin/requests"
              className="text-sm underline underline-offset-4"
            >
              All requests
            </Link>
          </span>
        }
      />
      <StatusBar
        steps={(['SUBMITTED', 'QUOTED', 'ACCEPTED'] as const).map((s) => ({
          key: s,
          label: CUSTOM_REQUEST_STATUS_LABELS[s].title,
        }))}
        current={r.status}
        aside={
          r.status === 'DECLINED' || r.status === 'CANCELLED'
            ? CUSTOM_REQUEST_STATUS_LABELS[r.status].title
            : r.expired
              ? 'Quote expired'
              : undefined
        }
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="grid content-start gap-6">
          <Panel title="What they asked for">
            <p className="whitespace-pre-line">{r.description}</p>
            <p className="text-sm text-text-muted">
              {r.quantity} piece{r.quantity === 1 ? '' : 's'}
              {r.material && ` · ${r.material.name}`}
              {r.colour && ` · ${r.colour}`}
              {r.estimate && (
                <>
                  {' · instant estimate '}
                  <Money amount={r.estimate.low} />–
                  <Money amount={r.estimate.high} />
                </>
              )}
            </p>
            {r.file && (
              <RequestFileView
                file={r.file}
                label="the customer's file"
                download
              />
            )}
          </Panel>
          <Panel title="Our design">
            {r.design ? (
              <RequestFileView file={r.design} label="our design" download />
            ) : (
              <p className="text-sm text-text-muted">
                No design yet. The customer sees it next to the quote.
              </p>
            )}
            {open && canDesign && <DesignUpload />}
          </Panel>
          {r.printFigures && (
            <Panel title="What it takes">
              <PrintFigures figures={r.printFigures} />
              {r.clientFilament.length > 0 && (
                <p className="text-sm">
                  The customer sends their own filament:{' '}
                  {r.clientFilament
                    .map(
                      (f) =>
                        `${f.colour}${f.type ? ` (${f.type})` : ''}, at least ${f.sendAtLeast} g`,
                    )
                    .join('; ')}
                  .
                </p>
              )}
            </Panel>
          )}
        </div>

        <div className="grid content-start gap-6">
          <Panel title="Customer">
            <p>
              {r.customer.name ?? r.customer.email}
              <span className="block text-sm text-text-muted">
                {r.customer.email}
              </span>
            </p>
            {r.customer.phone && (
              <WhatsAppLink
                phone={r.customer.phone}
                message={`Hello, this is Forgea about your request ${r.requestNumber}.`}
                className="text-sm underline underline-offset-4"
              >
                Message them on WhatsApp
              </WhatsAppLink>
            )}
          </Panel>
          {quotations && (
            <LinkedQuotations
              quotations={quotations}
              // The one way to quote a request: a quotation, sent from there. It starts from
              // our design (else the customer's 3D file, else what they asked for), at the
              // price kept below (else the shop's); or from a product chosen in it.
              writeTo={`/admin/quotations/new?request=${r.id}`}
              alsoWrite={[
                {
                  label: 'Quotation from a product',
                  to: `/admin/quotations/new?request=${r.id}&from=product`,
                },
              ]}
            />
          )}
          {r.quote && (
            <Panel title="Quote sent">
              <p className="text-2xl font-bold">
                <Money amount={r.quote.price} />
              </p>
              {r.quote.note && <p className="text-sm">{r.quote.note}</p>}
              {r.quotationNumber && (
                <p className="text-sm">
                  By quotation{' '}
                  <span className="font-mono">{r.quotationNumber}</span>: the
                  customer answers it there, and its price changes there.
                </p>
              )}
              <p className="text-sm text-text-muted">
                {r.expired ? 'Expired' : 'Open until'}{' '}
                {new Date(r.quote.expiresAt).toLocaleString('en-GB')}
              </p>
            </Panel>
          )}
          {r.orderNumber && (
            <Panel title="Order">
              <p>
                Accepted: order{' '}
                <span className="font-mono">{r.orderNumber}</span>.
              </p>
            </Panel>
          )}
          {canPrice && r.printFigures && (open || r.pricing) && (
            <PricePanel
              key={`${JSON.stringify(r.printFigures)}${r.pricing?.keptAt ?? ''}`}
              kept={r.pricing}
              colours={r.printFigures?.colours ?? []}
              shopProfit={shopProfit}
              // Kept while the request is open; its quotation is priced there afterwards.
              editable={open}
            />
          )}
          {open && !byQuotation && canQuote && <CancelForm />}
          <Panel title="History">
            <RequestTimeline history={r.history} />
          </Panel>
        </div>
      </div>
    </>
  );
}

function DesignUpload() {
  const fetcher = useFetcher<SaveResult>();
  return (
    <fetcher.Form
      method="post"
      encType="multipart/form-data"
      className="flex flex-wrap items-end gap-3"
    >
      <input type="hidden" name="intent" value="design" />
      <label className="grid gap-1 text-sm">
        <span className="font-medium">
          Design file: a 3MF or STL prices the quote as a product is priced (a
          sliced .gcode.3mf exactly, others from their volume); a GLB or an
          image only shows it
        </span>
        <input
          type="file"
          name="file"
          accept=".3mf,.stl,.glb,.png,.jpg,.jpeg,.webp"
          required
        />
      </label>
      <Button
        type="submit"
        variant="secondary"
        disabled={fetcher.state !== 'idle'}
      >
        Add the design
      </Button>
      <SaveStatus state={fetcher.state} result={fetcher.data} />
    </fetcher.Form>
  );
}

function CancelForm() {
  const fetcher = useFetcher<SaveResult>();
  return (
    <Panel title="Can't make it?">
      <fetcher.Form method="post" className="grid gap-3">
        <input type="hidden" name="intent" value="cancel" />
        <TextAreaField
          label="Why (the customer sees this)"
          name="note"
          rows={2}
        />
        {/* Final: the customer is told and can no longer accept a quote. */}
        <ConfirmButton
          variant="secondary"
          disabled={fetcher.state !== 'idle'}
          question="Cancel this request? The customer is told."
          yes="Yes, cancel it"
        >
          Cancel the request
        </ConfirmButton>
        <SaveStatus state={fetcher.state} result={fetcher.data} />
      </fetcher.Form>
    </Panel>
  );
}
