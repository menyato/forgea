import { metaT, useT } from '~/features/language/use-t';
import type { ShowcaseView } from '@forgea/types';
import { useState } from 'react';
import { Link } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { buttonClass } from '~/components/ui/button';
import { NEUTRAL_MODEL } from '~/features/model-viewer/model-source';
import { ModelThumbnail } from '~/features/model-viewer/model-thumbnail';
import { seoMeta, siteOrigin } from '~/features/seo/seo';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return seoMeta({
    origin: siteOrigin(matches),
    path: '/showcase',
    title: t('From a picture to a print — Forgea'),
    description: t(
      'What clients gave us and what we made of it: their picture, our 3D model and the print.',
    ),
  });
}

export async function loader({ context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .shared<ShowcaseView[]>('/showcase/published');
  if (!r.ok) throw new Response(r.message, { status: r.status });
  return { items: r.data };
}

export default function Showcase({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { items } = loaderData;
  return (
    <main className={`${PAGE_WIDTH} grid grid-cols-1 gap-8 py-10`}>
      <header className="grid gap-3">
        <h1 className="max-w-[18ch] font-display text-[clamp(2.5rem,5vw,4.5rem)] leading-[0.95] font-extrabold tracking-tight text-balance">
          {t('From a picture to a print.')}
        </h1>
        <p className="max-w-[52ch] text-lg text-text-muted">
          {t('What clients gave us and what we made of it.')}
        </p>
      </header>
      {items.length === 0 ? (
        <p className="text-text-muted">{t('Nothing to show yet.')}</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,24rem),1fr))] gap-x-6 gap-y-10">
          {items.map((item) => (
            <li key={item.slug}>
              <Card item={item} />
            </li>
          ))}
        </ul>
      )}
      <p>
        <Link to="/custom" className={buttonClass('primary', 'px-6 py-3')}>
          {t('Tell us what to make')}
        </Link>
      </p>
    </main>
  );
}

/** What they gave on the left, what we made on the right (its photo, else its model). */
function Card({ item }: { item: ShowcaseView }) {
  const t = useT();
  const [active, setActive] = useState(false);
  const photo = item.photoKeys[0];
  return (
    <article
      className="group relative grid gap-3"
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-1 overflow-hidden rounded-lg">
        <div className="aspect-square bg-surface">
          {item.beforeImageKeys[0] && (
            <img
              src={`/media/${item.beforeImageKeys[0]}`}
              alt={t('What the client gave')}
              loading="lazy"
              className="size-full object-cover"
            />
          )}
        </div>
        <div className="aspect-square bg-surface">
          {photo ? (
            <img
              src={`/media/${photo}`}
              alt={t('What we made')}
              loading="lazy"
              className="size-full object-cover"
            />
          ) : (
            item.modelKey && (
              <ModelThumbnail
                modelKey={item.modelKey}
                color={NEUTRAL_MODEL}
                turning={active}
                fallback={null}
              />
            )
          )}
        </div>
      </div>
      <h2 className="font-display text-xl leading-tight font-bold">
        <Link
          to={`/showcase/${item.slug}`}
          className="rounded-sm group-hover:underline after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          {item.title}
        </Link>
      </h2>
      <p className="line-clamp-2 text-sm text-text-muted">{item.story}</p>
    </article>
  );
}
