import type { Printable, PrintReceipt } from '@forgea/types';
import { PrintPage } from '~/features/documents/print-page';
import { ReceiptSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** A payment's receipt (or a refund's), ready to print. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<Printable<PrintReceipt>>(
      `/documents/receipts/${encodeURIComponent(params.id)}`,
    );
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { p: r.data };
}

export function meta({ loaderData: d }: Route.MetaArgs) {
  return [
    {
      title:
        `Receipt ${d?.p.document.number.replaceAll('/', '-') ?? ''}`.trim(),
    },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintReceiptPage({ loaderData }: Route.ComponentProps) {
  const { p } = loaderData;
  return (
    <PrintPage
      title={`Print receipt ${p.document.number}`}
      paper={p.settings.forms.RECEIPT.paper}
      back={{ to: '/admin/accounting', label: 'Invoices' }}
    >
      {(paper) => <ReceiptSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
