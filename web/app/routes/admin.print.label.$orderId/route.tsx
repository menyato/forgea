import type { Printable, PrintDelivery } from '@forgea/types';
import { PrintPage } from '~/features/documents/print-page';
import { LabelSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order's parcel label, ready to print. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<Printable<PrintDelivery>>(
      `/documents/deliveries/${encodeURIComponent(params.orderId)}`,
    );
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { p: r.data, orderId: params.orderId };
}

export function meta({ loaderData: d }: Route.MetaArgs) {
  return [
    { title: `Label ${d?.p.document.orderNumber ?? ''}`.trim() },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintLabelPage({ loaderData }: Route.ComponentProps) {
  const { p, orderId } = loaderData;
  return (
    <PrintPage
      title={`Print the parcel label of ${p.document.orderNumber}`}
      paper={p.settings.forms.LABEL.paper}
      back={{ to: `/admin/orders/${orderId}`, label: 'Back to the order' }}
      also={[
        { to: `/admin/print/delivery/${orderId}`, label: 'Delivery note' },
        { to: `/admin/orders/${orderId}#courier`, label: 'What to collect' },
      ]}
    >
      {(paper) => <LabelSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
