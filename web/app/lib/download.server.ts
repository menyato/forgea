import type { ApiClient } from '~/lib/api-client.server';

/**
 * A file the API hands out, relayed to the browser as it comes (an order's print files, a
 * backup): the API checks who may have it. Never kept by any cache, never re-compressed (print
 * files are made fresh for whoever may have them; a backup is encrypted, it wouldn't shrink).
 * `missing` is what a refusal or an unknown file says.
 */
export async function relayDownload(
  api: ApiClient,
  path: string,
  missing: string,
): Promise<Response> {
  const upstream = await api.file(path);
  if (!upstream.ok || !upstream.body)
    throw new Response(missing, {
      status: upstream.status === 403 ? 403 : 404,
      headers: { 'cache-control': 'no-store' },
    });
  const headers = new Headers({ 'x-content-type-options': 'nosniff' });
  for (const name of [
    'content-type',
    'content-length',
    'content-disposition',
  ]) {
    const value = upstream.headers.get(name);
    if (value) headers.set(name, value);
  }
  headers.set('cache-control', 'private, no-store, no-transform');
  return new Response(upstream.body, { headers });
}
