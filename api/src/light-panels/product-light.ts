import {
  COLOUR_ROLES,
  colourName,
  LIGHT_PRINT,
  LIGHT_ROLE_LABELS,
  LIGHT_ROLES,
  type LightMode,
  type LightPanelShape,
  type LightRole,
  looksSame,
  type PanelColours,
  panelEstimate,
  type PanelMeasure,
  ROLE_HEX,
} from '@forgea/text3d/light';
import type {
  LightFilament,
  LightSummary,
  LightPanelMeasure,
  OrderedLight,
  OrderedLightFilament,
  ProductLight,
  ProductLightPanel,
  ProductLightView,
  ProductPart,
} from '@forgea/types';

/** A product's light settings as saved (checked by ProductLightDto), or null. */
export function lightOf(json: unknown): ProductLight | null {
  if (!json || typeof json !== 'object' || Array.isArray(json)) return null;
  const l = json as Partial<ProductLight>;
  return {
    glow: Array.isArray(l.glow) ? l.glow : [],
    panel: l.panel && typeof l.panel === 'object' ? l.panel : null,
  };
}

/** The panel's shape, as the light model reads it. */
export const shapeOf = (p: ProductLightPanel): LightPanelShape => ({
  shape: p.shape,
  widthMm: p.widthMm,
  heightMm: p.heightMm,
  rimMm: p.rimMm,
  thicknessMm: p.thicknessMm,
  coverMm: p.coverMm,
  ledBehindMm: p.ledBehindMm,
  ledInsetMm: p.ledInsetMm,
});

/** A product's panel reel row, as the queries select it (`LIGHT_FILAMENTS`). */
export interface LightReelRow {
  role: string;
  stockItemId: string;
  stockItem: { colour: string; hex: string | null };
}

/** Selects a product's panel reels with what the shop and the print need of them. */
export const LIGHT_FILAMENTS = {
  select: {
    role: true,
    stockItemId: true,
    stockItem: { select: { colour: true, hex: true } },
  },
} as const;

/** The panel's reels in role order: each one's name on the shelf and its look. */
export const filamentsOf = (rows: readonly LightReelRow[]): LightFilament[] =>
  LIGHT_ROLES.flatMap((role) => {
    const r = rows.find((x) => x.role === role);
    return r
      ? [
          {
            role,
            stockItemId: r.stockItemId,
            name: r.stockItem.colour || role.toLowerCase(),
            hex: r.stockItem.hex ?? ROLE_HEX[role],
          },
        ]
      : [];
  });

/** A product's light as the shop and the dashboard get it; null when it doesn't light up. */
export function lightView(
  json: unknown,
  rows: readonly LightReelRow[],
): ProductLightView | null {
  const light = lightOf(json);
  return light ? { ...light, filaments: filamentsOf(rows) } : null;
}

/** The colours a customer chose for a stored panel, read defensively; null: none. */
export function coloursOf(json: unknown): PanelColours | null {
  if (!json || typeof json !== 'object') return null;
  const given = json as Record<string, unknown>;
  const colours: PanelColours = {};
  for (const role of COLOUR_ROLES)
    if (typeof given[role] === 'string') colours[role] = given[role];
  return Object.keys(colours).length > 0 ? colours : null;
}

/** The filaments a way of making a panel may use. */
export const ROLES_ALLOWED: Readonly<Record<LightMode, readonly LightRole[]>> =
  {
    WHITE: ['WHITE'],
    BLENDED: ['WHITE', 'MAGENTA', 'GOLD'],
    FLAT: LIGHT_ROLES,
  };

/** What a panel takes to print with today's settings: an estimate. */
export function estimateOf(
  panel: ProductLightPanel,
  measure: PanelMeasure,
): LightPanelMeasure {
  const e = panelEstimate(
    measure,
    measure.mode === 'FLAT' ? panel.flatGramsPerHour : panel.photoGramsPerHour,
  );
  return {
    mode: measure.mode,
    filaments: e.filaments.map((f) => ({
      role: f.role,
      grams: f.grams.toFixed(1),
    })),
    grams: e.grams.toFixed(1),
    printHours: e.printHours.toFixed(2),
    swaps: e.swaps,
  };
}

/** The print part a panel prints instead of, from the product's parts. */
function replacedPart(
  panel: ProductLightPanel,
  printParts: unknown,
): ProductPart | null {
  if (!panel.replaces || !Array.isArray(printParts)) return null;
  return (
    (printParts as ProductPart[]).find((p) => p.name === panel.replaces) ?? null
  );
}

/** What a panel changes in the product's print: its own grams and time, less the part's. */
export function panelExtra(
  panel: ProductLightPanel,
  printParts: unknown,
  estimate: LightPanelMeasure,
): { grams: string; printHours: string } {
  const replaced = replacedPart(panel, printParts);
  return {
    grams: (Number(estimate.grams) - Number(replaced?.grams ?? 0)).toFixed(1),
    printHours: (
      Number(estimate.printHours) - Number(replaced?.printHours ?? 0)
    ).toFixed(2),
  };
}

/**
 * A panel measured in the browser, for a price check only (never stored): its mode offered,
 * its colours ones that mode uses, its volume no more than the panel can hold.
 */
export function previewMeasure(
  panel: ProductLightPanel,
  given: {
    mode?: LightMode;
    volumes?: Partial<Record<LightRole, number>>;
    swaps?: number;
  },
): PanelMeasure | null {
  const mode = given.mode;
  if (!mode || !panel.modes.includes(mode) || !given.volumes) return null;
  const shape = shapeOf(panel);
  const area =
    shape.shape === 'OVAL'
      ? (Math.PI / 4) * shape.widthMm * shape.heightMm
      : shape.widthMm * shape.heightMm;
  const most =
    area *
    Math.max(
      LIGHT_PRINT.blendedMaxMm,
      LIGHT_PRINT.whiteMaxMm,
      shape.thicknessMm,
    );
  const volumes: Partial<Record<LightRole, number>> = {};
  let total = 0;
  for (const role of LIGHT_ROLES) {
    const v = given.volumes[role];
    if (v === undefined || v <= 0) continue;
    if (!ROLES_ALLOWED[mode].includes(role)) return null;
    volumes[role] = v;
    total += v;
  }
  if (total <= 0 || total > most) return null;
  return { mode, volumes, swaps: Math.min(given.swaps ?? 0, 500) };
}

/** A stored panel's measure, read defensively (it is the API's own JSON). */
export function measureOf(json: unknown): PanelMeasure | null {
  if (!json || typeof json !== 'object') return null;
  const m = json as Partial<PanelMeasure>;
  return m.mode && m.volumes && typeof m.swaps === 'number'
    ? { mode: m.mode, volumes: m.volumes, swaps: m.swaps }
    : null;
}

/** A colour the customer chose, as the team reads it until its reel is picked. */
export const wantedName = (hex: string) => `${colourName(hex)} ${hex}`;

/**
 * An order line's panel as ordered: its colours with their grams and reels. A colour the
 * customer chose prints from the product's reel that looks the same; with none, the team picks
 * its reel on the order (`stockItemId` null until then).
 */
export function orderedLight(
  panelId: string,
  panel: ProductLightPanel,
  estimate: LightPanelMeasure,
  filaments: readonly LightFilament[],
  logo: OrderedLight['logo'],
  colours: PanelColours | null,
): OrderedLight {
  return {
    panelId,
    mode: estimate.mode,
    filaments: estimate.filaments.flatMap((f): OrderedLightFilament[] => {
      const wanted = f.role === 'WHITE' ? undefined : colours?.[f.role];
      if (!wanted) {
        const reel = filaments.find((r) => r.role === f.role);
        return reel ? [{ ...reel, grams: f.grams }] : [];
      }
      const same = filaments.find(
        (r) => r.role !== 'WHITE' && looksSame(r.hex, wanted),
      );
      return [
        {
          role: f.role,
          stockItemId: same?.stockItemId ?? null,
          name: same?.name ?? wantedName(wanted),
          hex: same?.hex ?? wanted,
          grams: f.grams,
          wanted,
        },
      ];
    }),
    grams: estimate.grams,
    printHours: estimate.printHours,
    swaps: estimate.swaps,
    replaces: panel.replaces,
    logo,
  };
}

/** An order line's panel snapshot, read defensively. */
export function orderedLightOf(json: unknown): OrderedLight | null {
  if (!json || typeof json !== 'object') return null;
  const l = json as Partial<OrderedLight>;
  return typeof l.panelId === 'string' && l.mode && Array.isArray(l.filaments)
    ? (l as OrderedLight)
    : null;
}

/** A panel's colour as customers read it: in plain words, never the shelf's reel. */
export const shownColour = (
  role: LightRole,
  hex: string,
  wanted: string | undefined,
): { name: string; hex: string } =>
  wanted
    ? { name: colourName(wanted), hex: wanted }
    : { name: LIGHT_ROLE_LABELS[role], hex };

/** An order line's panel as the customer's order shows it. */
export function orderedSummary(json: unknown): LightSummary | null {
  const light = orderedLightOf(json);
  return light
    ? {
        panelId: light.panelId,
        mode: light.mode,
        colours: light.filaments.map((f) =>
          shownColour(f.role, f.hex, f.wanted),
        ),
      }
    : null;
}

/** An order line's panel as the team's order page shows it: with its estimate. */
export function staffOrderedSummary(json: unknown):
  | (LightSummary & {
      grams: string;
      printHours: string;
      replaces: string | null;
    })
  | null {
  const light = orderedLightOf(json);
  const summary = orderedSummary(json);
  return light && summary
    ? {
        ...summary,
        grams: light.grams,
        printHours: light.printHours,
        replaces: light.replaces,
      }
    : null;
}
