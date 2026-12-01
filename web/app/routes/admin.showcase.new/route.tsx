export { unlessAsking as shouldRevalidate } from '~/lib/revalidate';
import type { AdminShowcaseView, ShowcaseProduct } from '@forgea/types';
import { SaveShowcaseItemDto } from '@forgea/validation';
import { AdminHeader } from '~/features/admin/admin-ui';
import { saveNew } from '~/features/admin/staff.server';
import { ShowcaseForm } from '~/features/showcase/showcase-form';
import {
  showcaseUpload,
  showcaseValues,
} from '~/features/showcase/showcase-values.server';
import { apiContext } from '~/lib/request.server';
import { readUploadForm } from '~/lib/upload-guard.server';
import type { Route } from './+types/route';

export async function loader({ context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<ShowcaseProduct[]>('/showcase/products');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { products: r.data };
}

/** upload-image | upload-model | save: a new page, which opens. */
export async function action({ request, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const form = await readUploadForm(request, api);
  return (
    showcaseUpload(api, form) ??
    saveNew(
      SaveShowcaseItemDto,
      showcaseValues(form),
      (dto) => api.post<AdminShowcaseView>('/showcase', dto),
      (created) => `/admin/showcase/${created.id}`,
    )
  );
}

export default function NewShowcaseItem({ loaderData }: Route.ComponentProps) {
  return (
    <>
      <AdminHeader
        title="New showcase page"
        intro="Custom work shown to visitors: what the client gave, the model we made of it and the print. Nothing shows until it is published."
        trail={[{ label: 'Showcase', to: '/admin/showcase' }]}
      />
      <ShowcaseForm products={loaderData.products} />
    </>
  );
}
