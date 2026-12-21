import { relayDownload } from '~/lib/download.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/**
 * An order line's own light panel, ready to print: one 3MF, a body per filament, face down,
 * with the panel's slicer settings.
 */
export function loader({ params, context }: Route.LoaderArgs) {
  const path = [params.id, 'items', params.itemId, 'light-panel']
    .map(encodeURIComponent)
    .join('/');
  return relayDownload(
    context.get(apiContext),
    `/orders/${path}`,
    'No such light panel',
  );
}
