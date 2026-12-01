import type { UploadedFile } from '@forgea/types';
import { data } from 'react-router';
import type { ApiClient } from '~/lib/api-client.server';
import type { UploadResult } from '~/routes/admin.products.$id/route';

/** Sends a form's chosen file to one of the API's upload routes; its key is the answer. */
export async function receiveUpload(
  api: ApiClient,
  form: FormData,
  path: `/uploads/${string}`,
) {
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return data<UploadResult>({ error: 'Choose a file' }, { status: 400 });
  }
  const upload = new FormData();
  upload.set('file', file, file.name);
  const r = await api.postForm<UploadedFile>(path, upload);
  return r.ok
    ? data<UploadResult>({ uploaded: r.data })
    : data<UploadResult>({ error: r.message }, { status: r.status });
}
