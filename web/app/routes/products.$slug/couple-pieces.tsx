import { useT } from '~/features/language/use-t';
import type { MovableLogo } from '@forgea/text3d';
import {
  COUPLE_PIECES,
  type CouplePiece,
  type CouplePlaces,
} from '@forgea/text3d/design';
import type { ProductTextOffer, TextDesignInput } from '@forgea/types';
import { KeychainLogo } from './keychain-logo';

export type CoupleLayout = Partial<Record<CouplePiece, MovableLogo>>;

/** A couple's names, heart and line: one chosen at a time, dragged and sized on the piece. */
export function CouplePieces({
  names,
  pieces,
  chosen,
  onChoose,
  offer,
  design,
  places,
  onPlaces,
}: {
  names: readonly string[];
  pieces: CoupleLayout;
  chosen: CouplePiece;
  onChoose: (piece: CouplePiece) => void;
  offer: ProductTextOffer;
  design: TextDesignInput;
  places: CouplePlaces;
  onPlaces: (places: CouplePlaces) => void;
}) {
  const t = useT();
  const label: Record<CouplePiece, string> = {
    first: names[0]?.trim() || t('First name'),
    second: names[1]?.trim() || t('Second name'),
    heart: t('Heart'),
    line: t('Line under them'),
  };
  const shown = COUPLE_PIECES.filter((k) => pieces[k]);
  const key = pieces[chosen] ? chosen : shown[0];
  const piece = key && pieces[key];
  if (!key || !piece) return null;
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">{t('Move and size')}</legend>
      <div
        className="flex flex-wrap gap-2"
        role="radiogroup"
        aria-label={t('What to move')}
      >
        {shown.map((k) => (
          <label
            key={k}
            className="relative max-w-full cursor-pointer truncate rounded-pill border border-border px-4 py-1.5 text-sm has-[:checked]:border-accent has-[:checked]:bg-accent/10 has-[:checked]:font-semibold"
          >
            <input
              type="radio"
              name="design-couple-piece"
              className="sr-only"
              checked={key === k}
              onChange={() => onChoose(k)}
            />
            {label[k]}
          </label>
        ))}
      </div>
      <KeychainLogo
        key={key}
        moves="couple"
        label={label[key]}
        logo={piece}
        offer={offer}
        design={design}
        place={places[key] ?? null}
        onPlace={(place) => {
          const { [key]: _old, ...rest } = places;
          onPlaces(place ? { ...rest, [key]: place } : rest);
        }}
      />
    </fieldset>
  );
}
