import type { Printable, PrintInvoice } from '@forgea/types';
import { PrintPage } from '~/features/documents/print-page';
import { InvoiceSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order as a proforma invoice, before its invoice is made. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<Printable<PrintInvoice>>(
      `/documents/proforma/${encodeURIComponent(params.orderId)}`,
    );
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { p: r.data, orderId: params.orderId };
}

export function meta({ loaderData: d }: Route.MetaArgs) {
  return [
    { title: `Proforma ${d?.p.document.orderNumber ?? ''}`.trim() },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintProformaPage({
  loaderData,
}: Route.ComponentProps) {
  const { p, orderId } = loaderData;
  return (
    <PrintPage
      title={`Print a proforma for ${p.document.orderNumber}`}
      paper={p.settings.forms.INVOICE.paper}
      back={{ to: `/admin/orders/${orderId}`, label: 'Back to the order' }}
    >
      {(paper) => <InvoiceSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
