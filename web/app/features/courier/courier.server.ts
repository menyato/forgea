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
