import type { LinkedQuotations } from '@forgea/types';
import { LinkQuotationDto } from '@forgea/validation';
import { data } from 'react-router';
import { type SaveResult, save, text } from '~/features/admin/staff.server';
import type { ApiClient } from '~/lib/api-client.server';

type Owner = { leadId: string } | { customRequestId: string };

/** A lead's or request's quotations (null: this person doesn't see quotations). */
export async function linkedQuotations(
  api: ApiClient,
  owner: Owner,
): Promise<LinkedQuotations | null> {
  const r = await api.get<LinkedQuotations>(
    `/quotations/linked?${new URLSearchParams(owner).toString()}`,
  );
  return r.ok ? r.data : null;
}

/** send-quotation | link-quotation | unlink-quotation, from a lead's or request's page. */
export async function quotationAction(
  api: ApiClient,
  form: FormData,
  owner: Owner,
) {
  const id = text(form, 'quotationId') ?? '';
  if (!/^[0-9a-f-]{36}$/.test(id))
    return data<SaveResult>({ error: 'Choose a quotation' }, { status: 400 });
  if (form.get('intent') === 'send-quotation') {
    const r = await api.post(`/quotations/${id}/send`);
    return r.ok
      ? data<SaveResult>({ ok: true })
      : data<SaveResult>({ error: r.message }, { status: r.status });
  }
  return save(
    LinkQuotationDto,
    form.get('intent') === 'link-quotation' ? owner : {},
    (dto) => api.put(`/quotations/${id}/link`, dto),
  );
}
