import { PapersCourier } from '~/features/courier/courier-panel';
import { deliveryPapers, saveCourier } from '~/features/courier/courier.server';
import { PrintPage } from '~/features/documents/print-page';
import { LabelSheet } from '~/features/documents/sheets';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order's parcel label, ready to print. */
export function loader({ params, context }: Route.LoaderArgs) {
  return deliveryPapers(context.get(apiContext), params.orderId);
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
  return (
    <PrintPage
      title={`Print the parcel label of ${p.document.orderNumber}`}
      paper={p.settings.forms.LABEL.paper}
      back={{ to: `/admin/orders/${orderId}`, label: 'Back to the order' }}
      also={[
        { to: `/admin/print/delivery/${orderId}`, label: 'Delivery note' },
      ]}
      controls={<PapersCourier order={order} />}
    >
      {(paper) => <LabelSheet p={p} paper={paper} />}
    </PrintPage>
  );
}
