import type { Printable, PrintDelivery, StaffOrder } from '@forgea/types';
import { OrderCourierDto } from '@forgea/validation';
import { save, text } from '~/features/admin/staff.server';
import type { ApiClient } from '~/lib/api-client.server';

/** "Delivery money" saved, from the order's page or its delivery papers. */
export function saveCourier(api: ApiClient, orderId: string, form: FormData) {
  const who = form.get('who');
  return save(
    OrderCourierDto,
    {
      collect: text(form, 'collect'),
      amount: text(form, 'amount'),
      ...(who === null
        ? {}
        : { selfDelivery: who === 'studio', keepsFee: who === 'keeps' }),
    },
    (dto) => api.put(`/orders/${encodeURIComponent(orderId)}/courier`, dto),
  );
}

/**
 * An order's delivery papers (its delivery note and parcel label say the same): what they print,
 * and the order itself for the courier panel beside them (null when it can't be read).
 */
export async function deliveryPapers(api: ApiClient, orderId: string) {
  const id = encodeURIComponent(orderId);
  const [r, order] = await Promise.all([
    api.get<Printable<PrintDelivery>>(`/documents/deliveries/${id}`),
    api.get<StaffOrder>(`/orders/${id}`),
  ]);
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { p: r.data, orderId, order: order.ok ? order.data : null };
}
