import type { PriceLine, PricePreview, ProfitKind } from '@forgea/types';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';
import { Money } from '~/components/money';
import type { ProfitValue } from '~/features/admin/profit-rule-field';
import {
  completeAdded,
  PriceBuilder,
  priceAsk,
} from '~/features/pricing/price-builder';

/**
 * The product's price as it is being edited, priced by the API as everything is (`quoteWith`):
 * every shop line with its switch, its extra costs, its profit rule and the owner's own price,
 * and what it costs, earns and sells at (at the shop's price step, as the shop charges it).
 * Whoever manages pricing changes them; anyone else sees them, kept as they are.
 */
export function PricePanel({
  materialId,
  grams,
  printHours,
  modelFileKey,
  printFileKeys,
  colours,
  profit,
  onProfit,
  priceOverride,
  onPriceOverride,
  printed,
  components,
  extraCosts,
  onExtraCosts,
  priceLinesOff,
  onPriceLinesOff,
  shopProfit,
  errors,
  onPricing,
}: {
  /** Told while a price is being asked for: the form saves once it has answered. */
  onPricing: (pricing: boolean) => void;
  /** Printed here; false: bought or put together (no grams, no hours). */
  printed: boolean;
  /** What it is made of besides its print. */
  components: readonly object[];
  /** What else one piece costs (a key ring, a lamp's wiring): pricing.manage only. */
  extraCosts: readonly { label: string; amount: string }[];
  onExtraCosts: (next: { label: string; amount: string }[]) => void;
  /** The shop's lines this product leaves out (no packaging…): pricing.manage only. */
  priceLinesOff: readonly PriceLine[];
  onPriceLinesOff: (next: PriceLine[]) => void;
  materialId: string;
  grams: string;
  printHours: string;
  /** A sliced 3MF whose own grams these are: its purge, tower and supports are in them. */
  modelFileKey: string | null;
  /** Its sliced print files: numbers that are their total hold the slicer's waste too. */
  printFileKeys: readonly string[];
  /** Its colours' grams and filaments: each filament's own price counts in the cost. */
  colours: readonly { grams: string; stockItemId: string | null }[];
  profit: ProfitValue;
  onProfit: (next: ProfitValue) => void;
  /** The owner's own price ('' = the calculated one). */
  priceOverride: string;
  onPriceOverride: (next: string) => void;
  /** The shop's rule; null when the editor may not see or change pricing. */
  shopProfit: { kind: ProfitKind; value: string } | null;
  errors: Partial<Record<string, string>>;
}) {
  const preview = useFetcher<{ preview: PricePreview | null }>();
  const { submit } = preview;
  const controls = {
    off: [...priceLinesOff],
    added: [...extraCosts],
    profit,
    ownPrice: priceOverride,
  };
  const ask = JSON.stringify({
    materialId,
    ...(printed ? { grams, printHours } : { printed: 'no' }),
    ...(components.length > 0
      ? { components: JSON.stringify(components) }
      : {}),
    ...(modelFileKey ? { modelFileKey } : {}),
    ...(printFileKeys.length > 0
      ? { printFileKeys: JSON.stringify(printFileKeys) }
      : {}),
    ...(colours.some((c) => c.stockItemId)
      ? {
          colours: JSON.stringify(
            colours.map((c) => ({
              grams: c.grams,
              ...(c.stockItemId ? { stockItemId: c.stockItemId } : {}),
            })),
          ),
        }
      : {}),
    ...priceAsk(controls),
  });
  // What the latest request asked: until it is this form's, a price is on its way.
  const [asked, setAsked] = useState<string | null>(null);
  const missing = !materialId
    ? 'Choose a material to see the price.'
    : printed && !grams && !printHours
      ? 'Upload its model or print files (grams and time fill in by themselves), or type them in.'
      : printed && !grams
        ? 'Type its grams to see the price.'
        : printed && !printHours
          ? 'Type its print time to see the price.'
          : null;
  // Re-priced a moment after the last change.
  useEffect(() => {
    if (missing) return;
    const timer = setTimeout(() => {
      setAsked(ask);
      void submit(
        { intent: 'preview', ...(JSON.parse(ask) as Record<string, string>) },
        { method: 'post' },
      );
    }, 300);
    return () => clearTimeout(timer);
  }, [ask, submit, missing]);
  // A save sent while a price request is out would have its move to the saved product
  // cut short by the answer, so the form waits the moment it takes.
  const pricing = (!missing && asked !== ask) || preview.state !== 'idle';
  useEffect(() => onPricing(pricing), [onPricing, pricing]);
  const p = missing ? null : (preview.data?.preview ?? null);
  const b = p?.breakdown ?? null;
  // The parts it is made of: its extra parts' cost beyond the costs typed here.
  const typed = completeAdded(extraCosts).reduce(
    (n, e) => n + Number(e.amount),
    0,
  );
  const madeOf = b ? (Number(b.extra) - typed).toFixed(2) : null;

  return (
    <div className="grid gap-4">
      {p?.wasteIncluded && (
        <p className="text-sm text-text-muted">
          The grams are the sliced file&apos;s own: its purge, prime tower and
          supports are in them, so no purge waste is added on top.
        </p>
      )}
      <PriceBuilder
        value={controls}
        onChange={(next) => {
          onPriceLinesOff(next.off);
          onExtraCosts(next.added);
          onProfit(next.profit);
          onPriceOverride(next.ownPrice);
        }}
        breakdown={b}
        busy={pricing}
        mayPrice={shopProfit !== null}
        shopProfit={shopProfit}
        addedTitle="Extra costs for one piece"
        addedHint="Parts besides the print, e.g. a key ring or a lamp's wiring: added to what it costs you, so your profit applies to them too."
        ownPriceHint="Sizes and options still add what they change in the calculated price; untick to sell at the calculated price again"
        madeOf={madeOf}
        printerSplit={
          b && b.printerWear !== null && b.electricity !== null
            ? { wear: b.printerWear, electricity: b.electricity }
            : null
        }
        errors={errors}
        waiting={missing}
      />
      {!b && p && (
        // Whoever may not see costs still sees the price.
        <p className="text-base font-semibold">
          Sells at <Money amount={p.unitPrice} />
          <span className="ml-2 text-sm font-normal text-text-muted">
            with the default options; sizes and options adjust it
          </span>
        </p>
      )}
    </div>
  );
}
