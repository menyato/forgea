import { relayDownload } from '~/lib/download.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

/** A backup file, relayed from the API (admins only, checked there), to keep on a PC. */
export function loader({ params, context }: Route.LoaderArgs) {
  return relayDownload(
    context.get(apiContext),
    `/backups/${encodeURIComponent(params.file)}/download`,
    'No such backup',
  );
}
