import type { Printable, PrintDelivery, StaffOrder } from '@forgea/types';
import { useCan } from '~/features/admin/access';
import { CourierPanel } from '~/features/courier/courier-panel';
import { saveCourier } from '~/features/courier/courier.server';
import { PrintPage } from '~/features/documents/print-page';
import { LabelSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order's parcel label, ready to print. */
export async function loader({ params, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const id = encodeURIComponent(params.orderId);
  const [r, order] = await Promise.all([
    api.get<Printable<PrintDelivery>>(`/documents/deliveries/${id}`),
    api.get<StaffOrder>(`/orders/${id}`),
  ]);
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return {
    p: r.data,
    orderId: params.orderId,
    order: order.ok ? order.data : null,
  };
}

/** What is collected and who delivers, decided on the paper itself. */
export async function action({ request, params, context }: Route.ActionArgs) {
  return saveCourier(
    context.get(apiContext),
    params.orderId,
    await request.formData(),
  );
}

export function meta({ loaderData: d }: Route.MetaArgs) {
  return [
    { title: `Label ${d?.p.document.orderNumber ?? ''}`.trim() },
    { name: 'robots', content: 'noindex' },
  ];
}

export default function PrintLabelPage({ loaderData }: Route.ComponentProps) {
  const { p, orderId, order } = loaderData;
  const can = useCan();
  return (
    <PrintPage
      title={`Print the parcel label of ${p.document.orderNumber}`}
      paper={p.settings.forms.LABEL.paper}
      back={{ to: `/admin/orders/${orderId}`, label: 'Back to the order' }}
      also={[
        { to: `/admin/print/delivery/${orderId}`, label: 'Delivery note' },
      ]}
      controls={
        order && (
          <CourierPanel
            key={JSON.stringify(order.courier)}
            order={order}
            mayChange={can('orders.manage')}
          />
        )
      }
    >
      {(paper) => <LabelSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
