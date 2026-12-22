import type { OrderFilaments } from '@forgea/types';
import { useState } from 'react';
import { useFetcher } from 'react-router';
import { Button } from '~/components/ui/button';
import { SelectField } from '~/components/ui/field';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';
import type { Choice } from '~/features/production/choices.server';

type Line = OrderFilaments['lines'][number];

/**
 * The order's lines made from a 3MF: each colour of the file and the reel from the shelf it
 * prints from. Every colour needs one before the order can go into production; the reel's
 * filament must be the one the file was sliced for (PLA, PETG…). Changed after production
 * started, what the line took moves to the new reels. A colour the client sends themselves
 * (ticked here, on the quotation line or on the request's price) has none: it prints from
 * theirs, costs nothing, and stock gives none of it. A line with its own light panel lists the
 * colours its customer chose: the reel nearest each is offered first.
 */
export function FilamentsPanel({
  filaments,
  reels,
}: {
  filaments: OrderFilaments;
  reels: readonly Choice[];
}) {
  const fetcher = useFetcher<SaveResult>();
  return (
    <Panel title="Filaments">
      <p className="text-sm text-text-muted">
        {filaments.complete
          ? 'Each colour has its reel, or the client sends it: stock is taken from these reels only.'
          : 'Pick the reel each colour prints from, or tick that the client sends it. The order goes into production only once every colour has one or the other.'}
      </p>
      <fetcher.Form method="post" className="grid gap-4">
        <input type="hidden" name="intent" value="filaments" />
        {filaments.lines.map((line, i) => (
          <fieldset key={line.orderItemId} className="grid min-w-0 gap-3">
            <legend className="mb-1 text-sm font-medium">
              {line.quantity} × {line.name}
              {line.panel && ': the colours chosen for its light panel'}
            </legend>
            {filaments.editable && (
              <input type="hidden" name="line" value={line.orderItemId} />
            )}
            {line.colours.map((c, j) => (
              <ColourRow
                key={c.colour}
                id={`filament-${i}-${j}`}
                line={line}
                colour={c}
                reels={reels}
                editable={filaments.editable}
              />
            ))}
          </fieldset>
        ))}
        {filaments.editable && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="submit"
              variant={filaments.complete ? 'secondary' : 'primary'}
              disabled={fetcher.state !== 'idle'}
            >
              Save the reels
            </Button>
            <SaveStatus state={fetcher.state} result={fetcher.data} />
          </div>
        )}
      </fetcher.Form>
    </Panel>
  );
}

/** One colour of the file: the reel it prints from, or the client's own filament. */
function ColourRow({
  id,
  line,
  colour: c,
  reels,
  editable,
}: {
  id: string;
  line: Line;
  colour: Line['colours'][number];
  reels: readonly Choice[];
  editable: boolean;
}) {
  const [theirs, setTheirs] = useState(c.client === true);
  const label = `${c.colour} · ${c.grams} g${c.type ? ` · ${line.panel ? 'in' : 'sliced for'} ${c.type}` : ''}`;
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3">
      <span
        aria-hidden
        className="mt-7 size-5 rounded-full border border-border"
        style={{ background: c.hex }}
      />
      <div className="grid min-w-0 gap-1.5">
        {theirs ? (
          <p className="grid gap-0.5 text-sm">
            <span className="font-medium">{label}</span>
            <span className="text-text-muted">
              The client sends this filament: it costs us nothing, and nothing
              comes off our shelf.
            </span>
          </p>
        ) : (
          <SelectField
            label={label}
            name={`reel:${line.orderItemId}:${c.colour}`}
            defaultValue={c.stockItemId ?? c.suggestedId ?? ''}
            disabled={!editable}
          >
            <option value="">Choose the reel…</option>
            {reels.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </SelectField>
        )}
        {editable && !line.panel && (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              id={id}
              name={`client:${line.orderItemId}:${c.colour}`}
              autoComplete="off"
              checked={theirs}
              onChange={(e) => setTheirs(e.currentTarget.checked)}
            />
            The client sends this filament
          </label>
        )}
      </div>
    </div>
  );
}
