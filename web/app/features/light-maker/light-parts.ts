import {
  hexOfLinear,
  LED_TINT,
  type LightPanelShape,
  type RoleColours,
} from '@forgea/text3d/light';
import type { ProductLightPanel, ProductLightView } from '@forgea/types';
import type {
  ModelLamp,
  PartLook,
  PartLooks,
} from '~/features/model-viewer/model-viewer';

/** The customer's own panel as a part of the 3D view: hidden and moved as one. */
export const OWN_PANEL_PART = 'own-light-panel';

/** How far a panel taken out stands in front of its place, for its size. */
const TAKEN_OUT = 0.45;

/** The light of the strip behind a panel, as it looks. */
const LED_HEX = hexOfLinear(LED_TINT);

export const panelShapeOf = (p: ProductLightPanel): LightPanelShape => ({
  shape: p.shape,
  widthMm: p.widthMm,
  heightMm: p.heightMm,
  rimMm: p.rimMm,
  thicknessMm: p.thicknessMm,
  coverMm: p.coverMm,
  ledBehindMm: p.ledBehindMm,
  ledInsetMm: p.ledInsetMm,
});

/** Each colour role's filament as it looks (the panel's reels). */
export const roleColoursOf = (light: ProductLightView): RoleColours =>
  Object.fromEntries(light.filaments.map((f) => [f.role, f.hex]));

/**
 * The product's parts as its light makes them look: the glowing ones with their glow; with the
 * customer's own panel, the parts it stands in for hidden; taken out (`out`), the panel (theirs
 * or the product's own) moved in front of its place, to turn and see its back.
 */
export function lightParts(
  light: ProductLightView,
  { own, out }: { own: boolean; out: boolean },
): PartLooks {
  const looks: Record<string, PartLook> = {};
  for (const g of light.glow) looks[g.part] = { glow: g.colour };
  const panel = light.panel;
  if (!panel) return looks;
  const offset = out ? outOffset(panel) : undefined;
  for (const part of panel.hides)
    looks[part] = own
      ? { hidden: true }
      : { ...looks[part], ...(offset ? { offset } : {}) };
  if (offset) looks[OWN_PANEL_PART] = { offset };
  return looks;
}

const outOffset = (p: ProductLightPanel): [number, number, number] => {
  const k = TAKEN_OUT * Math.max(p.widthMm, p.heightMm);
  const [x, y, z] = p.placement.normal;
  const l = Math.hypot(x, y, z) || 1;
  return [(x / l) * k, (y / l) * k, (z / l) * k];
};

/** Where the light shines out of the product: its panel's face. */
export function lampOf(light: ProductLightView): ModelLamp | undefined {
  const p = light.panel;
  if (!p) return undefined;
  return {
    origin: p.placement.origin,
    normal: p.placement.normal,
    reachMm: Math.max(p.widthMm, p.heightMm),
    colour: LED_HEX,
  };
}
