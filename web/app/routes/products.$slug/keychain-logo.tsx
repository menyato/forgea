import { useT } from '~/features/language/use-t';
import type { MovableLogo } from '@forgea/text3d';
import { LOGO_PLACE_LIMITS, type LogoPlace } from '@forgea/text3d/design';
import type { ProductTextOffer, TextDesignInput } from '@forgea/types';
import { PlaceLogo } from '~/features/placing/place-logo';

/**
 * A keychain's logo, dragged and sized beside its name, a big initial's name over it, or one
 * of a couple's pieces: the plate grows around it.
 */
export function KeychainLogo({
  logo,
  offer,
  design,
  place,
  onPlace,
  moves = 'logo',
  label,
}: {
  logo: MovableLogo;
  offer: ProductTextOffer;
  design: TextDesignInput;
  place: LogoPlace | null;
  onPlace: (place: LogoPlace | null) => void;
  /** What moves: the logo beside the name, the name over its initial, a couple's piece. */
  moves?: 'logo' | 'name' | 'couple';
  label?: string;
}) {
  const t = useT();
  const hex = (id: string) =>
    offer.colours.find((c) => c.id === id)?.swatchHex ?? '#888888';
  const scale = place?.scale ?? 1;
  const name = moves !== 'logo';
  return (
    <PlaceLogo
      id={`design-${moves}-place`}
      label={label ?? (moves === 'name' ? t('Name') : t('Logo'))}
      what={name ? 'text' : 'logo'}
      piece={logo}
      place={{
        hex: hex(design.baseColour ?? design.textColour),
        regions: logo.plate,
      }}
      around={
        logo.around?.map((a) => ({
          hex: hex(a.colour),
          regions: a.regions,
        })) ?? [
          {
            hex: hex(
              name
                ? (design.accentColour ?? design.textColour)
                : design.textColour,
            ),
            regions: logo.name,
          },
        ]
      }
      shape={logo.shape.map((s) => ({
        hex: hex(s.colour),
        regions: s.regions,
      }))}
      at={logo.at}
      room={logo.room}
      size={scale * 100}
      stretch={place?.stretch}
      min={LOGO_PLACE_LIMITS.minScale * 100}
      max={LOGO_PLACE_LIMITS.maxScale * 100}
      unitLabel="%"
      stays={
        moves === 'couple'
          ? t('The piece follows it.')
          : name
            ? t('It stays over the initial, and the piece follows it.')
            : t('It stays beside the name, and the plate follows it.')
      }
      moved={place !== null}
      onPlace={({ x, y, size, stretch }) => {
        // Sized in place: its centre stays where it is, though its usual place moves with it.
        const next = size / 100;
        const usualX = name
          ? logo.usual.x
          : logo.usual.x +
            ((next * (stretch ?? 1)) / (scale * (place?.stretch ?? 1)) - 1) *
              (halfWidth(logo) * (logo.usual.x < nameCentre(logo) ? -1 : 1));
        onPlace({
          x: round3((x - usualX) / logo.unit),
          y: round3((y - logo.usual.y) / logo.unit),
          scale: next,
          ...(stretch === undefined ? {} : { stretch }),
        });
      }}
      onReset={() => onPlace(null)}
    />
  );
}

const xs = (regions: MovableLogo['name']) =>
  regions.flatMap((r) => r.outer.map((p) => p[0]));
const halfWidth = (logo: MovableLogo) => {
  const all = xs(logo.shape.flatMap((s) => s.regions));
  return (Math.max(...all) - Math.min(...all)) / 2;
};
const nameCentre = (logo: MovableLogo) => {
  const all = xs(logo.name);
  return (Math.max(...all) + Math.min(...all)) / 2;
};
const round3 = (n: number) => Math.round(n * 1000) / 1000;
