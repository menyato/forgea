import {
  type KeptRequestPrice,
  PRICE_LINES,
  type RequestPrice,
  type StaffCustomRequest,
} from '@forgea/types';
import { useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  FormAlert,
  SelectField,
} from '~/components/ui/field';
import { Panel } from '~/features/admin/admin-ui';
import { studioDateTime } from '~/lib/studio-time';

export type PriceResult =
  | {
      price: RequestPrice;
      kept?: undefined;
      error?: undefined;
      errors?: undefined;
    }
  | { kept: true; price?: undefined; error?: undefined; errors?: undefined }
  | {
      price?: undefined;
      kept?: undefined;
      error: string;
      errors?: Partial<Record<string, string>> | undefined;
    };

type Figures = NonNullable<StaffCustomRequest['printFigures']>;

/** What one piece takes, from the file that prices the request and that its order prints. */
export function PrintFigures({ figures }: { figures: Figures }) {
  return (
    <div className="grid gap-1 text-sm">
      <p className="font-medium">
        Priced and printed from{' '}
        {figures.source === 'design' ? 'our design' : "the customer's file"}
        {figures.sliced ? ' (sliced)' : ' (estimated from the model)'}
      </p>
      <p className="text-text-muted">
        One piece: {figures.grams} g · {Number(figures.printHours).toFixed(2)} h
        {figures.colours.length > 0 &&
          ` · ${figures.colours.map((c) => `${c.colour} ${c.grams} g`).join(', ')}`}
      </p>
    </div>
  );
}

const ruleText = (rule: RequestPrice['profitRule']) =>
  rule.kind === 'PERCENT'
    ? `${rule.value} % of the cost`
    : `$${rule.value} a piece`;

/**
 * The request priced by the shop's rules (the same as a product), line by line: untick a line
 * to leave it out, add the studio's own costs, give this quote its own profit, then keep it:
 * the quotation written for the request starts at that price, and shows its cost and profit.
 */
export function PricePanel({
  kept,
  editable,
}: {
  /** The price kept for the quotation, if any: the panel starts from how it was worked out. */
  kept: KeptRequestPrice | null;
  editable: boolean;
}) {
  const fetcher = useFetcher<PriceResult>();
  const form = useRef<HTMLFormElement>(null);
  const start = kept?.adjustments;
  const [rows, setRows] = useState(start?.added.length ?? 0);
  const [profitKind, setProfitKind] = useState(start?.profit?.kind ?? '');
  const result = fetcher.data;
  // The last price worked out, else the one kept.
  const price = result?.price ?? kept;
  // Worked out once when the panel opens, as it stands (the shop's price, or as it was kept).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || !form.current) return;
    started.current = true;
    const values = new FormData(form.current);
    values.set('intent', 'preview');
    void fetcher.submit(values, { method: 'post' });
  }, [fetcher]);
  const amount = (key: string) =>
    price?.lines.find((l) => l.key === key)?.amount;
  const busy = fetcher.state !== 'idle';

  return (
    <Panel title="Price by the shop's rules">
      {kept && <KeptSummary kept={kept} />}
      {editable && (
        <fetcher.Form ref={form} method="post" className="grid gap-3">
          <div className="grid gap-2">
            {PRICE_LINES.map((l) => (
              <div
                key={l.key}
                className="flex items-start justify-between gap-3"
              >
                <CheckboxField
                  label={l.label}
                  name="on"
                  value={l.key}
                  defaultChecked={!start?.off.includes(l.key)}
                  hint={
                    l.key === 'profit' && price
                      ? ruleText(price.profitRule)
                      : undefined
                  }
                />
                <span className="text-sm tabular-nums">
                  {amount(l.key) ? <Money amount={amount(l.key)!} /> : '…'}
                </span>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-2">
            <SelectField
              label="Profit for this quote"
              name="profitKind"
              value={profitKind}
              onChange={(e) => setProfitKind(e.currentTarget.value)}
            >
              <option value="">The shop's rule</option>
              <option value="PERCENT">% of the cost</option>
              <option value="FIXED">USD a piece</option>
            </SelectField>
            {profitKind && (
              <Field
                label={profitKind === 'PERCENT' ? '%' : 'USD a piece'}
                name="profitValue"
                inputMode="decimal"
                required
                defaultValue={start?.profit?.value}
                error={result?.errors?.['profitValue']}
              />
            )}
          </div>
          {rows > 0 && (
            <div className="grid gap-2">
              <p className="text-sm font-medium">
                Our own costs (for the whole request)
              </p>
              {Array.from({ length: rows }, (_, i) => (
                <div
                  key={i}
                  className="grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2"
                >
                  <Field
                    label={`Cost ${i + 1}`}
                    name="costLabel"
                    placeholder="Key ring, paint, delivery…"
                    defaultValue={start?.added[i]?.label}
                    error={result?.errors?.[`added.${i}.label`]}
                  />
                  <Field
                    label="USD"
                    name="costAmount"
                    inputMode="decimal"
                    defaultValue={start?.added[i]?.amount}
                    error={result?.errors?.[`added.${i}.amount`]}
                  />
                </div>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRows((n) => Math.min(n + 1, 20))}
            >
              Add a cost
            </Button>
            <Button
              type="submit"
              name="intent"
              value="preview"
              variant="secondary"
              disabled={busy}
            >
              Work out the price
            </Button>
          </div>
          <FormAlert message={result?.error} />
          {price && (
            <div className="grid gap-1 border-t border-border pt-3 text-sm">
              <p className="flex justify-between gap-3">
                <span>Cost</span>
                <Money amount={price.subtotal} />
              </p>
              <p className="flex justify-between gap-3">
                <span>Profit ({ruleText(price.profitRule)})</span>
                <Money amount={price.profit} />
              </p>
              <p className="flex justify-between gap-3 text-lg font-bold">
                <span>
                  Price ({price.pieces} piece{price.pieces === 1 ? '' : 's'})
                </span>
                <Money amount={price.price} />
              </p>
              {/* Kept as the form now stands: worked out again by the API, never taken from here. */}
              <Button type="submit" name="intent" value="keep" disabled={busy}>
                Keep this price for the quotation
              </Button>
              <p className="text-text-muted">
                Then press Write a quotation: its line starts at{' '}
                <Money amount={price.unitPrice} /> a piece.
              </p>
            </div>
          )}
        </fetcher.Form>
      )}
    </Panel>
  );
}

/** The price kept for the quotation: what it costs us, what it earns, and who decided it. */
function KeptSummary({ kept }: { kept: KeptRequestPrice }) {
  return (
    <div className="grid gap-1 rounded-md border border-border p-3 text-sm">
      <p className="font-medium">
        Kept for the quotation: <Money amount={kept.unitPrice} /> a piece (
        <Money amount={kept.price} /> for {kept.pieces})
      </p>
      <p>
        Cost <Money amount={kept.subtotal} /> · profit{' '}
        <Money amount={kept.profit} /> ({ruleText(kept.profitRule)}
        {kept.adjustments.profit ? ', this quote’s own' : ''})
      </p>
      {kept.added.length > 0 && (
        <p>
          Costs added:{' '}
          {kept.added.map((a, i) => (
            <span key={i}>
              {i > 0 && ', '}
              {a.label} <Money amount={a.amount} />
            </span>
          ))}
        </p>
      )}
      {kept.adjustments.off.length > 0 && (
        <p>
          Left out:{' '}
          {PRICE_LINES.filter((l) => kept.adjustments.off.includes(l.key))
            .map((l) => l.label)
            .join(', ')}
        </p>
      )}
      <p className="text-text-muted">
        By {kept.keptBy}, {studioDateTime(kept.keptAt)}
      </p>
    </div>
  );
}
