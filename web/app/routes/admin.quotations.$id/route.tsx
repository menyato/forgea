import {
  clientColourNames,
  type QuotableProduct,
  type CheckoutResult,
  type KeptRequestPrice,
  PAYMENT_METHOD_LABELS,
  type PrintFile,
  type QuotationLinkChoice,
  type QuotationPrintFileView,
  type StaffCustomRequest,
  type UploadedFile,
  PaymentMethod,
  type QuotationDetail,
  QuotationStatus,
} from '@forgea/types';
import { LinkQuotationDto, SaveQuotationDto } from '@forgea/validation';
import { useEffect, useRef, useState } from 'react';
import { data, Link, redirect, useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { can, useCan } from '~/features/admin/access';
import { AdminHeader, Panel, SaveStatus } from '~/features/admin/admin-ui';
import {
  checked,
  type SaveResult,
  save,
  saveNew,
  staffContext,
  text,
} from '~/features/admin/staff.server';
import { studioDateTime } from '~/lib/studio-time';
import { jsonField } from '~/lib/forms.server';
import { StatusBar } from '~/features/admin/views';
import { relatedOf } from '~/features/admin/related.server';
import { DeliveryAreaField } from '~/features/orders/delivery-area-field';
import type { ApiClient } from '~/lib/api-client.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';
import type { QuotationLookup } from '../admin.quotations.lookup/route';
import { LinePrintFile, type PrintFileResult } from './line-print-file';
import { QuotationActions, LineSize } from './quotation-actions';

/**
 * The products a line may quote, in groups: made to order first (one client's piece, like a
 * custom request's design), then the shop's, then the other hidden ones.
 */
const PRODUCT_GROUPS: readonly {
  label: string;
  holds: (p: QuotableProduct) => boolean;
}[] = [
  { label: 'Custom orders', holds: (p) => p.isCustom },
  { label: 'In the shop', holds: (p) => !p.isCustom && p.active },
  { label: 'Not in the shop', holds: (p) => !p.isCustom && !p.active },
];

export async function loader({ params, url, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const isNew = params.id === 'new';
  const requestId = isNew ? url.searchParams.get('request') : null;
  const [products, quotation, related, choices, request] = await Promise.all([
    // Every product, launched in the shop or not: a piece made for one client is quoted
    // like any other.
    api.get<QuotableProduct[]>('/products/quotable'),
    isNew
      ? null
      : api.get<QuotationDetail>(
          `/quotations/${encodeURIComponent(params.id)}`,
        ),
    isNew ? [] : relatedOf(api, 'quotation', params.id),
    // Its customer's leads and requests, to link it to one (quotations.manage).
    isNew
      ? null
      : api.get<QuotationLinkChoice[]>(
          `/quotations/${encodeURIComponent(params.id)}/link-choices`,
        ),
    // Written for a custom request: what they asked for fills it.
    requestId && /^[0-9a-f-]{36}$/.test(requestId)
      ? // From the request page: its design as the line, or a product chosen here.
        requestStart(api, requestId, url.searchParams.get('from') === 'product')
      : null,
  ]);
  if (quotation && !quotation.ok)
    throw new Response(quotation.message, { status: quotation.status });
  // The price kept on its custom request: what its lines cost us (costs: pricing.manage only).
  const forRequest = quotation?.data.customRequestId;
  const pricing = !can(context.get(staffContext), 'pricing.manage')
    ? null
    : forRequest
      ? await api
          .get<StaffCustomRequest>(`/custom-requests/${forRequest}`)
          .then((r) => (r.ok ? r.data.pricing : null))
      : (request?.pricing ?? null);
  const in30 = new Date(Date.now() + 30 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  return {
    quotation: quotation?.ok ? quotation.data : null,
    pricing,
    related,
    products: products.ok ? products.data : [],
    choices: choices?.ok ? choices.data : [],
    // Coming from a lead: who it's for.
    prefill: {
      // From Orders → New order: the same form, made into the order at once.
      asOrder: url.searchParams.get('order') === '1',
      // It was saved, but could not become an order yet (the API's reason).
      notOrdered: url.searchParams.get('not-ordered'),
      leadId: url.searchParams.get('lead'),
      request,
      email: request?.email ?? url.searchParams.get('email') ?? '',
      name: request?.name ?? url.searchParams.get('name') ?? '',
      validUntil: in30,
    },
  };
}

/**
 * A custom request as the start of its quotation: who, what, how many, and its line: our design
 * (else the customer's 3D file) at the price kept on the request, else the shop's (the API reads
 * the file and prices it); or, `fromProduct`, an empty line for a product chosen here.
 */
async function requestStart(api: ApiClient, id: string, fromProduct: boolean) {
  const r = await api.get<StaffCustomRequest>(`/custom-requests/${id}`);
  if (!r.ok) return null;
  const q = r.data;
  // The file that prices the request (as its page shows), else its first 3D model.
  const priced = q.printFigures
    ? q.printFigures.source === 'design'
      ? q.design
      : q.file
    : null;
  const model = fromProduct
    ? undefined
    : (priced ?? [q.design, q.file].find((f) => f?.kind === 'model'));
  const read = model
    ? await api.post<QuotationPrintFileView>('/quotations/print-file', {
        key: model.key,
        customRequestId: id,
        ...(q.material ? { materialId: q.material.id } : {}),
      })
    : null;
  const file = read?.ok ? read.data : null;
  return {
    id,
    // Why the design (or their file) could not start the line: said, never a silent blank.
    fileProblem: read && !read.ok ? read.message : null,
    number: q.requestNumber,
    email: q.customer.email,
    name: q.customer.name ?? '',
    phone: q.customer.phone ?? '',
    title: q.title,
    quantity: q.quantity,
    file,
    fromProduct,
    /** The price kept on the request (only to `pricing.manage`): its cost and profit. */
    pricing: q.pricing,
  };
}

export type ActionResult = SaveResult & { order?: CheckoutResult };

/** save | send | confirm | cancel | link | print-file */
export async function action({ request, params, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const form = await request.formData();
  const intent = form.get('intent');
  const base = `/quotations/${encodeURIComponent(params.id)}`;
  // A line's 3D file: uploaded (or read again in another material) and read by the API.
  if (intent === 'print-file') return printFile(api, form);
  if (intent === 'order') return newOrder(api, form);
  if (intent === 'link') {
    // "lead:request", either left out.
    const [leadId, customRequestId] = (text(form, 'for') ?? ':').split(':');
    return save(
      LinkQuotationDto,
      {
        ...(leadId ? { leadId } : {}),
        ...(customRequestId ? { customRequestId } : {}),
      },
      (dto) => api.put(`${base}/link`, dto),
    );
  }
  if (intent === 'send' || intent === 'confirm' || intent === 'cancel') {
    const r =
      intent === 'cancel'
        ? await api.post(`${base}/cancel`, {
            body: text(form, 'note') ?? 'Cancelled',
          })
        : await api.post<CheckoutResult>(`${base}/${intent}`);
    if (!r.ok)
      return data<ActionResult>({ error: r.message }, { status: r.status });
    return data<ActionResult>({
      ok: true,
      ...(intent === 'confirm' ? { order: r.data as CheckoutResult } : {}),
    });
  }
  return saveNew(
    SaveQuotationDto,
    quotationValues(form),
    (dto) =>
      params.id === 'new'
        ? api.post<{ id: string }>('/quotations', dto)
        : api.put<{ id: string }>(base, dto),
    (saved) => (params.id === 'new' ? `/admin/quotations/${saved.id}` : null),
  );
}

/**
 * A sale the studio makes itself (a walk-in, a WhatsApp order): written as a quotation, as
 * every sale is, and confirmed in the same step, so it opens as the order. If it can't become
 * one yet, it stays as a quotation and its page says why.
 */
async function newOrder(api: ApiClient, form: FormData) {
  let quotationId: string | undefined;
  const result = await save(
    SaveQuotationDto,
    quotationValues(form),
    async (dto) => {
      const r = await api.post<{ id: string }>('/quotations', dto);
      if (r.ok) quotationId = r.data.id;
      return r;
    },
  );
  if (!quotationId) return result;
  const path = `/quotations/${quotationId}`;
  const page = `/admin${path}`;
  const confirmed = await api.post<CheckoutResult>(`${path}/confirm`);
  if (!confirmed.ok)
    throw redirect(
      `${page}?not-ordered=${encodeURIComponent(confirmed.message)}`,
    );
  const made = await api.get<QuotationDetail>(path);
  throw redirect(
    made.ok && made.data.orderId ? `/admin/orders/${made.data.orderId}` : page,
  );
}

/** The quotation form's fields, as the shared DTO reads them. */
const quotationValues = (form: FormData) => ({
  customerEmail: text(form, 'customerEmail'),
  leadId: text(form, 'leadId'),
  customRequestId: text(form, 'customRequestId'),
  validUntil: text(form, 'validUntil'),
  note: text(form, 'note'),
  customerName: text(form, 'customerName'),
  phone: text(form, 'phone'),
  paymentMethod: text(form, 'paymentMethod'),
  delivery: checked(form, 'delivery'),
  city: text(form, 'city'),
  addressLine: text(form, 'addressLine'),
  lines: jsonField(form, 'lines') ?? [],
});

async function printFile(api: ApiClient, form: FormData) {
  let key = text(form, 'key');
  const file = form.get('file');
  if (file instanceof File && file.size > 0) {
    const upload = new FormData();
    upload.set('file', file, file.name);
    const r = await api.postForm<UploadedFile>(
      '/uploads/quotation-file',
      upload,
    );
    if (!r.ok)
      return data<PrintFileResult>({ error: r.message }, { status: r.status });
    key = r.data.key;
  }
  if (!key)
    return data<PrintFileResult>({ error: 'Choose a file' }, { status: 400 });
  const materialId = text(form, 'materialId');
  const customRequestId = text(form, 'customRequestId');
  // Given when the team ticks a colour: else the API starts from the request's kept price.
  const clientColours = jsonField(form, 'clientColours');
  const r = await api.post<QuotationPrintFileView>('/quotations/print-file', {
    key,
    ...(materialId ? { materialId } : {}),
    ...(customRequestId ? { customRequestId } : {}),
    ...(Array.isArray(clientColours) ? { clientColours } : {}),
  });
  return r.ok
    ? data<PrintFileResult>({ file: r.data })
    : data<PrintFileResult>({ error: r.message }, { status: r.status });
}

export interface Line {
  productId: string;
  /** The product's own size chosen, when it has sizes. */
  sizeId: string;
  description: string;
  quantity: string;
  unitPrice: string;
  discountPercent: string;
  isCustom: boolean;
  /** Printed size in cm: width, depth, height (all three or none). */
  sizeX: string;
  sizeY: string;
  sizeZ: string;
  /** Made from a 3D file the API read: what one piece takes. */
  printFile: PrintFile | null;
  /** That file is the chosen variant's own (the API takes it from the variant, not an upload). */
  fromVariant?: boolean;
}

const lineTotal = (l: Line) =>
  ((Number(l.quantity) || 0) *
    (Number(l.unitPrice) || 0) *
    (100 - (Number(l.discountPercent) || 0))) /
  100;

export default function QuotationPage({ loaderData }: Route.ComponentProps) {
  const { quotation: q, products, prefill } = loaderData;
  const asOrder = !q && prefill.asOrder;
  const fetcher = useFetcher<ActionResult>();
  const errors = fetcher.data?.errors ?? {};
  const mayManage = useCan()('quotations.manage');
  const editable =
    mayManage &&
    (!q ||
      q.status === QuotationStatus.DRAFT ||
      q.status === QuotationStatus.SENT ||
      // Declined: change it, then send it again.
      q.status === QuotationStatus.DECLINED);
  const [delivery, setDelivery] = useState(q?.delivery ?? false);
  // What the studio knows about this email fills the fields still empty.
  const formRef = useRef<HTMLFormElement>(null);
  const contact = useFetcher<QuotationLookup | null>();
  const [area, setArea] = useState<string | null>(q?.city ?? null);
  useEffect(() => {
    const found =
      contact.data && 'contact' in contact.data ? contact.data.contact : null;
    const form = formRef.current;
    if (!found || !form) return;
    const fill = (name: string, value: string | null) => {
      const input = form.elements.namedItem(name);
      if (value && input instanceof HTMLInputElement && !input.value.trim())
        input.value = value;
    };
    fill('customerName', found.name);
    fill('phone', found.phone);
    if (found.city && !area) {
      setDelivery(true);
      setArea(found.city);
      // The address field appears with the delivery box: filled once it is there.
      requestAnimationFrame(() => fill('addressLine', found.addressLine));
    }
  }, [contact.data]);
  const [lines, setLines] = useState<Line[]>(
    q?.lines.map((l) => ({
      productId: l.productId ?? '',
      sizeId: l.productSizeId ?? '',
      fromVariant: l.productSizeId !== null && l.printFile !== null,
      description: l.description,
      quantity: String(l.quantity),
      unitPrice: l.unitPrice,
      discountPercent: l.discountPercent,
      isCustom: l.isCustom,
      sizeX: l.size?.x ?? '',
      sizeY: l.size?.y ?? '',
      sizeZ: l.size?.z ?? '',
      printFile: l.printFile,
    })) ?? [
      {
        productId: '',
        sizeId: '',
        description: prefill.request?.fromProduct
          ? ''
          : (prefill.request?.title ?? ''),
        quantity: String(prefill.request?.quantity ?? 1),
        unitPrice: prefill.request?.file?.unitPrice ?? '',
        discountPercent: '0',
        isCustom: prefill.request !== null && !prefill.request.fromProduct,
        sizeX: prefill.request?.file?.size.x ?? '',
        sizeY: prefill.request?.file?.size.y ?? '',
        sizeZ: prefill.request?.file?.size.z ?? '',
        printFile: prefill.request?.file?.printFile ?? null,
      },
    ],
  );
  const requestId = q?.customRequestId ?? prefill.request?.id ?? null;
  const set = (i: number, change: Partial<Line>) =>
    setLines((all) => all.map((l, j) => (j === i ? { ...l, ...change } : l)));
  const total = lines.reduce((s, l) => s + lineTotal(l), 0);

  return (
    <>
      <AdminHeader
        trail={[
          asOrder
            ? { label: 'Orders', to: '/admin/orders' }
            : { label: 'Quotations', to: '/admin/quotations' },
        ]}
        related={loaderData.related}
        title={q ? q.number : asOrder ? 'New order' : 'New quotation'}
        intro={
          q
            ? `${q.expired ? 'Expired' : q.status.toLowerCase()} · for ${q.customer.email}${q.orderNumber ? ` · order ${q.orderNumber}` : ''}`
            : asOrder
              ? 'A sale you make yourself: a walk-in, a WhatsApp or phone order, a piece for a client. Who it is for and what they take; it opens as the order, ready to confirm and print. Prices in USD, taxes included, like the shop.'
              : 'For anyone with an email address: sending it emails the full quotation with a link to accept it online. Prices in USD, taxes included, like the shop.'
        }
        action={
          <span className="flex flex-wrap gap-4">
            {q && (
              <Link
                to={`/admin/quotations/${q.id}/preview`}
                className="text-sm underline underline-offset-4"
              >
                See it as the customer
              </Link>
            )}
            <Link
              to="/admin/quotations"
              className="text-sm underline underline-offset-4"
            >
              All quotations
            </Link>
          </span>
        }
      />
      {prefill.request?.fileProblem && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-warning bg-surface p-3 text-sm"
        >
          The request's file could not price the line:{' '}
          {prefill.request.fileProblem} Upload a file on the line below, or
          choose a product.
        </p>
      )}
      {q && prefill.notOrdered && (
        <p
          role="alert"
          className="mb-4 rounded-md border border-warning bg-surface p-3 text-sm"
        >
          Saved as this quotation, but it could not become an order yet:{' '}
          {prefill.notOrdered} Fix it below, then press{' '}
          <strong>Confirm: create the order</strong>.
        </p>
      )}
      {q && (
        <StatusBar
          steps={[
            { key: 'DRAFT', label: 'Draft' },
            { key: 'SENT', label: 'Sent' },
            { key: 'CONFIRMED', label: 'Sales order' },
          ]}
          current={q.status}
          aside={
            q.status === 'CANCELLED'
              ? 'Cancelled'
              : q.status === 'DECLINED'
                ? 'Declined by the customer'
                : q.expired && q.status !== 'CONFIRMED'
                  ? 'Expired'
                  : undefined
          }
        />
      )}
      <fetcher.Form ref={formRef} method="post" className="grid gap-6">
        <input type="hidden" name="intent" value={asOrder ? 'order' : 'save'} />
        {prefill.leadId && (
          <input
            type="hidden"
            name="leadId"
            value={q?.leadId ?? prefill.leadId}
          />
        )}
        {q?.leadId && !prefill.leadId && (
          <input type="hidden" name="leadId" value={q.leadId} />
        )}
        {requestId && (
          <input type="hidden" name="customRequestId" value={requestId} />
        )}
        <input
          type="hidden"
          name="lines"
          value={JSON.stringify(
            lines.map((l) => ({
              ...(l.productId ? { productId: l.productId } : {}),
              // The variant it quotes: counted on the product, printed from its file.
              ...(l.productId && l.sizeId ? { productSizeId: l.sizeId } : {}),
              description: l.description,
              quantity: Number(l.quantity),
              unitPrice: l.unitPrice,
              discountPercent: l.discountPercent || '0',
              isCustom: l.isCustom,
              ...(l.sizeX || l.sizeY || l.sizeZ
                ? { sizeXcm: l.sizeX, sizeYcm: l.sizeY, sizeZcm: l.sizeZ }
                : {}),
              ...(l.printFile && !l.fromVariant
                ? {
                    printFileKey: l.printFile.fileKey,
                    printMaterialId: l.printFile.materialId,
                    clientColours: clientColourNames(l.printFile),
                  }
                : {}),
            })),
          )}
        />
        <fieldset disabled={!editable} className="grid gap-6">
          <Panel title="Customer">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <Field
                label="Customer email"
                hint="No account needed: they get it by email"
                autoComplete="off"
                name="customerEmail"
                type="email"
                required
                defaultValue={q?.customer.email ?? prefill.email}
                error={errors['customerEmail']}
                onBlur={(e) => {
                  const email = e.currentTarget.value.trim();
                  if (editable && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
                    void contact.load(
                      `/admin/quotations/lookup?email=${encodeURIComponent(email)}`,
                    );
                }}
              />
              <Field
                label="Name for the order"
                name="customerName"
                required
                defaultValue={q?.customerName ?? prefill.name}
                error={errors['customerName']}
              />
              <Field
                label="Phone"
                name="phone"
                type="tel"
                required
                defaultValue={q?.phone ?? prefill.request?.phone}
                error={errors['phone']}
              />
              <Field
                label="Valid until"
                name="validUntil"
                type="date"
                required
                defaultValue={q?.validUntil ?? prefill.validUntil}
                error={errors['validUntil']}
              />
              <SelectField
                label="Payment"
                name="paymentMethod"
                defaultValue={q?.paymentMethod ?? PaymentMethod.TRANSFER}
              >
                {Object.values(PaymentMethod).map((m) => (
                  <option key={m} value={m}>
                    {PAYMENT_METHOD_LABELS[m]}
                  </option>
                ))}
              </SelectField>
              <CheckboxField
                label="Deliver it"
                name="delivery"
                checked={delivery}
                onChange={(e) => setDelivery(e.currentTarget.checked)}
              />
              {delivery && (
                <>
                  <DeliveryAreaField
                    key={area ?? 'none'}
                    value={area}
                    error={errors['city']}
                  />
                  <Field
                    label="Street, building, floor"
                    name="addressLine"
                    defaultValue={q?.addressLine ?? undefined}
                    error={errors['addressLine']}
                  />
                </>
              )}
            </div>
          </Panel>

          <Panel title="Lines">
            {lines.map((l, i) => (
              <div
                key={i}
                className="grid gap-2 border-b border-border pb-3 sm:grid-cols-[12rem_minmax(0,1fr)_5rem_7rem_6rem_auto] sm:items-end"
              >
                <SelectField
                  label="Product"
                  name={`line-${i}-product`}
                  value={l.productId}
                  onChange={(e) => {
                    const p = products.find(
                      (x) => x.id === e.currentTarget.value,
                    );
                    set(
                      i,
                      p
                        ? {
                            productId: p.id,
                            sizeId: '',
                            description: p.name,
                            unitPrice: p.price,
                            sizeX: '',
                            sizeY: '',
                            sizeZ: '',
                            printFile: null,
                          }
                        : { productId: '', sizeId: '' },
                    );
                  }}
                >
                  <option value="">Free text</option>
                  {PRODUCT_GROUPS.map((g) => {
                    const listed = products.filter(g.holds);
                    return listed.length === 0 ? null : (
                      <optgroup key={g.label} label={g.label}>
                        {listed.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                            {p.isCustom && !p.active
                              ? ' (not in the shop)'
                              : ''}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </SelectField>
                <Field
                  label="Description"
                  name={`line-${i}-description`}
                  value={l.description}
                  onChange={(e) =>
                    set(i, { description: e.currentTarget.value })
                  }
                />
                <Field
                  label="Qty"
                  name={`line-${i}-quantity`}
                  type="number"
                  min={1}
                  value={l.quantity}
                  onChange={(e) => set(i, { quantity: e.currentTarget.value })}
                />
                <Field
                  label="Unit price"
                  name={`line-${i}-price`}
                  inputMode="decimal"
                  value={l.unitPrice}
                  onChange={(e) => set(i, { unitPrice: e.currentTarget.value })}
                />
                <Field
                  label="Discount %"
                  name={`line-${i}-discount`}
                  inputMode="decimal"
                  value={l.discountPercent}
                  onChange={(e) =>
                    set(i, { discountPercent: e.currentTarget.value })
                  }
                />
                <div className="flex items-center gap-3 pb-2 text-sm">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      name={`line-${i}-custom`}
                      checked={l.isCustom}
                      onChange={(e) =>
                        set(i, { isCustom: e.currentTarget.checked })
                      }
                    />{' '}
                    Made to order
                  </label>
                  <span className="tabular-nums">
                    ${lineTotal(l).toFixed(2)}
                  </span>
                  {lines.length > 1 && (
                    <Button
                      variant="quiet"
                      onClick={() =>
                        setLines((all) => all.filter((_, j) => j !== i))
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
                <LineSize
                  index={i}
                  line={l}
                  slug={products.find((p) => p.id === l.productId)?.slug}
                  onChange={(change) => set(i, change)}
                />
                {!l.productId && (
                  <LinePrintFile
                    index={i}
                    printFile={l.printFile}
                    customRequestId={requestId}
                    onRead={(f) =>
                      set(i, {
                        printFile: f.printFile,
                        unitPrice: f.unitPrice,
                        sizeX: f.size.x,
                        sizeY: f.size.y,
                        sizeZ: f.size.z,
                        isCustom: true,
                        ...(l.description
                          ? {}
                          : { description: 'Custom print' }),
                      })
                    }
                    onRemove={() => set(i, { printFile: null })}
                  />
                )}
              </div>
            ))}
            {Object.entries(errors)
              .filter(([k]) => k.startsWith('lines'))
              .slice(0, 1)
              .map(([k, m]) => (
                <p key={k} className="text-sm text-danger">
                  {m}
                </p>
              ))}
            <div className="flex items-center justify-between">
              <Button
                variant="secondary"
                onClick={() =>
                  setLines((all) => [
                    ...all,
                    {
                      productId: '',
                      sizeId: '',
                      description: '',
                      quantity: '1',
                      unitPrice: '',
                      discountPercent: '0',
                      isCustom: false,
                      sizeX: '',
                      sizeY: '',
                      sizeZ: '',
                      printFile: null,
                    },
                  ])
                }
              >
                Add a line
              </Button>
              <p className="text-lg font-semibold">
                Total <Money amount={total.toFixed(2)} />
              </p>
            </div>
            <TextAreaField
              label="Note for the customer (optional)"
              name="note"
              defaultValue={q?.note ?? undefined}
              rows={2}
            />
          </Panel>
          {loaderData.pricing && (
            <CostAndProfit pricing={loaderData.pricing} lines={lines} />
          )}
        </fieldset>
        {editable && (
          <div className="flex items-center gap-3">
            <Button type="submit" disabled={fetcher.state !== 'idle'}>
              {q
                ? 'Save changes'
                : asOrder
                  ? 'Create the order'
                  : 'Create the quotation'}
            </Button>
            <SaveStatus state={fetcher.state} result={fetcher.data} />
          </div>
        )}
      </fetcher.Form>
      {q && <QuotationActions quotation={q} mayManage={mayManage} />}
      {q && mayManage && q.status !== QuotationStatus.CANCELLED && (
        <LinkPanel quotation={q} choices={loaderData.choices} />
      )}
    </>
  );
}

/**
 * What the lines printed from the request's priced file cost us (as kept on the request: the
 * shop's lines, the costs added there) and the profit left at the prices on this quotation, as
 * they are typed: a price changed by hand shows its own profit.
 */
function CostAndProfit({
  pricing,
  lines,
}: {
  pricing: KeptRequestPrice;
  lines: Line[];
}) {
  const priced = lines.filter((l) => l.printFile?.fileKey === pricing.fileKey);
  const pieces = priced.reduce((s, l) => s + (Number(l.quantity) || 0), 0);
  const cost = (Number(pricing.subtotal) / pricing.pieces) * pieces;
  const sold = priced.reduce((s, l) => s + lineTotal(l), 0);
  const profit = sold - cost;
  return (
    <Panel title="Cost and profit (only you see this)">
      {priced.length === 0 ? (
        <p className="text-sm text-text-muted">
          No line prints from the file priced on the request, so its cost isn't
          known here.
        </p>
      ) : (
        <div className="grid gap-1 text-sm">
          <p className="flex justify-between gap-3">
            <span>
              Cost of {pieces} piece{pieces === 1 ? '' : 's'} (as priced on the
              request)
            </span>
            <Money amount={cost.toFixed(2)} />
          </p>
          <p className="flex justify-between gap-3">
            <span>Sold at</span>
            <Money amount={sold.toFixed(2)} />
          </p>
          <p
            className={`flex justify-between gap-3 font-semibold ${profit < 0 ? 'text-danger' : ''}`}
          >
            <span>
              Profit
              {cost > 0
                ? ` (${((profit / cost) * 100).toFixed(0)} % of cost)`
                : ''}
            </span>
            <Money amount={profit.toFixed(2)} />
          </p>
          <p className="text-text-muted">
            Kept on the request by {pricing.keptBy},{' '}
            {studioDateTime(pricing.keptAt)}
            {pricing.added.length > 0 &&
              ` · costs added: ${pricing.added.map((a) => `${a.label} $${a.amount}`).join(', ')}`}
          </p>
        </div>
      )}
    </Panel>
  );
}

/** Which of its customer's leads or custom requests it is for; changed whenever that is noticed. */
function LinkPanel({
  quotation: q,
  choices,
}: {
  quotation: QuotationDetail;
  choices: QuotationLinkChoice[];
}) {
  const fetcher = useFetcher<SaveResult>();
  if (choices.length === 0) return null;
  const value = (c: {
    leadId: string | null;
    customRequestId: string | null;
  }) => `${c.leadId ?? ''}:${c.customRequestId ?? ''}`;
  const current = choices.find(
    (c) =>
      (q.leadId !== null && c.leadId === q.leadId) ||
      (q.customRequestId !== null && c.customRequestId === q.customRequestId),
  );
  return (
    <Panel title="What it is for" className="mt-6">
      <p className="text-sm text-text-muted">
        Linked to a lead or a custom request, it shows there, and they follow
        it: sent, they are quoted; accepted, the lead is won and the request
        becomes the order.
      </p>
      <fetcher.Form
        method="post"
        key={value(q)}
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="intent" value="link" />
        <SelectField
          label="Lead or custom request"
          name="for"
          defaultValue={current ? value(current) : ':'}
        >
          <option value=":">Nothing</option>
          {choices.map((c) => (
            <option key={value(c)} value={value(c)}>
              {c.label}
            </option>
          ))}
        </SelectField>
        <Button
          type="submit"
          variant="secondary"
          disabled={fetcher.state !== 'idle'}
        >
          Link it
        </Button>
        <SaveStatus state={fetcher.state} result={fetcher.data} />
      </fetcher.Form>
    </Panel>
  );
}
