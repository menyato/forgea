import type { Printable, PrintDelivery } from '@forgea/types';
import { PrintPage } from '~/features/documents/print-page';
import { DeliverySheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order's delivery note, ready to print. */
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
    { title: `Delivery ${d?.p.document.orderNumber ?? ''}`.trim() },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintDeliveryPage({
  loaderData,
}: Route.ComponentProps) {
  const { p, orderId } = loaderData;
  return (
    <PrintPage
      title={`Print the delivery note of ${p.document.orderNumber}`}
      paper={p.settings.forms.DELIVERY.paper}
      back={{ to: `/admin/orders/${orderId}`, label: 'Back to the order' }}
      also={[
        { to: `/admin/print/label/${orderId}`, label: 'Parcel label' },
        { to: `/admin/orders/${orderId}#courier`, label: 'What to collect' },
      ]}
    >
      {(paper) => <DeliverySheet p={p} paper={paper} />}
    </PrintPage>
  );
}
