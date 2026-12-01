import type { ShowcaseOfOrder } from '@forgea/types';
import { Link, useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button, buttonClass } from '~/components/ui/button';
import { Panel } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';

/**
 * Shows this order's work to visitors: starts a page with what the customer sent, our model and
 * the client's name hidden (nothing is public until it is published), or opens the one it has.
 */
export function ShowcasePanel({ item }: { item: ShowcaseOfOrder['item'] }) {
  const start = useFetcher<SaveResult>();
  return (
    <Panel title="Custom work page">
      {item ? (
        <>
          <p className="text-sm text-text-muted">
            {item.published
              ? 'Visitors see this work.'
              : 'Its page is not published yet.'}
          </p>
          <Link
            to={`/admin/showcase/${item.id}`}
            className={buttonClass('secondary', 'justify-self-start')}
          >
            Open its showcase page
          </Link>
        </>
      ) : (
        <start.Form method="post" className="grid justify-items-start gap-3">
          <input type="hidden" name="intent" value="showcase" />
          <p className="text-sm text-text-muted">
            Show what they sent, our 3D model and a photo of the print. Nothing
            is public until you publish it, and their name stays hidden.
          </p>
          <Button
            type="submit"
            variant="secondary"
            disabled={start.state !== 'idle'}
          >
            {start.state !== 'idle' ? (
              <Busy label="Preparing…" />
            ) : (
              'Show this work'
            )}
          </Button>
          {start.data?.error && (
            <p role="alert" className="text-sm text-danger">
              {start.data.error}
            </p>
          )}
        </start.Form>
      )}
    </Panel>
  );
}
