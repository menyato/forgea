import type { ProductPart } from '@forgea/types';
import { useEffect, useRef } from 'react';
import { useFetcher } from 'react-router';
import { Button } from '~/components/ui/button';
import { Field } from '~/components/ui/field';
import { formatHours } from '~/lib/duration';
import type { PrintFileRef } from './print-files-field';
import type { PartsResult } from './route';

/** The parts as they are saved: complete ones only. */
export const partValues = (parts: readonly ProductPart[]) =>
  parts.filter((p) => p.name.trim() && p.grams && p.printHours);

/**
 * The prints one piece is made in (its base, its shade): read from its files (each file, each
 * plate) or typed. Orders get a run for each, and the production line follows each one.
 */
export function PartsEditor({
  value,
  onChange,
  files,
  modelKey,
  materialId,
  onUseTotals,
  error,
}: {
  value: readonly ProductPart[];
  onChange: (next: ProductPart[]) => void;
  files: readonly PrintFileRef[];
  modelKey: string | null;
  materialId: string;
  onUseTotals: (grams: string, hours: string) => void;
  error: string | undefined;
}) {
  const reader = useFetcher<PartsResult>();
  const read = reader.data?.parts;
  const used = useRef<unknown>(null);
  useEffect(() => {
    if (!read || used.current === read) return;
    used.current = read;
    if (read.length > 0) onChange(read);
  }, [read, onChange]);
  const set = (i: number, next: Partial<ProductPart>) =>
    onChange(value.map((p, j) => (j === i ? { ...p, ...next } : p)));
  const sum = (pick: (p: ProductPart) => string) =>
    value.reduce((n, p) => n + (Number(pick(p)) || 0), 0);
  return (
    <div className="grid grid-cols-1 gap-3 text-sm">
      <p className="text-text-muted">
        The prints one piece is made in. An order gets a run for each, and the
        production line shows what is done and what is left.
      </p>
      {value.map((p, i) => (
        <div
          key={i}
          className="grid grid-cols-[minmax(0,1fr)_5.5rem_5.5rem_auto] items-end gap-2"
        >
          <Field
            label={`Print ${i + 1}`}
            name={`print-part-${i}`}
            autoComplete="off"
            value={p.name}
            onChange={(e) => set(i, { name: e.currentTarget.value })}
          />
          <Field
            label="Grams"
            name={`print-part-grams-${i}`}
            inputMode="decimal"
            autoComplete="off"
            value={p.grams}
            onChange={(e) =>
              // Typed: no longer the file's own share of each colour.
              set(i, { grams: e.currentTarget.value.trim(), colours: [] })
            }
          />
          <Field
            label="Hours"
            name={`print-part-hours-${i}`}
            inputMode="decimal"
            autoComplete="off"
            value={p.printHours}
            onChange={(e) =>
              set(i, { printHours: e.currentTarget.value.trim() })
            }
          />
          <button
            type="button"
            className="mb-2 text-text-muted hover:text-danger"
            aria-label={`Remove print ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="secondary"
          onClick={() =>
            onChange([
              ...value,
              { name: '', grams: '', printHours: '', colours: [] },
            ])
          }
        >
          Add a print
        </Button>
        <Button
          variant="secondary"
          disabled={!materialId || reader.state !== 'idle'}
          onClick={() =>
            void reader.submit(
              {
                intent: 'parts',
                materialId,
                files: JSON.stringify(files),
                ...(modelKey ? { modelFileKey: modelKey } : {}),
              },
              { method: 'post' },
            )
          }
        >
          {reader.state === 'idle' ? 'Read them from the files' : 'Reading…'}
        </Button>
        {value.length > 1 && (
          <Button
            variant="secondary"
            onClick={() =>
              onUseTotals(
                sum((p) => p.grams).toFixed(1),
                sum((p) => p.printHours).toFixed(2),
              )
            }
          >
            Use their total: {sum((p) => p.grams).toFixed(1)} g,{' '}
            {formatHours(sum((p) => p.printHours).toFixed(2))}
          </Button>
        )}
      </div>
      <p aria-live="polite" className="text-text-muted">
        {reader.data?.error ??
          (read && read.length === 0 ? 'Its files hold one print.' : null)}
      </p>
      {error && <p className="text-danger">{error}</p>}
    </div>
  );
}
