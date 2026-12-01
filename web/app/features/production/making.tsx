import { type MakingView, PART_STATUS_LABELS } from '@forgea/types';
import { type ReactNode, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { Button } from '~/components/ui/button';
import { CheckboxField, Field } from '~/components/ui/field';
import type { SaveResult } from '~/features/admin/staff.server';
import { ModelThumbnail } from '~/features/model-viewer/model-thumbnail';
import { formatHours } from '~/lib/duration';
import { studioToday } from '~/lib/studio-time';
import { PrintsProgress } from './progress';

/** Where a part's buttons post to. */
const LINE = '/admin/production/line';

type Part = MakingView['parts'][number];

const COLUMNS = ['TODO', 'PRINTING', 'DONE'] as const;
/** A failed run waits to be printed again. */
const columnOf = (p: Part) => (p.status === 'FAILED' ? 'TODO' : p.status);

/**
 * A piece being made, whole: its assembled model, what is done and left, and each of its parts
 * from To print to Done.
 */
export function MakingLine({
  line: m,
  mayMove,
}: {
  line: MakingView;
  mayMove: boolean;
}) {
  return (
    <article
      aria-label={m.name}
      className="grid grid-cols-1 gap-4 rounded-lg border border-border bg-surface p-4 lg:grid-cols-[16rem_minmax(0,1fr)]"
    >
      <div className="grid content-start gap-2 text-sm">
        {m.modelKey && (
          <span className="block aspect-[4/3] w-full overflow-hidden rounded-md">
            <ModelThumbnail
              modelKey={m.modelKey}
              color="#9a9ea3"
              turning={false}
              fallback={null}
            />
          </span>
        )}
        <Link
          to={m.href}
          className="font-semibold underline-offset-4 hover:underline"
        >
          {m.quantity > 1 && `${m.quantity} × `}
          {m.name}
        </Link>
        <p className="text-text-muted">
          {m.orderNumber ? (
            <>
              <span className="font-mono">{m.orderNumber}</span> {m.customer}
            </>
          ) : (
            'For the studio'
          )}
        </p>
        <PrintsProgress
          done={m.done}
          total={m.parts.length}
          hoursLeft={Number(m.hoursLeft) > 0 ? formatHours(m.hoursLeft) : null}
        />
      </div>
      <PartColumns parts={m.parts} pieceId={m.pieceId} mayMove={mayMove} />
    </article>
  );
}

/** A piece's parts on their line. */
export function PartColumns({
  parts,
  pieceId,
  mayMove,
}: {
  parts: readonly Part[];
  /** The studio's piece (an order's parts are its print runs, with their own pages). */
  pieceId: string | null;
  mayMove: boolean;
}) {
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[repeat(3,minmax(0,1fr))]">
      {COLUMNS.map((c) => {
        const here = parts.filter((p) => columnOf(p) === c);
        return (
          <section
            key={c}
            aria-label={PART_STATUS_LABELS[c]}
            className="grid content-start gap-2 rounded-md bg-background p-2"
          >
            <h3 className="flex justify-between text-sm font-semibold">
              {PART_STATUS_LABELS[c]}
              <span className="font-normal text-text-muted">{here.length}</span>
            </h3>
            {here.map((p, i) => (
              <PartCard
                key={p.href ?? p.index ?? i}
                part={p}
                pieceId={mayMove ? pieceId : null}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function PartCard({
  part: p,
  pieceId,
}: {
  part: Part;
  pieceId: string | null;
}) {
  const [asking, setAsking] = useState<'DONE' | 'FAILED' | null>(null);
  return (
    <div className="grid gap-2 rounded-md border border-border bg-surface p-2 text-sm">
      <div>
        {p.href ? (
          <Link to={p.href} className="underline-offset-4 hover:underline">
            {p.name}
          </Link>
        ) : (
          p.name
        )}
        <p className="text-xs text-text-muted">
          {Number(p.grams).toFixed(1)} g · {formatHours(p.hours)}
          {p.status === 'FAILED' && (
            <span className="text-danger"> · failed, print it again</span>
          )}
        </p>
      </div>
      {pieceId !== null && p.index !== null && !asking && (
        <div className="flex flex-wrap gap-2">
          {p.status === 'TODO' && (
            <Step pieceId={pieceId} part={p} status="PRINTING">
              Start
            </Step>
          )}
          {p.status !== 'DONE' ? (
            <Small onClick={() => setAsking('DONE')}>Done</Small>
          ) : (
            <Step pieceId={pieceId} part={p} status="TODO">
              Not done
            </Step>
          )}
          {p.status === 'PRINTING' && (
            <Small onClick={() => setAsking('FAILED')}>Failed</Small>
          )}
        </div>
      )}
      {pieceId !== null && asking && (
        <AskForm
          pieceId={pieceId}
          part={p}
          status={asking}
          cancel={() => setAsking(null)}
        />
      )}
    </div>
  );
}

const SMALL =
  'rounded-md border border-border px-2 py-1 text-xs hover:border-accent disabled:opacity-50';

const Small = ({
  onClick,
  children,
}: {
  onClick: () => void;
  children: ReactNode;
}) => (
  <button type="button" className={SMALL} onClick={onClick}>
    {children}
  </button>
);

const Hidden = ({
  pieceId,
  part,
  status,
}: {
  pieceId: string;
  part: Part;
  status: string;
}) => (
  <>
    <input type="hidden" name="intent" value="part" />
    <input type="hidden" name="pieceId" value={pieceId} />
    <input type="hidden" name="part" value={part.index ?? ''} />
    <input type="hidden" name="status" value={status} />
  </>
);

function Step({
  pieceId,
  part,
  status,
  children,
}: {
  pieceId: string;
  part: Part;
  status: string;
  children: ReactNode;
}) {
  const fetcher = useFetcher<SaveResult>();
  return (
    <fetcher.Form method="post" action={LINE}>
      <Hidden pieceId={pieceId} part={part} status={status} />
      <button
        type="submit"
        disabled={fetcher.state !== 'idle'}
        className={SMALL}
      >
        {children}
      </button>
      {fetcher.data?.error && (
        <p role="alert" className="text-xs text-danger">
          {fetcher.data.error}
        </p>
      )}
    </fetcher.Form>
  );
}

/** Done: when, and whether its filament is recorded already. Failed: how far it got. */
function AskForm({
  pieceId,
  part,
  status,
  cancel,
}: {
  pieceId: string;
  part: Part;
  status: 'DONE' | 'FAILED';
  cancel: () => void;
}) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  return (
    <fetcher.Form
      method="post"
      action={LINE}
      className="grid grid-cols-1 gap-2 border-t border-border pt-2"
    >
      <Hidden pieceId={pieceId} part={part} status={status} />
      {status === 'DONE' ? (
        <>
          <Field
            label="Done on"
            name="doneOn"
            type="date"
            required
            max={studioToday()}
            defaultValue={studioToday()}
            error={errors['doneOn']}
          />
          <CheckboxField
            label="Its filament is recorded already"
            name="recorded"
            hint="Nothing comes off the shelf"
          />
        </>
      ) : (
        <Field
          label="How far it got (%)"
          name="progressPercent"
          type="number"
          min={1}
          max={100}
          required
          defaultValue={50}
          error={errors['progressPercent']}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={fetcher.state !== 'idle'}>
          {status === 'DONE' ? 'It is done' : 'It failed'}
        </Button>
        <Small onClick={cancel}>Cancel</Small>
      </div>
      {fetcher.data?.error && (
        <p role="alert" className="text-xs text-danger">
          {fetcher.data.error}
        </p>
      )}
    </fetcher.Form>
  );
}
