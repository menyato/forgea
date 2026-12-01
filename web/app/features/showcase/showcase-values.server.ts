import { checked, text } from '~/features/admin/staff.server';
import { receiveUpload } from '~/features/admin/upload.server';
import type { ApiClient } from '~/lib/api-client.server';
import { jsonField } from '~/lib/forms.server';

/** A showcase page's form, as `SaveShowcaseItemDto` reads it. */
export const showcaseValues = (form: FormData) => ({
  title: text(form, 'title'),
  slug: text(form, 'slug'),
  story: text(form, 'story'),
  clientName: text(form, 'clientName'),
  clientNameShown: checked(form, 'clientNameShown'),
  beforeImageKeys: jsonField(form, 'beforeImageKeys') ?? [],
  photoKeys: jsonField(form, 'photoKeys') ?? [],
  modelFileKey: text(form, 'modelFileKey'),
  productId: text(form, 'productId'),
  sortOrder: text(form, 'sortOrder'),
  published: checked(form, 'published'),
});

/** A picture or model added on the page; null when the form is the page's own save. */
export function showcaseUpload(api: ApiClient, form: FormData) {
  switch (form.get('intent')) {
    case 'upload-image':
      return receiveUpload(api, form, '/uploads/showcase-image');
    case 'upload-model':
      return receiveUpload(api, form, '/uploads/showcase-model');
    default:
      return null;
  }
}
