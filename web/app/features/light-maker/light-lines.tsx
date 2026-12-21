import { LIGHT_MODE_LABELS } from '@forgea/text3d/light';
import type { LightSummary } from '@forgea/types';

/**
 * A line's own light panel, in the cart, an order and the dashboard: "Your own panel: Blended
 * colours (White, Magenta, Gold silk)". A span: it sits inside an item's line.
 */
export function LightLines({ light }: { light: LightSummary | null }) {
  if (!light) return null;
  return (
    <span className="block text-sm">
      Your own panel: {LIGHT_MODE_LABELS[light.mode]}
      {light.colours.length > 0 && ` (${light.colours.join(', ')})`}
    </span>
  );
}
