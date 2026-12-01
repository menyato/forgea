export { unlessAsking as shouldRevalidate } from '~/lib/revalidate';
import type { AdminShowcaseDetail, ShowcaseProduct } from '@forgea/types';
import { SaveShowcaseItemDto, ShowcaseModelDto } from '@forgea/validation';
import { data, Link } from 'react-router';
import { buttonClass } from '~/components/ui/button';
import { AdminHeader } from '~/features/admin/admin-ui';
import { DeleteRecord } from '~/features/admin/delete-record';
import { save, text } from '~/features/admin/staff.server';
import { ShowcaseForm } from '~/features/showcase/showcase-form';
import {
  showcaseUpload,
  showcaseValues,
} from '~/features/showcase/showcase-values.server';
import { validateForm } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import { readUploadForm } from '~/lib/upload-guard.server';
import type { Route } from './+types/route';

export async function loader({ params, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [item, products] = await Promise.all([
    api.get<AdminShowcaseDetail>(`/showcase/${encodeURIComponent(params.id)}`),
    api.get<ShowcaseProduct[]>('/showcase/products'),
  ]);
  if (!item.ok) throw new Response(item.message, { status: item.status });
  if (!products.ok)
    throw new Response(products.message, { status: products.status });
  return { item: item.data, products: products.data };
}

/** upload-image | upload-model | order-model (one of its order's, copied) | save */
export async function action({ request, params, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const form = await readUploadForm(request, api);
  if (form.get('intent') === 'order-model') {
    const parsed = validateForm(ShowcaseModelDto, { key: text(form, 'key') });
    if (!parsed.ok)
      return data(
        { error: 'Choose one of the order’s models' },
        { status: 400 },
      );
    const r = await api.post<{ key: string }>(
      `/showcase/${encodeURIComponent(params.id)}/model`,
      parsed.value,
    );
    return r.ok
      ? data({ key: r.data.key })
      : data({ error: r.message }, { status: r.status });
  }
  return (
    showcaseUpload(api, form) ??
    save(SaveShowcaseItemDto, showcaseValues(form), (dto) =>
      api.put(`/showcase/${encodeURIComponent(params.id)}`, dto),
    )
  );
}

export default function EditShowcaseItem({ loaderData }: Route.ComponentProps) {
  const { item, products } = loaderData;
  return (
    <>
      <AdminHeader
        trail={[{ label: 'Showcase', to: '/admin/showcase' }]}
        title={item.title}
        intro={
          item.published
            ? `Anyone can see it at /showcase/${item.slug}.`
            : 'Not published: only the team sees it.'
        }
        action={
          <>
            {item.order && (
              <Link
                to={`/admin/orders/${item.order.id}`}
                className="text-sm underline underline-offset-4"
              >
                Order {item.order.number}
              </Link>
            )}
            {item.published && (
              <Link
                to={`/showcase/${item.slug}`}
                className={buttonClass('secondary')}
              >
                See the page
              </Link>
            )}
          </>
        }
      />
      <ShowcaseForm key={item.id} item={item} products={products} />
      <div className="mt-8 border-t border-border pt-4">
        <DeleteRecord kind="showcaseItem" id={item.id} what="this page" />
      </div>
    </>
  );
}
