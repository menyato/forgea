/**
 * The colours of a customer's light panel: their logo's own, or two their picture is mixed
 * from, each theirs to change to any colour. A panel prints in white and up to three colours
 * (the printer holds four filaments), so each colour takes one of the colour roles of the
 * light model (`LightRole`), whatever its hue; the studio finds the filament for it once it is
 * ordered. How a colour glows is worked out from how it looks (`filamentAbsorption`).
 */
import type { LogoShape } from './design.js';
import {
  type Absorption,
  LIGHT_PRINT,
  type LightMode,
  type LightRole,
  linearRgb,
  mixer,
  mixTarget,
  type Rgb,
  ROLE_HEX,
} from './light.js';

/** The roles a panel's colours may take, the lightest colour first. */
export const COLOUR_ROLES = ['MAGENTA', 'GOLD', 'BLACK'] as const;
export type ColourRole = (typeof COLOUR_ROLES)[number];

/** The customer's colours (#rrggbb) by the role each prints as. */
export type PanelColours = Partial<Record<ColourRole, string>>;

/** How far apart two colours look (CIE Lab, 1976): 2 is hard to see, 10 is plain. */
export function colourDistance(a: string, b: string): number {
  const [p, q] = [lab(a), lab(b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}

function lab(hex: string): Rgb {
  const [r, g, b] = linearRgb(hex);
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

/** Colours this close look the same printed: a reel this near needs no other found. */
const SAME_LOOK = 12;
export const looksSame = (a: string, b: string): boolean =>
  colourDistance(a, b) <= SAME_LOOK;

/**
 * An estimate of how much light a filament of this look stops, per mm and channel: white
 * plastic, plus its pigment (what it doesn't reflect it absorbs), dark filaments a little
 * more (they are black through and through). Fitted to the magenta, gold and black of the
 * studio's lit tests (`ABSORPTION` in light.ts).
 */
export function filamentAbsorption(hex: string): Rgb {
  const rgb = linearRgb(hex);
  const dark = 4 * (1 - Math.max(...rgb)) ** 8;
  return rgb.map(
    (v) => 1.4 + 1.7 * -Math.log(Math.max(0.02, v)) + dark,
  ) as unknown as Rgb;
}

/** The light model's absorption with the customer's colours in their roles. */
export function absorptionOfColours(
  colours: PanelColours | undefined,
): Absorption | undefined {
  if (!colours) return undefined;
  return Object.fromEntries(
    Object.entries(colours).map(([role, hex]) => [
      role,
      filamentAbsorption(hex),
    ]),
  );
}

const WHITE_LOOK = 14;

/**
 * The colours a logo's panel starts in: each ink its own colour (null: left white, for an ink
 * as white as the panel), near ones made one, no more than the panel prints. `single`: the
 * colour of a logo in one colour, when its picture shows it.
 */
export function startingInks(
  logo: LogoShape,
  single: string | null,
): (string | null)[] {
  const found = logo.inks?.length
    ? logo.inks.map((i) => i.hex.toLowerCase())
    : [(single ?? ROLE_HEX.BLACK).toLowerCase()];
  const inks: (string | null)[] = found.map((hex) =>
    colourDistance(hex, ROLE_HEX.WHITE) < WHITE_LOOK ? null : hex,
  );
  // A logo all in white would leave nothing to see.
  if (!inks.some(Boolean)) inks[0] = ROLE_HEX.BLACK;
  for (;;) {
    const kept = [...new Set(inks.filter((h) => h !== null))];
    let pair: [string, string] | null = null;
    let near = Infinity;
    for (let i = 0; i < kept.length; i++)
      for (let j = i + 1; j < kept.length; j++) {
        const d = colourDistance(kept[i]!, kept[j]!);
        if (d < near) [pair, near] = [[kept[i]!, kept[j]!], d];
      }
    if (!pair || (kept.length <= COLOUR_ROLES.length && near > 5)) return inks;
    // The later one joins the earlier (a logo's inks come largest first).
    for (let i = 0; i < inks.length; i++)
      if (inks[i] === pair[1]) inks[i] = pair[0];
  }
}

/**
 * The role each of a logo's inks prints as, for the colours chosen (null: left white), the
 * darkest colour last. Null when they are more than a panel prints.
 */
export function inkRoles(
  inks: readonly (string | null)[],
): { roles: LightRole[]; colours: PanelColours } | null {
  const chosen = [
    ...new Set(inks.flatMap((h) => (h ? [h.toLowerCase()] : []))),
  ].sort((a, b) => lab(b)[0] - lab(a)[0]);
  if (chosen.length > COLOUR_ROLES.length) return null;
  const from = COLOUR_ROLES.length - chosen.length;
  const colours: PanelColours = {};
  chosen.forEach((hex, i) => (colours[COLOUR_ROLES[from + i]!] = hex));
  return {
    roles: inks.map((h) =>
      h
        ? COLOUR_ROLES[from + chosen.indexOf(h.toLowerCase())]!
        : ('WHITE' as const),
    ),
    colours,
  };
}

const HUES: readonly (readonly [number, string])[] = [
  [15, 'red'],
  [40, 'orange'],
  [70, 'yellow'],
  [160, 'green'],
  [195, 'turquoise'],
  [255, 'blue'],
  [290, 'purple'],
  [340, 'pink'],
  [361, 'red'],
];

/** A colour in plain words ("Dark blue"), for a line that can't show it. */
export function colourName(hex: string): string {
  const { h, s, v } = hsv(hex);
  const light = lab(hex)[0];
  const say = (name: string) => name[0]!.toUpperCase() + name.slice(1);
  if (light < 14) return 'Black';
  if (s < 0.13)
    return light > 92 ? 'White' : light > 65 ? 'Light grey' : 'Grey';
  if (h >= 15 && h < 50 && v < 0.62) return 'Brown';
  if (h >= 35 && h < 55 && v < 0.9) return 'Gold';
  const hue = HUES.find(([to]) => h < to)![1];
  if (light < 32) return say(`dark ${hue}`);
  if (light > 75 && s < 0.5) return say(`light ${hue}`);
  return say(hue);
}

function hsv(hex: string): { h: number; s: number; v: number } {
  const n = parseInt(hex.replace('#', ''), 16);
  return toHsv((n >> 16) & 255, (n >> 8) & 255, n & 255);
}

/** Hue (degrees), saturation and brightness (0–1) of sRGB bytes. */
function toHsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const c = max - Math.min(r, g, b);
  let h = 0;
  if (c > 0) {
    if (max === r) h = ((g - b) / c + 6) % 6;
    else if (max === g) h = (b - r) / c + 2;
    else h = (r - g) / c + 4;
  }
  return { h: h * 60, s: max ? c / max : 0, v: max / 255 };
}

function fromHsv(h: number, s: number, v: number): string {
  const part = (k: number) => {
    const t = (k + h / 60) % 6;
    return v * (1 - s * Math.max(0, Math.min(1, t, 4 - t)));
  };
  return `#${[5, 3, 1]
    .map((k) =>
      Math.round(255 * part(k))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** What the customer's picture is like, and the way it is best made. */
export interface PictureAdvice {
  suggested: LightMode;
  /** The two colours it is best mixed from (blended). */
  mix: [string, string];
  /** It has more colours than two can mix: some come out as the nearest they make. */
  moreColours: boolean;
  /** Few flat colours: a logo, best inlaid. */
  logoLike: boolean;
  /** Hardly any colour. */
  grey: boolean;
}

/** Colours that mix widely, for a picture whose own don't reach all it shows. */
const PRIMARIES = ['#e4007c', '#ffd100', '#009fd6'] as const;
/** The picture's own colours come first: a primary must do this much better. */
const PRIMARY_COST = 1.15;

/**
 * Looks at a picture (RGBA, small is enough) and suggests a way: a few flat colours → a flat
 * logo; hardly any colour → white only; else blended, mixed from the two colours that show it
 * best, its own main ones first.
 */
export function adviseFor(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): PictureAdvice {
  let chroma = 0;
  let visible = 0;
  const shades = new Map<number, number>();
  const hues = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0 }));
  const targets: number[] = [];
  for (let i = 0; i < width * height; i++) {
    if (rgba[i * 4 + 3]! < 128) continue;
    visible++;
    const [r, g, b] = [rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!];
    const c = (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
    chroma += c;
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    shades.set(key, (shades.get(key) ?? 0) + 1);
    if (c < 0.08) continue;
    const { h } = toHsv(r, g, b);
    const bin = hues[Math.floor(h / 15) % 24]!;
    bin.w += c;
    bin.x += c * Math.cos((h * Math.PI) / 180);
    bin.y += c * Math.sin((h * Math.PI) / 180);
    targets.push(c, ...mixTarget(r, g, b));
  }
  const grey = visible === 0 || chroma / visible < 0.06;
  let covered = 0;
  let used = 0;
  for (const count of [...shades.values()].sort((x, y) => y - x)) {
    covered += count;
    used++;
    if (covered >= visible * 0.93) break;
  }
  const logoLike = visible > 0 && used <= 6;
  const { mix, missed } = bestMix(hues, targets);
  return {
    suggested: logoLike ? 'FLAT' : grey ? 'WHITE' : 'BLENDED',
    mix,
    moreColours: !grey && missed > 0.5,
    logoLike,
    grey,
  };
}

/** The pair of colours that shows a picture best, and the share of its colour it misses. */
function bestMix(
  hues: readonly { w: number; x: number; y: number }[],
  targets: readonly number[],
): { mix: [string, string]; missed: number } {
  const all = hues.reduce((n, b) => n + b.w, 0);
  // Its main hues, at least 30 degrees apart, as strong as a filament of them.
  const own: { h: number; hex: string }[] = [];
  for (const b of [...hues].sort((p, q) => q.w - p.w)) {
    if (own.length === 4 || b.w === 0 || b.w < all * 0.06) break;
    const h = ((Math.atan2(b.y, b.x) * 180) / Math.PI + 360) % 360;
    const apart = (o: number) =>
      Math.min(Math.abs(o - h), 360 - Math.abs(o - h));
    if (own.every((o) => apart(o.h) >= 30))
      own.push({ h, hex: fromHsv(h, 0.92, 0.85) });
  }
  const colours = [
    ...own.map((o) => ({ hex: o.hex, cost: 1 })),
    ...PRIMARIES.map((hex) => ({ hex: hex as string, cost: PRIMARY_COST })),
  ];
  let mix: [string, string] = [PRIMARIES[0], PRIMARIES[1]];
  let best = Infinity;
  let missed = 0;
  let size = 0;
  for (let i = 0; i < targets.length; i += 4)
    size +=
      targets[i]! *
      (targets[i + 1]! ** 2 + targets[i + 2]! ** 2 + targets[i + 3]! ** 2);
  if (size === 0) return { mix, missed };
  const deepest = LIGHT_PRINT.colourLayers * LIGHT_PRINT.photoLayerMm;
  colours.forEach((a, i) =>
    colours.slice(i + 1).forEach((b) => {
      const m = mixer(filamentAbsorption(a.hex), filamentAbsorption(b.hex));
      let off = 0;
      for (let k = 0; k < targets.length; k += 4) {
        const [t0, t1, t2] = [
          targets[k + 1]!,
          targets[k + 2]!,
          targets[k + 3]!,
        ];
        const [x, y] = m.mm(t0, t1, t2, deepest);
        off += targets[k]! * m.missed(t0, t1, t2, x, y);
      }
      if (off * a.cost * b.cost < best) {
        best = off * a.cost * b.cost;
        missed = Math.sqrt(off / size);
        mix = [a.hex, b.hex];
      }
    }),
  );
  return { mix, missed };
}
