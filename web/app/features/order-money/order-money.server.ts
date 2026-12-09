import type { MoneyReceived, OrderMoney } from '@forgea/types';
import {
  AddOrderCostDto,
  GiveDiscountDto,
  GiveShareDto,
  PaySharesDto,
  ReceiveMoneyDto,
} from '@forgea/validation';
import { data } from 'react-router';
import {
  checked,
  type SaveResult,
  save,
  text,
} from '~/features/admin/staff.server';
import type { ApiClient } from '~/lib/api-client.server';

const ID = /^[0-9a-f-]{36}$/;
const enc = encodeURIComponent;

/** One order's money, for whoever may see it. */
export async function orderMoney(
  api: ApiClient,
  orderId: string,
): Promise<OrderMoney | null> {
  const r = await api.get<OrderMoney>(`/orders/${enc(orderId)}/money`);
  return r.ok ? r.data : null;
}

/**
 * What the money panel sends (`money-…` intents), from the order's page or its invoice's: null
 * when the form is another one.
 */
export async function orderMoneyAction(
  api: ApiClient,
  orderId: string,
  form: FormData,
) {
  const intent = form.get('intent');
  if (typeof intent !== 'string' || !intent.startsWith('money-')) return null;
  const path = `/orders/${enc(orderId)}`;
  const requestKey = text(form, 'requestKey');
  const when = {
    requestKey,
    date: text(form, 'date'),
    paidFrom: text(form, 'paidFrom'),
  };
  if (intent === 'money-receive') {
    // What was recorded comes back, so the panel can offer its receipts and invoice to print.
    let received: MoneyReceived | undefined;
    const result = await save(
      ReceiveMoneyDto,
      {
        requestKey,
        amount: text(form, 'amount'),
        method: text(form, 'method'),
        date: text(form, 'date'),
        extraFor: text(form, 'extraFor'),
        extraLabel: text(form, 'extraLabel'),
        emailInvoice: checked(form, 'emailInvoice'),
      },
      async (dto) => {
        const r = await api.post<MoneyReceived>(`${path}/receive`, dto);
        if (r.ok) received = r.data;
        return r;
      },
    );
    return received ? { ok: true as const, received } : result;
  }
  if (intent === 'money-discount')
    return save(
      GiveDiscountDto,
      {
        requestKey,
        amount: text(form, 'amount'),
        reason: text(form, 'reason'),
        date: text(form, 'date'),
      },
      (dto) => api.post(`${path}/discount`, dto),
    );
  if (intent === 'money-cost')
    return save(
      AddOrderCostDto,
      {
        ...when,
        label: text(form, 'label'),
        amount: text(form, 'amount'),
        partId: text(form, 'partId'),
        quantity: text(form, 'quantity'),
        onInvoice: checked(form, 'onInvoice'),
      },
      (dto) => api.post(`${path}/costs`, dto),
    );
  if (intent === 'money-share') {
    const percent = form.get('how') === 'PERCENT';
    const who = text(form, 'personId');
    return save(
      GiveShareDto,
      {
        ...when,
        ...(who === 'new'
          ? { newPerson: text(form, 'newPerson') }
          : { personId: who }),
        reason: text(form, 'reason'),
        ...(percent
          ? { percent: text(form, 'percent'), base: text(form, 'base') }
          : { amount: text(form, 'amount') }),
        note: text(form, 'note'),
      },
      (dto) => api.post(`${path}/shares`, dto),
    );
  }
  if (intent === 'money-pay')
    return save(
      PaySharesDto,
      {
        requestKey,
        shareIds: [text(form, 'shareId')],
        paidFrom: text(form, 'paidFrom'),
        date: text(form, 'date'),
      },
      (dto) =>
        api.post(`/people/${enc(text(form, 'personId') ?? '')}/payments`, dto),
    );
  const id = text(form, 'id') ?? '';
  if (!ID.test(id))
    return data<SaveResult>({ error: 'Reload the page' }, { status: 400 });
  const r =
    intent === 'money-unpay'
      ? await api.delete(`/people/shares/${enc(id)}/payment`)
      : await api.delete(
          `${path}/${intent === 'money-cost-remove' ? 'costs' : 'shares'}/${enc(id)}`,
        );
  return r.ok
    ? data<SaveResult>({ ok: true })
    : data<SaveResult>({ error: r.message }, { status: r.status });
}
