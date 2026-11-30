import {
  DOCUMENT_KIND_LABELS,
  DOCUMENT_KINDS,
  type DocumentKind,
  type DocumentSettings,
} from '@forgea/types';
import { SaveDocumentSettingsDto } from '@forgea/validation';
import { useEffect, useState } from 'react';
import { data, useFetcher, useRouteLoaderData } from 'react-router';
import { Button } from '~/components/ui/button';
import { ConfirmButton } from '~/components/ui/confirm-button';
import { AdminHeader, SaveStatus } from '~/features/admin/admin-ui';
import { type SaveResult, save } from '~/features/admin/staff.server';
import { samples } from '~/features/documents/samples';
import {
  DeliverySheet,
  InvoiceSheet,
  LabelSheet,
  ReceiptSheet,
} from '~/features/documents/sheets';
import { jsonField } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import { studioToday } from '~/lib/studio-time';
import type { loader as rootLoader } from '~/root';
import type { Route } from './+types/route';
import { BusinessFields, FormFields, LookFields } from './fields';
import { Fitted } from './fitted';

export async function loader({ context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<DocumentSettings>('/documents/settings');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { settings: r.data, today: studioToday() };
}

export async function action({ request, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const form = await request.formData();
  if (form.get('intent') === 'reset') {
    const r = await api.delete('/documents/settings');
    return r.ok
      ? data<SaveResult>({ ok: true })
      : data<SaveResult>({ error: r.message }, { status: r.status });
  }
  const given = jsonField(form, 'settings');
  return save(
    SaveDocumentSettingsDto,
    typeof given === 'object' && given !== null ? { ...given } : {},
    (dto) => api.put('/documents/settings', dto),
  );
}

type Tab = 'GENERAL' | DocumentKind;

/** The printed forms: what they say and show and how they look, beside the paper itself. */
export default function DocumentsPage({ loaderData }: Route.ComponentProps) {
  const { settings: saved, today } = loaderData;
  const [settings, setSettings] = useState(saved);
  // Saved (cleaned up), or standard again: what the API now says.
  useEffect(() => setSettings(saved), [saved]);
  const [tab, setTab] = useState<Tab>('GENERAL');
  const fetcher = useFetcher<SaveResult>();
  const store = useRouteLoaderData<typeof rootLoader>('root')?.store ?? null;
  const kind: DocumentKind = tab === 'GENERAL' ? 'INVOICE' : tab;
  const changed = JSON.stringify(settings) !== JSON.stringify(saved);
  const example = samples(settings, store, today);
  const paper = settings.forms[kind].paper;
  return (
    <>
      <AdminHeader
        title="Printed forms"
        intro="Your invoices, receipts, delivery notes and parcel labels: your logo, your words, what each one shows. Print them from an order or an invoice."
      />
      <div
        role="tablist"
        aria-label="Forms"
        className="mb-4 flex flex-wrap gap-2"
      >
        {(['GENERAL', ...DOCUMENT_KINDS] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className="rounded-pill border border-border px-4 py-1.5 text-sm aria-selected:border-accent aria-selected:bg-accent aria-selected:text-on-accent"
          >
            {t === 'GENERAL' ? 'Logo and business' : DOCUMENT_KIND_LABELS[t]}
          </button>
        ))}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        <div className="grid grid-cols-1 content-start gap-6">
          {tab === 'GENERAL' ? (
            <>
              <LookFields
                look={settings.look}
                onChange={(look) => setSettings((s) => ({ ...s, look }))}
              />
              <BusinessFields
                business={settings.business}
                errors={fetcher.data?.errors ?? {}}
                whatsapp={store?.whatsappPhone ?? null}
                onChange={(business) =>
                  setSettings((s) => ({ ...s, business }))
                }
              />
            </>
          ) : (
            <FormFields
              key={tab}
              kind={tab}
              form={settings.forms[tab]}
              onChange={(form) =>
                setSettings((s) => ({
                  ...s,
                  forms: { ...s.forms, [tab]: form },
                }))
              }
            />
          )}
          <fetcher.Form
            method="post"
            className="sticky bottom-0 flex flex-wrap items-center gap-3 border-t border-border bg-background py-3"
          >
            <input
              type="hidden"
              name="settings"
              value={JSON.stringify(settings)}
            />
            <Button
              type="submit"
              disabled={!changed || fetcher.state !== 'idle'}
            >
              Save the forms
            </Button>
            <ConfirmButton
              name="intent"
              value="reset"
              variant="secondary"
              question="Put every form back to the standard one?"
              yes="Yes, put them back"
            >
              Standard forms
            </ConfirmButton>
            <SaveStatus state={fetcher.state} result={fetcher.data} />
            {changed && fetcher.state === 'idle' && (
              <span className="text-sm text-text-muted">Not saved yet</span>
            )}
          </fetcher.Form>
        </div>
        <section
          aria-label={`How the ${DOCUMENT_KIND_LABELS[kind].toLowerCase()} prints`}
          className="min-w-0 xl:sticky xl:top-24 xl:self-start"
        >
          <Fitted paper={paper}>
            {kind === 'INVOICE' ? (
              <InvoiceSheet p={example.INVOICE} paper={paper} />
            ) : kind === 'RECEIPT' ? (
              <ReceiptSheet p={example.RECEIPT} paper={paper} />
            ) : kind === 'DELIVERY' ? (
              <DeliverySheet p={example.DELIVERY} paper={paper} />
            ) : (
              <LabelSheet p={example.LABEL} paper={paper} />
            )}
          </Fitted>
          <p className="pt-2 text-sm text-text-muted">
            An example order. Yours print with their own numbers.
          </p>
        </section>
      </div>
    </>
  );
}
