import type { PrintLine } from '@forgea/types';
import { usd } from './sheet-parts';

/** The items, one row each: a heading row that repeats on every page. */
export function LinesTable({
  lines,
  words,
  details,
  includes = null,
  extras = [],
  unitPrice,
  amount,
  tick,
}: {
  lines: readonly PrintLine[];
  words: {
    item: string;
    quantity: string;
    unitPrice?: string;
    amount?: string;
    tick?: string;
  };
  details: boolean;
  /** The word before what a line includes; null: not shown. */
  includes?: string | null;
  /** What the whole order took besides, under the items. */
  extras?: readonly string[];
  unitPrice: boolean;
  amount: boolean;
  tick: boolean;
}) {
  return (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-b-[0.12em] border-[var(--forgea-color-text)] text-[0.8em] tracking-wider text-[var(--forgea-color-text-muted)] uppercase">
          <th className="py-[0.5em] text-left font-bold">{words.item}</th>
          <th className="w-[4em] py-[0.5em] text-right font-bold">
            {words.quantity}
          </th>
          {unitPrice && (
            <th className="w-[8em] py-[0.5em] text-right font-bold">
              {words.unitPrice}
            </th>
          )}
          {amount && (
            <th className="w-[8em] py-[0.5em] text-right font-bold">
              {words.amount}
            </th>
          )}
          {tick && (
            <th className="w-[5.5em] py-[0.5em] text-right font-bold">
              {words.tick}
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {lines.map((l, i) => (
          <tr
            key={i}
            className="break-inside-avoid border-b border-[var(--forgea-color-border)] align-top"
          >
            <td className="py-[0.7em] pr-[1em] break-words">
              <p dir="auto" className="font-semibold">
                {l.name}
              </p>
              {includes !== null && l.includes.length > 0 && (
                <p className="text-[0.85em] text-[var(--forgea-color-text-muted)]">
                  {includes}: {l.includes.join(', ')}
                </p>
              )}
              {details &&
                l.details.map((d, n) => (
                  <p
                    key={n}
                    dir="auto"
                    className="text-[0.88em] text-[var(--forgea-color-text-muted)]"
                  >
                    {d}
                  </p>
                ))}
            </td>
            <td className="py-[0.7em] text-right tabular-nums">{l.quantity}</td>
            {unitPrice && (
              <td className="py-[0.7em] text-right tabular-nums">
                {usd(l.unitPrice)}
              </td>
            )}
            {amount && (
              <td className="py-[0.7em] text-right font-semibold tabular-nums">
                {usd(l.total)}
              </td>
            )}
            {tick && (
              <td className="py-[0.7em]">
                <span className="ml-auto block size-[1.3em] rounded-[0.2em] border-[0.12em] border-[var(--forgea-color-text)]" />
              </td>
            )}
          </tr>
        ))}
        {includes !== null && extras.length > 0 && (
          <tr className="break-inside-avoid border-b border-[var(--forgea-color-border)]">
            <td
              colSpan={2 + Number(unitPrice) + Number(amount) + Number(tick)}
              className="py-[0.7em] text-[0.85em] text-[var(--forgea-color-text-muted)]"
            >
              {includes}: {extras.join(', ')}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Amounts under the items: the last one in the accent's box. */
export function Totals({
  rows,
  strong,
  after = [],
}: {
  rows: readonly { label: string; amount: string; muted?: boolean }[];
  strong: { label: string; amount: string; note?: string | null };
  /** How the strong amount is shared, below it. */
  after?: readonly { label: string; amount: string }[];
}) {
  return (
    <div className="ml-auto w-full max-w-[24em] break-inside-avoid">
      <dl>
        {rows.map((r, i) => (
          <div
            key={i}
            className={`flex justify-between gap-[1em] py-[0.25em] ${r.muted ? 'text-[var(--forgea-color-text-muted)]' : ''}`}
          >
            <dt>{r.label}</dt>
            <dd className="tabular-nums">{r.amount}</dd>
          </div>
        ))}
        <div className="mt-[0.5em] flex items-baseline justify-between gap-[1em] rounded-[0.4em] border-l-[0.4em] border-[var(--sheet-accent)] bg-[var(--forgea-color-surface)] px-[0.9em] py-[0.6em]">
          <dt className="font-bold">{strong.label}</dt>
          <dd className="font-display text-[1.6em] leading-none font-extrabold tabular-nums">
            {strong.amount}
          </dd>
        </div>
        {strong.note && (
          <p className="pt-[0.3em] text-right text-[0.9em] text-[var(--forgea-color-text-muted)] tabular-nums">
            {strong.note}
          </p>
        )}
        {after.map((r) => (
          <div
            key={r.label}
            className="flex justify-between gap-[1em] px-[0.9em] pt-[0.4em]"
          >
            <dt>{r.label}</dt>
            <dd className="font-semibold tabular-nums">{r.amount}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
