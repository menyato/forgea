import {
  type KeptRequestPrice,
  PRICE_LINES,
  type ProfitKind,
  type RequestPrice,
  type StaffCustomRequest,
} from '@forgea/types';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import { FormAlert } from '~/components/ui/field';
import { Panel } from '~/features/admin/admin-ui';
import { Swatch } from '~/components/ui/swatch';
import { describeProfit } from '~/features/admin/profit-rule-field';
import {
  type PriceControls,
  PriceBuilder,
  priceAsk,
} from '~/features/pricing/price-builder';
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
          ` · ${figures.colours
            .map(
              (c) =>
                `${c.colour} ${c.grams} g${c.client ? ' (the customer sends it)' : ''}`,
            )
            .join(', ')}`}
      </p>
    </div>
  );
}

const ruleText = (rule: RequestPrice['profitRule']) =>
  describeProfit(rule.kind, rule.value);

/** How the panel starts: as the price was kept, else the shop's price as it stands. */
function startFrom(kept: KeptRequestPrice | null): PriceControls {
  const a = kept?.adjustments;
  return {
    off: [...(a?.off ?? [])],
    added: [...(a?.added ?? [])],
    profit: a?.profit
      ? { kind: a.profit.kind, value: a.profit.value }
      : { kind: 'SHOP', value: '' },
    ownPrice: a?.ownUnitPrice ?? '',
  };
}

/**
 * The request priced as a product is (the same engine and the same controls): every shop line
 * with its switch, the studio's own costs, this quote's profit or its own price, worked out
 * again a moment after each change. Kept, the quotation written for the request starts at that
 * price and shows its cost and profit. A colour the client sends themselves is ticked here:
 * not charged, and the quotation line starts with it ticked too.
 */
export function PricePanel({
  kept,
  colours,
  editable,
  shopProfit,
}: {
  /** The price kept for the quotation, if any: the panel starts from how it was worked out. */
  kept: KeptRequestPrice | null;
  /** The colours of the file that prices it. */
  colours: Figures['colours'];
  editable: boolean;
  shopProfit: { kind: ProfitKind; value: string } | null;
}) {
  const preview = useFetcher<PriceResult>();
  const keep = useFetcher<PriceResult>();
  const [controls, setControls] = useState(() => startFrom(kept));
  // The kept price's ticks, else the colours the customer said they send.
  const [theirs, setTheirs] = useState<string[]>(
    () =>
      kept?.adjustments.clientColours ??
      colours.filter((c) => c.client).map((c) => c.colour),
  );
  const ask = JSON.stringify({
    ...priceAsk(controls),
    ...(theirs.length > 0 ? { clientColours: JSON.stringify(theirs) } : {}),
  });
  const { submit } = preview;
  useEffect(() => {
    if (!editable) return;
    const timer = setTimeout(
      () =>
        void submit(
          { intent: 'preview', ...(JSON.parse(ask) as Record<string, string>) },
          { method: 'post' },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [ask, submit, editable]);
  const result = preview.data;
  const price = result?.price ?? null;
  const busy = preview.state !== 'idle';

  return (
    <Panel title="Price by the shop's rules">
      {kept && <KeptSummary kept={kept} />}
      {editable && (
        <>
          {price && !price.sliced && (
            <p className="text-sm text-text-muted">
              Estimated from the model&apos;s volume. Add the design as a sliced
              .gcode.3mf for the slicer&apos;s exact grams and time.
            </p>
          )}
          {colours.length > 0 && (
            <fieldset className="grid gap-1 text-sm">
              <legend className="mb-1 font-medium">
                Filament the client sends us (not charged)
              </legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {colours.map((c, i) => (
                  <label key={c.colour} className="flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      id={`client-colour-${i}`}
                      name={`client-colour-${i}`}
                      autoComplete="off"
                      checked={theirs.includes(c.colour)}
                      onChange={(e) => {
                        const checked = e.currentTarget.checked;
                        setTheirs((now) =>
                          checked
                            ? [...now, c.colour]
                            : now.filter((n) => n !== c.colour),
                        );
                      }}
                    />
                    <Swatch hex={c.hex} />
                    {c.colour} · {c.grams} g
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <PriceBuilder
            value={controls}
            onChange={setControls}
            breakdown={price}
            busy={busy}
            mayPrice
            shopProfit={shopProfit}
            addedTitle="Our own costs (for the whole request)"
            addedHint="Paint, a key ring, delivery: added to what it costs us, so the profit applies to them too."
            ownPriceHint="The costs stay as worked out; the profit is what is left at your price"
            errors={result?.errors}
            waiting={null}
          />
          <FormAlert message={result?.error ?? keep.data?.error} />
          <keep.Form method="post" className="grid gap-2">
            {Object.entries(JSON.parse(ask) as Record<string, string>).map(
              ([name, value]) => (
                <input key={name} type="hidden" name={name} value={value} />
              ),
            )}
            {/* Kept as the form now stands: worked out again by the API, never taken from here. */}
            <Button
              type="submit"
              name="intent"
              value="keep"
              disabled={keep.state !== 'idle' || !price}
            >
              Keep this price for the quotation
            </Button>
            {price && (
              <p className="text-sm text-text-muted">
                Then press Write a quotation: its line starts at{' '}
                <Money amount={price.unitPrice} /> a piece.
              </p>
            )}
          </keep.Form>
        </>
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
        {kept.adjustments.ownUnitPrice && ' · your own price'}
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
      {(kept.adjustments.clientColours ?? []).length > 0 && (
        <p>
          The client sends: {kept.adjustments.clientColours?.join(', ')} (not
          charged)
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
