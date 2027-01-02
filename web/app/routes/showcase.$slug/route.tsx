import { metaT, useT } from '~/features/language/use-t';
import type { ShowcaseView } from '@forgea/types';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { buttonClass } from '~/components/ui/button';
import { ModelViewer } from '~/features/model-viewer/model-viewer';
import { seoMeta, siteOrigin } from '~/features/seo/seo';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

export function meta({ loaderData: d, matches }: Route.MetaArgs) {
  const t = metaT(matches);
  if (!d) return [{ title: t('Page not found — Forgea') }];
  const photo = d.item.photoKeys[0] ?? d.item.beforeImageKeys[0];
  return seoMeta({
    origin: siteOrigin(matches),
    path: `/showcase/${d.item.slug}`,
    title: `${t(d.item.title)} — Forgea`,
    description: d.item.story.slice(0, 160),
    image: photo && `/media/${photo}`,
  });
}

export async function loader({ params, context }: Route.LoaderArgs) {
  const r = await context
    .get(apiContext)
    .get<ShowcaseView>(
      `/showcase/published/${encodeURIComponent(params.slug)}`,
    );
  if (!r.ok) throw new Response('Page not found', { status: r.status });
  return { item: r.data };
}

/** The columns for two steps or three: the model, in the middle of three, is the widest. */
const COLUMNS: Record<number, string> = {
  1: 'md:grid-cols-1',
  2: 'md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]',
  3: 'lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_minmax(0,1fr)]',
};

export default function ShowcasePage({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { item } = loaderData;
  const [given, ...more] = item.beforeImageKeys;
  const [print, ...photos] = item.photoKeys;
  const steps: { label: string; hint?: string; show: ReactNode }[] = [
    ...(given
      ? [
          {
            label: 'What we were given',
            show: (
              <Picture
                src={given}
                alt={t('What the client gave for {0}', item.title)}
                fit="object-contain"
              />
            ),
          },
        ]
      : []),
    ...(item.modelKey
      ? [
          {
            label: 'What we modelled',
            hint: 'Drag to turn it',
            show: (
              <ModelViewer
                modelKey={item.modelKey}
                label={item.title}
                className="lg:aspect-auto lg:h-full"
              />
            ),
          },
        ]
      : []),
    ...(print
      ? [
          {
            label: 'What came off the printer',
            show: (
              <Picture
                src={print}
                alt={t('{0}, printed', item.title)}
                fit="object-cover"
              />
            ),
          },
        ]
      : []),
  ];
  return (
    <main className={`${PAGE_WIDTH} grid grid-cols-1 gap-10 py-10`}>
      <header className="grid gap-3">
        <nav aria-label={t('Breadcrumb')} className="text-sm text-text-muted">
          <Link to="/custom" className="hover:underline">
            {t('Custom order')}
          </Link>
          {' / '}
          <Link to="/showcase" className="hover:underline">
            {t('From a picture to a print')}
          </Link>
        </nav>
        <h1 className="max-w-[20ch] font-display text-[clamp(2.5rem,6vw,5rem)] leading-[0.95] font-extrabold tracking-tight text-balance break-words">
          {item.title}
        </h1>
        {item.clientName && (
          <p className="text-lg text-text-muted">
            {t('Made for')} {item.clientName}
          </p>
        )}
      </header>

      <ol
        className={`grid grid-cols-1 gap-x-4 gap-y-8 ${COLUMNS[steps.length] ?? ''}`}
      >
        {steps.map((step, i) => (
          <li
            key={step.label}
            className="grid grid-cols-1 grid-rows-[auto_minmax(0,1fr)] gap-3 border-t-4 border-accent pt-3"
          >
            <p className="flex items-baseline gap-3">
              <span
                aria-hidden="true"
                className="font-display text-3xl leading-none font-extrabold"
              >
                {i + 1}
              </span>
              <span className="font-semibold">{t(step.label)}</span>
              {step.hint && (
                <span className="ms-auto text-sm text-text-muted">
                  {t(step.hint)}
                </span>
              )}
            </p>
            <figure className="overflow-hidden rounded-lg bg-surface lg:h-[34rem]">
              {step.show}
            </figure>
          </li>
        ))}
      </ol>

      <div className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <section className="grid content-start gap-4">
          <h2 className="font-display text-3xl font-bold">
            {t('How it was made')}
          </h2>
          <p className="max-w-[60ch] text-lg leading-relaxed break-words whitespace-pre-line">
            {item.story}
          </p>
        </section>
        {more.length + photos.length > 0 && (
          <div className="grid grid-cols-1 content-start gap-8">
            <Pictures
              title={t('More of the print')}
              keys={photos}
              alt={t('{0}, printed', item.title)}
            />
            <Pictures
              title={t('More of what we were given')}
              keys={more}
              alt={t('Given for {0}', item.title)}
            />
          </div>
        )}
      </div>

      <section className="grid items-center gap-5 rounded-lg bg-surface p-6 sm:p-10 md:grid-cols-[minmax(0,1fr)_auto]">
        <div className="grid gap-2">
          <h2 className="font-display text-3xl font-bold">
            {t('Have a picture of your own?')}
          </h2>
          <p className="max-w-[52ch] text-text-muted">
            {t(
              'Send it with a few words about what it has to do; we reply with a quote.',
            )}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <Link
            to="/custom"
            className={buttonClass('primary', 'px-6 py-3 text-base')}
          >
            {t('Tell us what to make')}
          </Link>
          {item.product && (
            <Link
              to={`/products/${item.product.slug}`}
              className="underline underline-offset-4"
            >
              {t(item.product.name)} {t('in the shop')}
            </Link>
          )}
        </div>
      </section>
    </main>
  );
}

function Picture({
  src,
  alt,
  fit,
}: {
  src: string;
  alt: string;
  fit: 'object-contain' | 'object-cover';
}) {
  return (
    <img
      src={`/media/${src}`}
      alt={alt}
      className={`aspect-square w-full lg:aspect-auto lg:h-full ${fit}`}
    />
  );
}

function Pictures({
  title,
  keys,
  alt,
}: {
  title: string;
  keys: readonly string[];
  alt: string;
}) {
  const t = useT();
  if (keys.length === 0) return null;
  return (
    <section className="grid grid-cols-1 gap-4">
      <h2 className="font-display text-2xl font-bold">{title}</h2>
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,16rem),1fr))] gap-4">
        {keys.map((key, i) => (
          <li key={key} className="overflow-hidden rounded-lg bg-surface">
            <img
              src={`/media/${key}`}
              alt={t('{0}, picture {1}', alt, i + 2)}
              loading="lazy"
              className="aspect-[4/3] w-full object-contain"
            />
          </li>
        ))}
      </ul>
    </section>
  );
}
