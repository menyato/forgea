import { useT } from '~/features/language/use-t';
import { LIGHT_MODE_LABELS } from '@forgea/text3d/light';
import type { LightSummary } from '@forgea/types';
import { Swatch } from '~/components/ui/swatch';

/**
 * A line's own light panel, in the cart, an order and the dashboard: "Your own panel: Logo in
 * flat colours", then each colour with its look. A span: it sits inside an
 * item's line.
 */
export function LightLines({ light }: { light: LightSummary | null }) {
  const t = useT();
  if (!light) return null;
  return (
    <span className="block text-sm">
      {t('Your own panel:')} {t(LIGHT_MODE_LABELS[light.mode])}
      {light.colours.length > 0 && (
        <span className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
          {light.colours.map((c, i) => (
            <span key={i} className="inline-flex items-center gap-1.5">
              <Swatch hex={c.hex} />
              {t(c.name)}
            </span>
          ))}
        </span>
      )}
    </span>
  );
}
