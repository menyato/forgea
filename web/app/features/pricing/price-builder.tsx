import {
  PRICE_LINES,
  type PriceBreakdown,
  type PriceLine,
  type ProfitKind,
} from '@forgea/types';
import { Money } from '~/components/money';
import { CheckboxField, Field } from '~/components/ui/field';
import {
  describeProfit,
  ProfitRuleField,
  type ProfitValue,
} from '~/features/admin/profit-rule-field';

/** What the owner changes in a price: the same four controls everywhere it is shown. */
export interface PriceControls {
  /** The shop's lines left out (each counts 0). */
  off: PriceLine[];
  /** Costs added before profit, so the profit rule applies to them too. */
  added: { label: string; amount: string }[];
  /** Its own profit rule, or the shop's. */
  profit: ProfitValue;
  /** The owner's own price for one piece; '' = the one worked out. */
  ownPrice: string;
}

/** Complete added rows only: a row still being typed prices nothing yet. */
export const completeAdded = (
  added: readonly PriceControls['added'][number][],
) => added.filter((a) => a.label.trim() && a.amount);

/**
 * The fields every price form posts, whatever it prices (a product, a custom request):
 * `priceLinesOff` and `extraCosts` as JSON, `profitKind`/`profitValue` (none: the shop's rule),
 * `priceOverride` (none: the price worked out). The action reads them with `priceFields`.
 */
export function priceAsk(c: PriceControls): Record<string, string> {
  const added = completeAdded(c.added);
  return {
    ...(c.off.length > 0 ? { priceLinesOff: JSON.stringify(c.off) } : {}),
    ...(added.length > 0 ? { extraCosts: JSON.stringify(added) } : {}),
    ...(c.profit.kind !== 'SHOP'
      ? { profitKind: c.profit.kind, profitValue: c.profit.value }
      : {}),
    ...(c.ownPrice ? { priceOverride: c.ownPrice } : {}),
  };
}

/**
 * Anything priced, line by line, and the owner's full control over it: every shop line with
 * its switch and amount (untick to leave it out), costs added before profit, the profit rule,
 * and their own price, with what it costs, earns and sells at. The same on a product, a custom
 * request and anything else priced by `quoteWith`. Without `mayPrice` it shows what was set,
 * read only, and keeps it in the form.
 */
export function PriceBuilder({
  value,
  onChange,
  breakdown,
  busy,
  mayPrice,
  shopProfit,
  addedTitle,
  addedHint,
  ownPriceHint,
  madeOf,
  printerSplit,
  errors = {},
  waiting,
}: {
  value: PriceControls;
  onChange: (next: PriceControls) => void;
  breakdown: PriceBreakdown | null;
  /** A price is on its way. */
  busy: boolean;
  mayPrice: boolean;
  /** The shop's rule, offered as the first profit choice. */
  shopProfit: { kind: ProfitKind; value: string } | null;
  /** "Extra costs for one piece", "Our own costs (for the whole request)". */
  addedTitle: string;
  addedHint: string;
  ownPriceHint: string;
  /** What the piece's own parts cost besides the costs typed here (a product's components). */
  madeOf?: string | null;
  /** The printer line split into wear and electricity, when the printer's details are set. */
  printerSplit?: { wear: string; electricity: string } | null;
  errors?: Partial<Record<string, string>>;
  /** Said while nothing can be priced yet (what to fill in first). */
  waiting: string | null;
}) {
  const set = (next: Partial<PriceControls>) => onChange({ ...value, ...next });
  const amount = (key: PriceLine) =>
    breakdown?.lines.find((l) => l.key === key)?.amount;
  const pieces = breakdown?.pieces ?? 1;
  const each = pieces > 1 ? ` (${pieces} pieces)` : '';
  const toggle = (key: PriceLine, on: boolean) =>
    set({
      off: PRICE_LINES.map((l) => l.key).filter((k) =>
        k === key ? !on : value.off.includes(k),
      ),
    });

  if (!mayPrice)
    return (
      <>
        <SavedFields value={value} profit />
        <ReadOnly value={value} breakdown={breakdown} />
      </>
    );
  return (
    <div className="grid gap-4">
      {/* The profit rule posts its own fields. */}
      <SavedFields value={value} profit={false} />
      <table className="w-full text-sm">
        <caption className="sr-only">What it costs, line by line</caption>
        <tbody>
          {PRICE_LINES.filter((l) => l.key !== 'profit').map((l) => {
            const on = !value.off.includes(l.key);
            return (
              <tr key={l.key} className="border-b border-border">
                <td className="py-1.5">
                  <CheckboxField
                    label={l.label}
                    name={`price-line-${l.key}`}
                    checked={on}
                    onChange={(e) => toggle(l.key, e.currentTarget.checked)}
                    hint={
                      l.key === 'machine' && printerSplit
                        ? `wear $${printerSplit.wear} · electricity $${printerSplit.electricity}`
                        : undefined
                    }
                  />
                </td>
                <td
                  className={`py-1.5 text-right tabular-nums ${on ? '' : 'text-text-muted line-through'}`}
                >
                  <LineAmount amount={amount(l.key)} busy={busy} />
                </td>
              </tr>
            );
          })}
          {madeOf && Number(madeOf) > 0 && (
            <tr className="border-b border-border">
              <td className="py-1.5 text-text-muted">
                What it is made of (parts)
              </td>
              <td className="py-1.5 text-right tabular-nums">
                <Money amount={madeOf} />
              </td>
            </tr>
          )}
        </tbody>
      </table>

      <AddedCosts
        rows={value.added}
        onRows={(added) => set({ added })}
        title={addedTitle}
        hint={addedHint}
        error={
          Object.entries(errors).find(
            ([k]) => k.startsWith('extraCosts') || k.startsWith('added'),
          )?.[1]
        }
      />

      <div className="grid gap-2">
        <CheckboxField
          label="Count a profit"
          name="price-line-profit"
          checked={!value.off.includes('profit')}
          onChange={(e) => toggle('profit', e.currentTarget.checked)}
          hint="Untick to sell at cost"
        />
        {!value.off.includes('profit') && (
          <ProfitRuleField
            value={value.profit}
            onChange={(profit) => set({ profit })}
            shop={shopProfit ?? undefined}
            errors={errors}
          />
        )}
      </div>

      <div className="grid gap-2">
        <CheckboxField
          label="Use my own price"
          name="use-own-price"
          checked={value.ownPrice !== ''}
          onChange={(e) =>
            set({
              ownPrice: e.currentTarget.checked
                ? (breakdown?.calculatedUnitPrice ?? '0.00')
                : '',
            })
          }
          hint={ownPriceHint}
        />
        {value.ownPrice !== '' && (
          <Field
            label="My price for one piece (USD)"
            name="own-price"
            inputMode="decimal"
            autoComplete="off"
            value={value.ownPrice}
            onChange={(e) => set({ ownPrice: e.currentTarget.value.trim() })}
            error={errors['priceOverride'] ?? errors['ownUnitPrice']}
          />
        )}
      </div>

      <Totals breakdown={breakdown} busy={busy} each={each} waiting={waiting} />
    </div>
  );
}

function LineAmount({ amount, busy }: { amount?: string; busy: boolean }) {
  if (amount) return <Money amount={amount} />;
  return <span className="text-text-muted">{busy ? '…' : '—'}</span>;
}

/** What it costs, what it earns (or loses, at the owner's price) and what it sells at. */
function Totals({
  breakdown: b,
  busy,
  each,
  waiting,
}: {
  breakdown: PriceBreakdown | null;
  busy: boolean;
  each: string;
  waiting: string | null;
}) {
  if (!b)
    return (
      <p aria-live="polite" className="text-sm text-text-muted">
        {busy ? 'Working out the price…' : waiting}
      </p>
    );
  const loss = Number(b.profit) < 0;
  return (
    <dl
      aria-live="polite"
      className={`grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 rounded-md bg-background p-3 text-sm ${busy ? 'opacity-60' : ''}`}
    >
      <dt>It costs you{each}</dt>
      <dd className="text-right tabular-nums">
        <Money amount={b.subtotal} />
      </dd>
      <dt className={loss ? 'text-danger' : ''}>
        {loss ? 'You lose' : 'You earn'}
        {b.ownPrice
          ? ' at your price'
          : ` (${describeProfit(b.profitRule.kind, b.profitRule.value)})`}
      </dt>
      <dd className={`text-right tabular-nums ${loss ? 'text-danger' : ''}`}>
        <Money amount={loss ? String(-Number(b.profit)) : b.profit} />
      </dd>
      <dt className="border-t border-border pt-1 text-base font-semibold">
        Sells at
      </dt>
      <dd className="border-t border-border pt-1 text-right text-base font-semibold tabular-nums">
        <Money amount={b.unitPrice} />
        {b.pieces > 1 && (
          <span className="block text-xs font-normal text-text-muted">
            a piece · <Money amount={b.price} /> for {b.pieces}
          </span>
        )}
      </dd>
      {b.ownPrice && (
        <dd className="col-span-2 text-xs text-text-muted">
          Your price; the shop&apos;s rules work out{' '}
          <Money amount={b.calculatedUnitPrice} />.
        </dd>
      )}
    </dl>
  );
}

/** Costs added before profit: a key ring, paint, a delivery. */
function AddedCosts({
  rows,
  onRows,
  title,
  hint,
  error,
}: {
  rows: PriceControls['added'];
  onRows: (next: PriceControls['added']) => void;
  title: string;
  hint: string;
  error: string | undefined;
}) {
  const setRow = (i: number, next: PriceControls['added'][number]) =>
    onRows(rows.map((r, j) => (j === i ? next : r)));
  return (
    <fieldset className="grid min-w-0 gap-2">
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      {rows.map((r, i) => (
        <div
          key={i}
          className="grid grid-cols-[minmax(0,1fr)_7rem_auto] items-end gap-2"
        >
          <Field
            label={`Cost ${i + 1}`}
            name={`added-cost-label-${i}`}
            autoComplete="off"
            placeholder="Key ring, paint, delivery…"
            value={r.label}
            onChange={(e) => setRow(i, { ...r, label: e.currentTarget.value })}
          />
          <Field
            label="USD"
            name={`added-cost-amount-${i}`}
            inputMode="decimal"
            autoComplete="off"
            placeholder="0.50"
            value={r.amount}
            onChange={(e) =>
              setRow(i, { ...r, amount: e.currentTarget.value.trim() })
            }
          />
          <button
            type="button"
            className="mb-2 px-1 text-sm text-text-muted hover:text-danger"
            aria-label={`Remove cost ${i + 1}`}
            onClick={() => onRows(rows.filter((_, j) => j !== i))}
          >
            ×
          </button>
        </div>
      ))}
      <button
        type="button"
        className="justify-self-start text-sm underline underline-offset-4"
        onClick={() => onRows([...rows, { label: '', amount: '' }])}
      >
        Add a cost
      </button>
      <p className="text-xs text-text-muted">{hint}</p>
      {error && <p className="text-sm text-danger">{error}</p>}
    </fieldset>
  );
}

/** For whoever may not change pricing: what was set, and the price. */
function ReadOnly({
  value,
  breakdown,
}: {
  value: PriceControls;
  breakdown: PriceBreakdown | null;
}) {
  const added = completeAdded(value.added);
  return (
    <div className="grid gap-1 text-sm text-text-muted">
      {value.off.length > 0 && (
        <p>
          Left out:{' '}
          {PRICE_LINES.filter((l) => value.off.includes(l.key))
            .map((l) => l.label.toLowerCase())
            .join(', ')}
        </p>
      )}
      {added.length > 0 && (
        <p>Costs: {added.map((a) => `${a.label} $${a.amount}`).join(', ')}</p>
      )}
      <p>
        Profit:{' '}
        {value.profit.kind === 'SHOP'
          ? "the shop's rule"
          : describeProfit(value.profit.kind, value.profit.value)}
        {value.ownPrice && (
          <>
            {' '}
            · own price <Money amount={value.ownPrice} />
          </>
        )}{' '}
        (set by whoever manages pricing)
      </p>
      {breakdown && (
        <p className="text-base font-semibold text-text">
          Sells at <Money amount={breakdown.unitPrice} />
        </p>
      )}
    </div>
  );
}

/** What a save posts (`priceAsk`'s names): kept as they are when the editor may not change them. */
function SavedFields({
  value,
  profit,
}: {
  value: PriceControls;
  profit: boolean;
}) {
  return (
    <>
      <input
        type="hidden"
        name="priceLinesOff"
        value={JSON.stringify(value.off)}
      />
      <input
        type="hidden"
        name="extraCosts"
        value={JSON.stringify(completeAdded(value.added))}
      />
      {value.ownPrice && (
        <input type="hidden" name="priceOverride" value={value.ownPrice} />
      )}
      {profit && value.profit.kind !== 'SHOP' && (
        <>
          <input type="hidden" name="profitKind" value={value.profit.kind} />
          <input type="hidden" name="profitValue" value={value.profit.value} />
        </>
      )}
    </>
  );
}
