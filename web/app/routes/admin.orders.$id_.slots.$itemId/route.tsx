import { relayDownload } from '~/lib/download.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** An order line ready to print: its print project with the text and logos as ordered (one 3MF). */
export function loader({ params, context }: Route.LoaderArgs) {
  const path = [params.id, 'items', params.itemId, 'slots-project']
    .map(encodeURIComponent)
    .join('/');
  return relayDownload(
    context.get(apiContext),
    `/orders/${path}`,
    'No such print file',
  );
}
