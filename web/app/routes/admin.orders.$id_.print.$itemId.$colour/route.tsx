import { relayDownload } from '~/lib/download.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** One colour of a personalised piece as an STL. */
export function loader({ params, context }: Route.LoaderArgs) {
  const path = [params.id, 'items', params.itemId, 'print', params.colour]
    .map(encodeURIComponent)
    .join('/');
  return relayDownload(
    context.get(apiContext),
    `/orders/${path}`,
    'No such print file',
  );
}
