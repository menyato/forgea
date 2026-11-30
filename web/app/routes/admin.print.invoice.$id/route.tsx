import type { Printable, PrintInvoice } from '@forgea/types';
import { PrintPage } from '~/features/documents/print-page';
import { InvoiceSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An invoice, credit note or draft, ready to print. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<Printable<PrintInvoice>>(
      `/documents/invoices/${encodeURIComponent(params.id)}`,
    );
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { p: r.data, id: params.id };
}

export function meta({ loaderData: d }: Route.MetaArgs) {
  // The PDF's suggested name.
  return [
    { title: `${d?.p.document.number?.replaceAll('/', '-') ?? 'Invoice'}` },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintInvoicePage({ loaderData }: Route.ComponentProps) {
  const { p, id } = loaderData;
  return (
    <PrintPage
      title={`Print ${p.document.number ?? 'the draft'}`}
      paper={p.settings.forms.INVOICE.paper}
      back={{
        to: `/admin/accounting/invoices/${id}`,
        label: 'Back to the invoice',
      }}
    >
      {(paper) => <InvoiceSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
