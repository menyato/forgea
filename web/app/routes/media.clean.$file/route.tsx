import { isMediaKey } from '@forgea/validation/constants';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/**
 * Product models and photos, relayed from the API (browsers never call it). Same URL shape
 * as the object key, so a key from the API maps straight to /media/<key>.
 */
export async function loader({ params, url, context }: Route.LoaderArgs) {
  const key = `clean/${params.file}`;
  if (!isMediaKey(key)) throw notFound();
  const api = context.get(apiContext);
  // ?download=1: the dashboard's Download button (the API only honours it for staff).
  const download = url.searchParams.get('download') === '1';
  const upstream = await api.file(
    `/media/${key}${download ? '?download=1' : ''}`,
  );
  // Too many at once: say so (with when to retry), rather than "not found", which would
  // make the page show the model as missing.
  if (upstream.status === 429) {
    throw new Response('Too many requests', {
      status: 429,
      headers: {
        'retry-after': upstream.headers.get('retry-after') ?? '5',
        'cache-control': 'no-store',
      },
    });
  }
  if (!upstream.ok || !upstream.body) throw notFound();
  // Session cookies the API set are added by apiMiddleware.
  const headers = new Headers();
  for (const name of [
    'content-type',
    'content-length',
    'cache-control',
    'content-disposition',
  ]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  // Models and photos come already compressed: re-compressing megabytes on every request costs
  // the server CPU for next to nothing, and would drop the length the browser shows progress by.
  // Fonts aren't, and halve.
  if (!/\.(ttf|otf)$/.test(key)) {
    const cache = headers.get('cache-control');
    headers.set(
      'cache-control',
      cache ? `${cache}, no-transform` : 'no-transform',
    );
  }
  headers.set('x-content-type-options', 'nosniff');
  return new Response(upstream.body, { headers });
}

/**
 * Never kept by a cache (Cloudflare caches /media): a file that is private to someone, or
 * not made yet, must not stay "not found" for the person allowed to see it.
 */
const notFound = () =>
  new Response('Not found', {
    status: 404,
    headers: { 'cache-control': 'no-store' },
  });
