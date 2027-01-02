import { useT } from '~/features/language/use-t';
import type { ShelfColour } from '@forgea/types';
import { Swatch } from '~/components/ui/swatch';

/**
 * The colours on the shelf for the chosen material (every colour we have when the customer
 * leaves the material to us): a click fills the colour field, which still takes any colour.
 */
export function ShelfColours({
  colours,
  material,
  chosen,
  onChoose,
}: {
  colours: readonly ShelfColour[];
  /** The chosen material's code; null: any material. */
  material: string | null;
  chosen: string;
  onChoose: (colour: string) => void;
}) {
  const t = useT();
  const shown = material
    ? colours.filter((c) => c.material === material)
    : colours.filter(
        (c, i) =>
          colours.findIndex(
            (o) => o.colour.toLowerCase() === c.colour.toLowerCase(),
          ) === i,
      );
  if (shown.length === 0) return null;
  const picked = chosen.trim().toLowerCase();
  return (
    <fieldset className="grid gap-2 text-sm">
      <legend className="mb-1 font-medium">
        {t('Colours we have')}
        {material ? t(' in {0}', t(material)) : ''}
      </legend>
      <ul className="flex flex-wrap gap-2">
        {shown.map((c) => (
          <li key={`${c.material} ${c.colour}`}>
            <button
              type="button"
              aria-pressed={picked === c.colour.toLowerCase()}
              onClick={() => onChoose(c.colour)}
              className="flex items-center gap-1.5 rounded-pill border border-border px-3 py-1 aria-pressed:border-accent aria-pressed:bg-accent/10"
            >
              <Swatch hex={c.hex} />
              {t(c.colour)}
            </button>
          </li>
        ))}
      </ul>
      <p className="text-text-muted">
        {t('Not here? Type the colour you want, or send us your own filament.')}
      </p>
    </fieldset>
  );
}
