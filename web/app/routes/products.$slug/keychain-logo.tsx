import type { MovableLogo } from '@forgea/text3d';
import { LOGO_PLACE_LIMITS, type LogoPlace } from '@forgea/text3d/design';
import type { ProductTextOffer, TextDesignInput } from '@forgea/types';
import { PlaceLogo } from '~/features/placing/place-logo';

/** A keychain's logo, dragged and sized beside its name: the plate grows around it. */
export function KeychainLogo({
  logo,
  offer,
  design,
  place,
  onPlace,
}: {
  logo: MovableLogo;
  offer: ProductTextOffer;
  design: TextDesignInput;
  place: LogoPlace | null;
  onPlace: (place: LogoPlace | null) => void;
}) {
  const hex = (id: string) =>
    offer.colours.find((c) => c.id === id)?.swatchHex ?? '#888888';
  const scale = place?.scale ?? 1;
  return (
    <PlaceLogo
      id="design-logo-place"
      label="Logo"
      piece={logo}
      place={{
        hex: hex(design.baseColour ?? design.textColour),
        regions: logo.plate,
      }}
      around={[{ hex: hex(design.textColour), regions: logo.name }]}
      shape={logo.shape.map((s) => ({
        hex: hex(s.colour),
        regions: s.regions,
      }))}
      at={logo.at}
      room={logo.room}
      size={scale * 100}
      min={LOGO_PLACE_LIMITS.minScale * 100}
      max={LOGO_PLACE_LIMITS.maxScale * 100}
      unitLabel="%"
      stays="It stays beside the name, and the plate follows it."
      moved={place !== null}
      onPlace={({ x, y, size }) => {
        // Sized in place: its centre stays where it is, though its usual place moves with it.
        const next = size / 100;
        const usualX =
          logo.usual.x +
          ((next - scale) / scale) *
            (halfWidth(logo) * (logo.usual.x < nameCentre(logo) ? -1 : 1));
        onPlace({
          x: round3((x - usualX) / logo.unit),
          y: round3((y - logo.usual.y) / logo.unit),
          scale: next,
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
