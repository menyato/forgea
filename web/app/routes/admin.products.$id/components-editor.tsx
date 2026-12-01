import type { ComponentChoices } from '@forgea/types';
import { Link } from 'react-router';
import { Button } from '~/components/ui/button';
import { Field, SelectField } from '~/components/ui/field';

/** A line of "What it is made of": `part:<id>` or `product:<id>` ('' = not chosen yet). */
export interface ComponentRow {
  key: string;
  quantity: string;
}

/** The rows as they are saved: complete ones only. */
export const componentValues = (rows: readonly ComponentRow[]) =>
  rows.flatMap((r) => {
    const [kind, id] = r.key.split(':');
    if (!id || !r.quantity) return [];
    return [
      {
        ...(kind === 'part' ? { partId: id } : { componentId: id }),
        quantity: r.quantity,
      },
    ];
  });

/** What one piece takes besides its print: parts you buy, and other products. */
export function ComponentsEditor({
  value,
  onChange,
  choices,
  mayPrice,
  error,
}: {
  value: readonly ComponentRow[];
  onChange: (next: ComponentRow[]) => void;
  choices: ComponentChoices;
  mayPrice: boolean;
  error: string | undefined;
}) {
  const all = [
    ...choices.parts.map((p) => ({
      key: `part:${p.id}`,
      name: p.name,
      unit: p.unit,
      cost: Number(p.unitCost),
    })),
    ...choices.products.map((p) => ({
      key: `product:${p.id}`,
      name: p.name,
      unit: 'piece',
      cost: Number(p.unitCost),
    })),
  ];
  const of = (key: string) => all.find((c) => c.key === key);
  const set = (i: number, next: Partial<ComponentRow>) =>
    onChange(value.map((r, j) => (j === i ? { ...r, ...next } : r)));
  const total = value.reduce(
    (n, r) => n + (of(r.key)?.cost ?? 0) * (Number(r.quantity) || 0),
    0,
  );
  return (
    <div className="grid grid-cols-1 gap-3">
      {value.map((r, i) => (
        <div
          key={i}
          className="grid grid-cols-[minmax(0,1fr)_6rem_auto] items-end gap-2"
        >
          <SelectField
            label={`Part ${i + 1}`}
            name={`component-${i}`}
            value={r.key}
            onChange={(e) => set(i, { key: e.currentTarget.value })}
          >
            <option value="">Choose…</option>
            <optgroup label="Parts you buy">
              {choices.parts.map((p) => (
                <option key={p.id} value={`part:${p.id}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
            <optgroup label="Your products">
              {choices.products.map((p) => (
                <option key={p.id} value={`product:${p.id}`}>
                  {p.name}
                </option>
              ))}
            </optgroup>
          </SelectField>
          <Field
            label={
              of(r.key)?.unit === 'piece'
                ? 'How many'
                : (of(r.key)?.unit ?? 'How many')
            }
            name={`component-quantity-${i}`}
            inputMode="decimal"
            autoComplete="off"
            value={r.quantity}
            onChange={(e) => set(i, { quantity: e.currentTarget.value.trim() })}
          />
          <button
            type="button"
            className="mb-2 text-sm text-text-muted hover:text-danger"
            aria-label={`Remove part ${i + 1}`}
            onClick={() => onChange(value.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <Button
          variant="secondary"
          onClick={() => onChange([...value, { key: '', quantity: '1' }])}
        >
          Add a part
        </Button>
        <Link
          to="/admin/parts/new"
          target="_blank"
          className="text-sm underline underline-offset-4"
        >
          A part that isn&apos;t listed…
        </Link>
      </div>
      {mayPrice && total > 0 && (
        <p className="text-sm text-text-muted">
          Adds ${total.toFixed(2)} to what one piece costs.
        </p>
      )}
      {error && <p className="text-sm text-danger">{error}</p>}
    </div>
  );
}
