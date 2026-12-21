/**
 * Light panels: a picture or a logo made into the panel of a piece that lights up (a light box),
 * and how it looks with the light off and on. One light model, here, makes the customer's
 * preview (in their browser, from their picture: no picture ever reaches the server), checks
 * the panel the browser sends, measures it for the price and makes its print files, so what
 * the customer sees lit is what is printed. No 3D library here (`@forgea/text3d/light`).
 *
 * Three ways (`LightMode`):
 * - WHITE: one white filament; the picture shows by thickness when lit (a lithophane), thin
 *   where it is bright, thick where it is dark, in 0.08 mm layers mixed finely (dithered) so
 *   there are no contour bands.
 * - BLENDED: white with magenta and gold silk in thin layers behind the face: magenta stops
 *   green, gold stops blue, both together red; white thickness makes light and dark.
 * - FLAT: a logo inlaid in flat colours at the face, 0.8 mm deep, white behind.
 *
 * Panels are cells of `LIGHT_PRINT.cellMm` (a 150 × 200 mm oval is 375 × 500), row 0 at the top
 * as seen from the front, x to the right. Thickness is counted in layers above the first.
 */

export const LIGHT_MODES = ['WHITE', 'BLENDED', 'FLAT'] as const;
export type LightMode = (typeof LIGHT_MODES)[number];

export const LIGHT_MODE_LABELS: Readonly<Record<LightMode, string>> = {
  WHITE: 'White only',
  BLENDED: 'Blended colours',
  FLAT: 'Logo in flat colours',
};

/** The filaments a panel is made of, by what they do in it. */
export const LIGHT_ROLES = ['WHITE', 'MAGENTA', 'GOLD', 'BLACK'] as const;
export type LightRole = (typeof LIGHT_ROLES)[number];

export const LIGHT_ROLE_LABELS: Readonly<Record<LightRole, string>> = {
  WHITE: 'White',
  MAGENTA: 'Magenta',
  GOLD: 'Gold silk',
  BLACK: 'Black',
};

type Rgb = readonly [number, number, number];

/**
 * How much light a millimetre of each filament lets through, as absorption per mm for red,
 * green and blue (transmission = e^(−absorption × mm)). Estimates from the studio's lit tests
 * (a swatch print measures them better); a product may set its own.
 */
const ABSORPTION: Readonly<Record<LightRole, Rgb>> = {
  WHITE: [1.4, 1.4, 1.4],
  MAGENTA: [1.6, 8.0, 3.0],
  GOLD: [1.8, 3.0, 7.0],
  BLACK: [12, 12, 12],
};

/** The panel's light: a warm white (3000 K) LED strip, red, green, blue. */
export const LED_TINT: Rgb = [1, 0.82, 0.55];

/** The print rules and the light model's settings (millimetres unless said). */
export const LIGHT_PRINT = {
  /** One cell of the panel: the width of a printed line. */
  cellMm: 0.4,
  firstLayerMm: 0.2,
  /** Photo panels: the finest layer the printer makes. */
  photoLayerMm: 0.08,
  /** Logo panels: 0.2 + 7 × 0.12 = 1.04, the panel's own thickness. */
  flatLayerMm: 0.12,
  /** White only: thinnest and thickest. */
  whiteMinMm: 0.8,
  whiteMaxMm: 3.6,
  /** Blended: the colour layers need a little more. */
  blendedMinMm: 1.0,
  blendedMaxMm: 3.8,
  /** The picture fades into the clamped ring over this much. */
  fadeMm: 1.5,
  /** How far light spreads inside the plastic: details finer than this blur when lit. */
  scatterMm: 0.5,
  /** Half the uneven light is evened out by thickness (the rest is how a light box looks). */
  compensate: 0.5,
  /** Blended: layers of each colour, where magenta hangs down from and gold stands up from. */
  colourLayers: 4,
  colourMm: 0.52,
  /** Colours are smoothed over this much; patches smaller than `minColourMm2` are dropped. */
  colourBlurMm: 0.8,
  minColourMm2: 1,
  /** Colours are made a little stronger, and the LED's warmth half made up for. */
  saturation: 1.15,
  whiteBalance: 0.5,
  /** Flat logos: inlaid this deep from the face; strokes thinner than `minStrokeMm` go. */
  inlayMm: 0.8,
  minStrokeMm: 0.42,
  /** Flat logos stay this far in from the panel's edge. */
  logoMarginMm: 7,
  /** A picture needing blue or green this much (share of its colour) is told it can't have them. */
  blueGreenShare: 0.25,
  /** PLA, g/cm³, when the product's material doesn't say. */
  density: 1.24,
} as const;

/** A panel as the product makes it (its shape and the light behind it), millimetres. */
export interface LightPanelShape {
  shape: 'OVAL' | 'RECTANGLE';
  widthMm: number;
  heightMm: number;
  /** The flat ring the frame clamps, from the edge in: the picture starts inside it. */
  rimMm: number;
  /** The ring's (and a flat panel's) thickness. */
  thicknessMm: number;
  /** Hidden under the frame, from the edge in. */
  coverMm: number;
  /** The LED strip: how far behind the panel, and how far in from its edge. */
  ledBehindMm: number;
  ledInsetMm: number;
}

/** The RFACIAL / Forgea light box: a 150 × 200 mm oval, 1.04 mm thick, LEDs 20 mm behind. */
export const DEFAULT_PANEL_SHAPE: LightPanelShape = {
  shape: 'OVAL',
  widthMm: 150,
  heightMm: 200,
  rimMm: 4.6,
  thicknessMm: 1.04,
  coverMm: 5,
  ledBehindMm: 20,
  ledInsetMm: 5.7,
};

export const PANEL_SHAPE_LIMITS = {
  sideMm: { min: 30, max: 250 },
  rimMm: { min: 0, max: 20 },
  thicknessMm: { min: 0.6, max: 3 },
  coverMm: { min: 0, max: 20 },
  ledBehindMm: { min: 3, max: 80 },
  ledInsetMm: { min: 0, max: 40 },
} as const;

/** Absorption per filament role, a product's own where it sets one. */
export type Absorption = Partial<Record<LightRole, Rgb>>;

const absorptionOf = (role: LightRole, own?: Absorption): Rgb =>
  own?.[role] ?? ABSORPTION[role];

/** The panel's cells: how many, and how far each one's centre is inside the edge (mm). */
export interface LightGrid {
  cols: number;
  rows: number;
  /** Signed distance of each cell's centre inside the panel's edge (negative: outside). */
  inside: Float32Array;
  /** The light reaching each cell from the strip, around 1.5 (brighter near the rim). */
  light: Float32Array;
}

const grids = new Map<string, LightGrid>();

/** The cells of a panel of this shape (worked out once per shape). */
export function lightGrid(shape: LightPanelShape): LightGrid {
  const key = JSON.stringify(shape);
  const known = grids.get(key);
  if (known) return known;
  const cell = LIGHT_PRINT.cellMm;
  const cols = Math.max(1, Math.round(shape.widthMm / cell));
  const rows = Math.max(1, Math.round(shape.heightMm / cell));
  const inside = new Float32Array(cols * rows);
  const a = shape.widthMm / 2;
  const b = shape.heightMm / 2;
  for (let r = 0; r < rows; r++) {
    const y = b - (r + 0.5) * cell;
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5) * cell - a;
      inside[r * cols + c] =
        shape.shape === 'OVAL'
          ? ellipseInside(x, y, a, b)
          : Math.min(a - Math.abs(x), b - Math.abs(y));
    }
  }
  const grid = {
    cols,
    rows,
    inside,
    light: illumination(shape, cols, rows, inside),
  };
  grids.set(key, grid);
  if (grids.size > 8) grids.delete(grids.keys().next().value!);
  return grid;
}

/**
 * How far a point is inside an ellipse with half-axes a, b (negative outside): the exact
 * distance to its edge (Eberly's method, a root found by halving).
 */
export function ellipseInside(
  px: number,
  py: number,
  a: number,
  b: number,
): number {
  let x = Math.abs(px);
  let y = Math.abs(py);
  let e0 = a;
  let e1 = b;
  if (e1 > e0) {
    [e0, e1] = [e1, e0];
    [x, y] = [y, x];
  }
  if (y > 0) {
    if (x > 0) {
      const z0 = x / e0;
      const z1 = y / e1;
      const g = z0 * z0 + z1 * z1 - 1;
      if (g === 0) return 0;
      const r0 = (e0 / e1) ** 2;
      const n0 = r0 * z0;
      let s0 = z1 - 1;
      let s1 = g < 0 ? 0 : Math.hypot(n0, z1) - 1;
      let s = 0;
      for (let i = 0; i < 60; i++) {
        s = (s0 + s1) / 2;
        if (s === s0 || s === s1) break;
        const q = (n0 / (s + r0)) ** 2 + (z1 / (s + 1)) ** 2 - 1;
        if (q > 0) s0 = s;
        else if (q < 0) s1 = s;
        else break;
      }
      const d = Math.hypot((r0 * x) / (s + r0) - x, y / (s + 1) - y);
      return g < 0 ? d : -d;
    }
    return e1 - y;
  }
  const numer = e0 * x;
  const denom = e0 * e0 - e1 * e1;
  if (numer < denom) {
    const t = numer / denom;
    return Math.hypot(e0 * t - x, e1 * Math.sqrt(1 - t * t));
  }
  return e0 - x;
}

/** Points along the panel's edge moved `inset` mm in, about `step` mm apart, going round. */
export function insetLoop(
  shape: Pick<LightPanelShape, 'shape' | 'widthMm' | 'heightMm'>,
  inset: number,
  step = 2,
): [number, number][] {
  const a = shape.widthMm / 2;
  const b = shape.heightMm / 2;
  const dense: [number, number][] = [];
  if (shape.shape === 'OVAL') {
    const n = 2048;
    for (let i = 0; i < n; i++) {
      const t = (2 * Math.PI * i) / n;
      const [cx, cy] = [Math.cos(t), Math.sin(t)];
      const nx = cx / a;
      const ny = cy / b;
      const len = Math.hypot(nx, ny);
      dense.push([a * cx - (inset * nx) / len, b * cy - (inset * ny) / len]);
    }
  } else {
    const [w, h] = [a - inset, b - inset];
    const corners: [number, number][] = [
      [w, -h],
      [w, h],
      [-w, h],
      [-w, -h],
    ];
    for (let i = 0; i < 4; i++) {
      const p = corners[i]!;
      const q = corners[(i + 1) % 4]!;
      const n = Math.max(
        1,
        Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / (step / 4)),
      );
      for (let k = 0; k < n; k++)
        dense.push([
          p[0] + ((q[0] - p[0]) * k) / n,
          p[1] + ((q[1] - p[1]) * k) / n,
        ]);
    }
  }
  // Even spacing along the curve.
  const out: [number, number][] = [];
  let carry = 0;
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i]!;
    const q = dense[(i + 1) % dense.length]!;
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    let at = carry;
    while (at < len) {
      const t = at / len;
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
      at += step;
    }
    carry = at - len;
  }
  return out;
}

/**
 * The light reaching each cell from the LED strip round the inside of the box: each bit of
 * strip shines inwards, falling off with distance and angle, plus an even half from the white
 * liner's bounce. 1.5 on average over the visible panel, brighter near the rim.
 */
function illumination(
  shape: LightPanelShape,
  cols: number,
  rows: number,
  inside: Float32Array,
): Float32Array {
  const ring = insetLoop(shape, shape.ledInsetMm, 2);
  const n = ring.length;
  const D = shape.ledBehindMm;
  const D2 = D * D;
  const leds = ring.map((p, i) => {
    const prev = ring[(i - 1 + n) % n]!;
    const next = ring[(i + 1) % n]!;
    const tx = next[0] - prev[0];
    const ty = next[1] - prev[1];
    const len = Math.hypot(tx, ty) || 1;
    // Going round counter-clockwise, inwards is to the left.
    return { x: p[0], y: p[1], nx: -ty / len, ny: tx / len, w: len / 2 };
  });
  // Worked out every 2 mm, then spread over the cells.
  const step = 2;
  const gc = Math.ceil(shape.widthMm / step) + 1;
  const gr = Math.ceil(shape.heightMm / step) + 1;
  const coarse = new Float64Array(gc * gr);
  for (let j = 0; j < gr; j++) {
    const y = shape.heightMm / 2 - j * step;
    for (let i = 0; i < gc; i++) {
      const x = i * step - shape.widthMm / 2;
      let e = 0;
      for (const l of leds) {
        const dx = x - l.x;
        const dy = y - l.y;
        const r2 = dx * dx + dy * dy + D2;
        const r = Math.sqrt(r2);
        const facing = (dx * l.nx + dy * l.ny) / r;
        if (facing > 0) e += (l.w * facing * (D / r)) / r2;
      }
      coarse[j * gc + i] = e;
    }
  }
  const cell = LIGHT_PRINT.cellMm;
  const light = new Float32Array(cols * rows);
  let sum = 0;
  let count = 0;
  for (let r = 0; r < rows; r++) {
    const fy = ((r + 0.5) * cell) / step;
    const j0 = Math.min(gr - 2, Math.floor(fy));
    const v = fy - j0;
    for (let c = 0; c < cols; c++) {
      const fx = ((c + 0.5) * cell) / step;
      const i0 = Math.min(gc - 2, Math.floor(fx));
      const u = fx - i0;
      const e =
        coarse[j0 * gc + i0]! * (1 - u) * (1 - v) +
        coarse[j0 * gc + i0 + 1]! * u * (1 - v) +
        coarse[(j0 + 1) * gc + i0]! * (1 - u) * v +
        coarse[(j0 + 1) * gc + i0 + 1]! * u * v;
      light[r * cols + c] = e;
      if (inside[r * cols + c]! >= shape.coverMm) {
        sum += e;
        count++;
      }
    }
  }
  const mean = count ? sum / count : 1;
  for (let i = 0; i < light.length; i++) light[i] = light[i]! / mean + 0.5;
  return light;
}

/** What the browser sends and the server checks: each cell's layers and colours. */
export interface LayerMap {
  cols: number;
  rows: number;
  /** Layers above the first (thickness = first layer + layers × layer height); 0 outside. */
  layers: Uint8Array;
  /** Blended: magenta and gold layers (0 to `colourLayers`); all 0 otherwise. */
  magenta: Uint8Array;
  gold: Uint8Array;
}

/** The layer height and thickness limits of a way of making the panel. */
export function layerRules(mode: Exclude<LightMode, 'FLAT'>) {
  const p = LIGHT_PRINT;
  return {
    layerMm: p.photoLayerMm,
    minMm: mode === 'BLENDED' ? p.blendedMinMm : p.whiteMinMm,
    maxMm: mode === 'BLENDED' ? p.blendedMaxMm : p.whiteMaxMm,
  };
}

/** Thickness (mm) of `n` layers above the first. */
export const layersToMm = (n: number, layerMm: number) =>
  LIGHT_PRINT.firstLayerMm + n * layerMm;

/** The ring's thickness counted as it prints: whole layers, rounded up. */
export function rimLayers(shape: LightPanelShape, layerMm: number): number {
  return Math.max(
    0,
    Math.ceil((shape.thicknessMm - LIGHT_PRINT.firstLayerMm) / layerMm - 1e-6),
  );
}

const MAP_MAGIC = [0x46, 0x4c, 0x4d, 0x31]; // "FLM1"

/** A layer map as bytes: "FLM1", columns and rows, then two bytes a cell. */
export function encodeMap(map: LayerMap): Uint8Array {
  const n = map.cols * map.rows;
  const out = new Uint8Array(8 + n * 2);
  out.set(MAP_MAGIC, 0);
  out[4] = map.cols & 0xff;
  out[5] = map.cols >> 8;
  out[6] = map.rows & 0xff;
  out[7] = map.rows >> 8;
  out.set(map.layers, 8);
  for (let i = 0; i < n; i++)
    out[8 + n + i] = (map.magenta[i]! & 0x0f) | ((map.gold[i]! & 0x0f) << 4);
  return out;
}

/** The layer map in these bytes, or why they are not one. */
export function decodeMap(bytes: Uint8Array): LayerMap | string {
  if (bytes.length < 8 || MAP_MAGIC.some((m, i) => bytes[i] !== m))
    return 'This is not a light panel';
  const cols = bytes[4]! | (bytes[5]! << 8);
  const rows = bytes[6]! | (bytes[7]! << 8);
  const n = cols * rows;
  if (cols === 0 || rows === 0 || bytes.length !== 8 + n * 2)
    return 'The light panel is incomplete';
  const layers = bytes.slice(8, 8 + n);
  const magenta = new Uint8Array(n);
  const gold = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const v = bytes[8 + n + i]!;
    magenta[i] = v & 0x0f;
    gold[i] = v >> 4;
  }
  return { cols, rows, layers, magenta, gold };
}

/** sRGB hex as linear red, green, blue (0–1). */
export function linearRgb(hex: string): [number, number, number] {
  const v = /^#?([0-9a-f]{6})$/i.exec(hex.trim())?.[1] ?? 'ffffff';
  const ch = (k: number) => {
    const s = parseInt(v.slice(k, k + 2), 16) / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return [ch(0), ch(2), ch(4)];
}

const toSrgb = (v: number) => {
  const c = Math.min(1, Math.max(0, v));
  return Math.round(
    255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055),
  );
};

const luminance = (r: number, g: number, b: number) =>
  0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Linear red, green, blue (0–1) as sRGB hex. */
export const hexOfLinear = (rgb: Rgb): string =>
  `#${rgb.map((v) => toSrgb(v).toString(16).padStart(2, '0')).join('')}`;

/** sRGB 0–255 as linear 0–1, worked out once (a picture's pixels are bytes). */
const LINEAR = Float32Array.from({ length: 256 }, (_, v) => {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});
const linearByte = (v: number) =>
  LINEAR[Math.min(255, Math.max(0, Math.round(v)))]!;

/** A separable Gaussian blur (sigma in cells), in place on a copy. */
function blur(
  values: Float32Array,
  cols: number,
  rows: number,
  sigma: number,
): Float32Array {
  if (sigma <= 0.05) return values.slice();
  const radius = Math.max(1, Math.ceil(sigma * 3));
  const kernel = new Float32Array(radius * 2 + 1);
  let total = 0;
  for (let i = -radius; i <= radius; i++) {
    const w = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel[i + radius] = w;
    total += w;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] = kernel[i]! / total;
  const tmp = new Float32Array(values.length);
  const out = new Float32Array(values.length);
  for (let r = 0; r < rows; r++) {
    const row = r * cols;
    for (let c = 0; c < cols; c++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) {
        const x = Math.min(cols - 1, Math.max(0, c + k));
        s += values[row + x]! * kernel[k + radius]!;
      }
      tmp[row + c] = s;
    }
  }
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      let s = 0;
      for (let k = -radius; k <= radius; k++) {
        const y = Math.min(rows - 1, Math.max(0, r + k));
        s += tmp[y * cols + c]! * kernel[k + radius]!;
      }
      out[r * cols + c] = s;
    }
  }
  return out;
}

/** The value below which `share` of the values (where `use`) lie. */
function percentile(
  values: Float32Array,
  use: (i: number) => boolean,
  share: number,
): number {
  const bins = 2048;
  const hist = new Uint32Array(bins);
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    if (!use(i)) continue;
    const v = Math.min(1, Math.max(0, values[i]!));
    hist[Math.min(bins - 1, Math.floor(v * bins))]!++;
    n++;
  }
  if (n === 0) return share < 0.5 ? 0 : 1;
  const target = share * n;
  let seen = 0;
  for (let b = 0; b < bins; b++) {
    seen += hist[b]!;
    if (seen >= target) return (b + 0.5) / bins;
  }
  return 1;
}

/**
 * Contrast-limited adaptive equalisation: each part of the picture's tones spread out on their
 * own (8 × 8 tiles, blended), limited so flat areas don't turn to noise.
 */
function clahe(
  L: Float32Array,
  cols: number,
  rows: number,
  clip = 0.012,
): Float32Array {
  const bins = 256;
  const tx = 8;
  const ty = 8;
  const tw = cols / tx;
  const th = rows / ty;
  const maps = new Float32Array(tx * ty * bins);
  const hist = new Float32Array(bins);
  for (let j = 0; j < ty; j++) {
    for (let i = 0; i < tx; i++) {
      hist.fill(0);
      const c0 = Math.floor(i * tw);
      const c1 = Math.max(c0 + 1, Math.floor((i + 1) * tw));
      const r0 = Math.floor(j * th);
      const r1 = Math.max(r0 + 1, Math.floor((j + 1) * th));
      let n = 0;
      for (let r = r0; r < Math.min(r1, rows); r++)
        for (let c = c0; c < Math.min(c1, cols); c++) {
          hist[Math.min(bins - 1, Math.floor(L[r * cols + c]! * bins))]!++;
          n++;
        }
      const limit = Math.max(1, clip * n);
      let excess = 0;
      for (let b = 0; b < bins; b++)
        if (hist[b]! > limit) {
          excess += hist[b]! - limit;
          hist[b] = limit;
        }
      const add = excess / bins;
      let cdf = 0;
      const base = (j * tx + i) * bins;
      for (let b = 0; b < bins; b++) {
        cdf += hist[b]! + add;
        maps[base + b] = n ? cdf / n : b / bins;
      }
    }
  }
  const out = new Float32Array(L.length);
  for (let r = 0; r < rows; r++) {
    const fy = Math.min(ty - 1, Math.max(0, (r + 0.5) / th - 0.5));
    const j0 = Math.floor(fy);
    const j1 = Math.min(ty - 1, j0 + 1);
    const v = fy - j0;
    for (let c = 0; c < cols; c++) {
      const fx = Math.min(tx - 1, Math.max(0, (c + 0.5) / tw - 0.5));
      const i0 = Math.floor(fx);
      const i1 = Math.min(tx - 1, i0 + 1);
      const u = fx - i0;
      const b = Math.min(bins - 1, Math.floor(L[r * cols + c]! * bins));
      const m = (i: number, j: number) => maps[(j * tx + i) * bins + b]!;
      out[r * cols + c] =
        m(i0, j0) * (1 - u) * (1 - v) +
        m(i1, j0) * u * (1 - v) +
        m(i0, j1) * (1 - u) * v +
        m(i1, j1) * u * v;
    }
  }
  return out;
}

/**
 * The picture's tones made ready for light: lightness stretched end to end, local contrast
 * brought out (half adaptive equalisation), details sharpened at the scale light blurs inside
 * the plastic. The share of light each cell should let through (0–1, linear).
 */
function lightTarget(
  rgba: ArrayLike<number>,
  grid: LightGrid,
  shape: LightPanelShape,
): Float32Array {
  const { cols, rows } = grid;
  const n = cols * rows;
  const L = new Float32Array(n);
  for (let i = 0; i < n; i++)
    L[i] =
      luminance(
        linearByte(rgba[i * 4]!),
        linearByte(rgba[i * 4 + 1]!),
        linearByte(rgba[i * 4 + 2]!),
      ) **
      (1 / 2.2);
  const shown = (i: number) => grid.inside[i]! >= shape.rimMm;
  const lo = percentile(L, shown, 0.005);
  const hi = Math.max(lo + 0.05, percentile(L, shown, 0.997));
  for (let i = 0; i < n; i++)
    L[i] = Math.min(1, Math.max(0, (L[i]! - lo) / (hi - lo)));
  const eq = clahe(L, cols, rows);
  for (let i = 0; i < n; i++) L[i] = 0.5 * L[i]! + 0.5 * eq[i]!;
  const soft = blur(L, cols, rows, LIGHT_PRINT.scatterMm / LIGHT_PRINT.cellMm);
  for (let i = 0; i < n; i++)
    L[i] = Math.min(1, Math.max(0, L[i]! + 0.8 * (L[i]! - soft[i]!))) ** 2.2;
  return L;
}

/**
 * Each cell's thickness (mm) for the light it should let through, with the uneven light from
 * the strip half made up for (thicker where the light is stronger), faded into the ring.
 */
function thicknessFor(
  target: Float32Array,
  grid: LightGrid,
  shape: LightPanelShape,
  minMm: number,
  maxMm: number,
  mu = ABSORPTION.WHITE[1],
): Float32Array {
  const n = target.length;
  const t = new Float32Array(n);
  const dr = Math.exp(-mu * (maxMm - minMm));
  let eMin = Infinity;
  for (let i = 0; i < n; i++)
    if (grid.inside[i]! >= shape.rimMm) eMin = Math.min(eMin, grid.light[i]!);
  if (!Number.isFinite(eMin)) eMin = 1;
  const extra = new Float32Array(n);
  let most = 0;
  for (let i = 0; i < n; i++) {
    const e = (Math.log(grid.light[i]! / eMin) / mu) * LIGHT_PRINT.compensate;
    extra[i] = Math.max(0, e);
    if (grid.inside[i]! >= shape.rimMm) most = Math.max(most, extra[i]!);
  }
  const room = Math.max(0.1, maxMm - minMm - most);
  for (let i = 0; i < n; i++) {
    const want = minMm - Math.log(dr + (1 - dr) * target[i]!) / mu;
    t[i] = minMm + ((want - minMm) * room) / (maxMm - minMm) + extra[i]!;
  }
  return faded(t, grid, shape, minMm, maxMm);
}

/** Thickness faded to the ring's own inside its edge, the ring's outside it. */
function faded(
  t: Float32Array,
  grid: LightGrid,
  shape: LightPanelShape,
  minMm: number,
  maxMm: number,
): Float32Array {
  const out = new Float32Array(t.length);
  const ring = shape.thicknessMm;
  const low = Math.min(minMm, ring);
  for (let i = 0; i < t.length; i++) {
    const w = Math.min(
      1,
      Math.max(0, (grid.inside[i]! - shape.rimMm) / LIGHT_PRINT.fadeMm),
    );
    const v = ring * (1 - w) + t[i]! * w;
    out[i] = Math.min(maxMm, Math.max(low, v));
  }
  return out;
}

/** Stucki's error spreading, (row, column, weight) of 42. */
const STUCKI: readonly [number, number, number][] = [
  [0, 1, 8],
  [0, 2, 4],
  [1, -2, 2],
  [1, -1, 4],
  [1, 0, 8],
  [1, 1, 4],
  [1, 2, 2],
  [2, -2, 1],
  [2, -1, 2],
  [2, 0, 4],
  [2, 1, 2],
  [2, 2, 1],
];

/**
 * Thickness as whole layers, mixed finely: each cell takes the layer count above or below
 * whose light is nearer what it wants, and passes on what it missed (Stucki, in light, rows
 * going back and forth), so smooth tones print as fine grain instead of contour bands. Cells
 * outside the picture keep the ring's layers.
 */
function dither(
  thickness: Float32Array,
  grid: LightGrid,
  shape: LightPanelShape,
  layerMm: number,
  minLayers: number,
  maxLayers: number,
  mu = ABSORPTION.WHITE[1],
): Uint8Array {
  const { cols, rows } = grid;
  const n = cols * rows;
  const k = mu * layerMm;
  const want = new Float32Array(n);
  for (let i = 0; i < n; i++)
    want[i] = Math.exp(
      -k * ((thickness[i]! - LIGHT_PRINT.firstLayerMm) / layerMm),
    );
  const layers = new Uint8Array(n);
  const ring = rimLayers(shape, layerMm);
  for (let r = 0; r < rows; r++) {
    const back = r % 2 === 1;
    for (let s = 0; s < cols; s++) {
      const c = back ? cols - 1 - s : s;
      const i = r * cols + c;
      if (grid.inside[i]! < 0) continue;
      if (grid.inside[i]! < shape.rimMm) {
        layers[i] = ring;
        continue;
      }
      const v = Math.min(1, Math.max(1e-6, want[i]!));
      const q = Math.min(maxLayers, Math.max(minLayers, -Math.log(v) / k));
      const q0 = Math.floor(q);
      const q1 = Math.min(maxLayers, q0 + 1);
      const v0 = Math.exp(-k * q0);
      const v1 = Math.exp(-k * q1);
      const pick = Math.abs(v - v0) <= Math.abs(v - v1) ? q0 : q1;
      layers[i] = pick;
      const err = v - Math.exp(-k * pick);
      for (const [dr, dc, w] of STUCKI) {
        const rr = r + dr;
        const cc = c + (back ? -dc : dc);
        if (rr >= rows || cc < 0 || cc >= cols) continue;
        const j = rr * cols + cc;
        if (grid.inside[j]! >= shape.rimMm) want[j] = want[j]! + (err * w) / 42;
      }
    }
  }
  return layers;
}

/**
 * Islands the printer can't stand up: going up layer by layer, a patch of the next layer that
 * rests on no part of this one at least two cells wide (0.8 mm) is lowered to this layer.
 * The ring is never changed.
 */
export function printable(
  layers: Uint8Array,
  grid: LightGrid,
  shape: LightPanelShape,
): Uint8Array {
  const { cols, rows } = grid;
  const n = cols * rows;
  const out = layers.slice();
  // Each pass below visits every cell once per layer (some 30 layers, ~190,000 cells): no
  // allocation inside them, so a whole panel takes a fraction of a second in the API's worker.
  const pictured = new Uint8Array(n);
  let top = 0;
  let bottom = 255;
  for (let i = 0; i < n; i++)
    if (grid.inside[i]! >= shape.rimMm) {
      pictured[i] = 1;
      top = Math.max(top, out[i]!);
      bottom = Math.min(bottom, out[i]!);
    }
  // block[a]: the lowest of the 2 × 2 block whose top-left cell is a (0 where none fits).
  const block = new Uint8Array(n);
  const wide = new Uint8Array(n);
  const label = new Uint8Array(n);
  const queue = new Int32Array(n);
  let stale = true;
  for (let k = bottom; k < top; k++) {
    // wide[i]: the lowest of the best 2 × 2 block the cell is part of.
    if (stale) {
      for (let r = 0; r + 1 < rows; r++)
        for (let c = 0; c + 1 < cols; c++) {
          const a = r * cols + c;
          block[a] = Math.min(
            out[a]!,
            out[a + 1]!,
            out[a + cols]!,
            out[a + cols + 1]!,
          );
        }
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const right = c + 1 < cols;
          const below = r + 1 < rows;
          let best = 0;
          if (right && below) best = block[i]!;
          if (c > 0 && below) best = Math.max(best, block[i - 1]!);
          if (r > 0 && right) best = Math.max(best, block[i - cols]!);
          if (r > 0 && c > 0) best = Math.max(best, block[i - cols - 1]!);
          wide[i] = best;
        }
      stale = false;
    }
    label.fill(0);
    for (let s = 0; s < n; s++) {
      if (label[s] !== 0 || out[s]! <= k || pictured[s] === 0) continue;
      // One island of the layers above k: supported if any of it rests on a wide part of k.
      let head = 0;
      let tail = 0;
      queue[tail++] = s;
      label[s] = 1;
      let held = false;
      while (head < tail) {
        const i = queue[head++]!;
        if (wide[i]! >= k) held = true;
        const c = i % cols;
        if (
          c > 0 &&
          label[i - 1] === 0 &&
          out[i - 1]! > k &&
          pictured[i - 1] === 1
        ) {
          label[i - 1] = 1;
          queue[tail++] = i - 1;
        }
        if (
          c + 1 < cols &&
          label[i + 1] === 0 &&
          out[i + 1]! > k &&
          pictured[i + 1] === 1
        ) {
          label[i + 1] = 1;
          queue[tail++] = i + 1;
        }
        if (
          i >= cols &&
          label[i - cols] === 0 &&
          out[i - cols]! > k &&
          pictured[i - cols] === 1
        ) {
          label[i - cols] = 1;
          queue[tail++] = i - cols;
        }
        if (
          i + cols < n &&
          label[i + cols] === 0 &&
          out[i + cols]! > k &&
          pictured[i + cols] === 1
        ) {
          label[i + cols] = 1;
          queue[tail++] = i + cols;
        }
      }
      if (!held) {
        for (let q = 0; q < tail; q++) out[queue[q]!] = k;
        stale = true;
      }
    }
  }
  return out;
}

/** Blended: the magenta and gold each cell needs (mm, 0 to the colour layers' depth). */
function colourFor(
  rgba: ArrayLike<number>,
  grid: LightGrid,
  shape: LightPanelShape,
  own?: Absorption,
): { magenta: Float32Array; gold: Float32Array } {
  const p = LIGHT_PRINT;
  const n = grid.cols * grid.rows;
  const W = absorptionOf('WHITE', own);
  const M = absorptionOf('MAGENTA', own);
  const G = absorptionOf('GOLD', own);
  // Absorbance a = m (M − W) + g (G − W) + k, per channel: three equations, three unknowns.
  const A = [0, 1, 2].map((ch) => [
    M[ch]! - W[ch]!,
    G[ch]! - W[ch]!,
    1,
  ]) as number[][];
  const inv = invert3(A);
  const deepest = p.colourLayers * p.photoLayerMm;
  const magenta = new Float32Array(n);
  const gold = new Float32Array(n);
  const [w0, w1, w2] = LED_TINT.map((v) => v ** p.whiteBalance) as [
    number,
    number,
    number,
  ];
  const [m0, m1, m2] = inv[0] as [number, number, number];
  const [g0, g1, g2] = inv[1] as [number, number, number];
  const s = p.saturation;
  // Absorbance of a share of light (its ratio to the cell's lightness), kept within reason.
  const absorb = (v: number, y: number) =>
    -Math.log(Math.min(20, Math.max(0.05, v / y)));
  for (let i = 0; i < n; i++) {
    if (grid.inside[i]! < shape.rimMm + p.fadeMm) continue;
    const r = linearByte(rgba[i * 4]!);
    const gr = linearByte(rgba[i * 4 + 1]!);
    const b = linearByte(rgba[i * 4 + 2]!);
    const Y = Math.max(1e-4, luminance(r, gr, b));
    // Saturated a little, the LED's warmth half taken out.
    const c0 = (1 + s * (r / Y - 1)) / w0;
    const c1 = (1 + s * (gr / Y - 1)) / w1;
    const c2 = (1 + s * (b / Y - 1)) / w2;
    const cy = Math.max(1e-4, luminance(c0, c1, c2));
    const a0 = absorb(c0, cy);
    const a1 = absorb(c1, cy);
    const a2 = absorb(c2, cy);
    magenta[i] = Math.min(deepest, Math.max(0, m0 * a0 + m1 * a1 + m2 * a2));
    gold[i] = Math.min(deepest, Math.max(0, g0 * a0 + g1 * a1 + g2 * a2));
  }
  return { magenta, gold };
}

function invert3(m: number[][]): number[][] {
  const [a, b, c] = m[0] as [number, number, number];
  const [d, e, f] = m[1] as [number, number, number];
  const [g, h, i] = m[2] as [number, number, number];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  const k = 1 / det;
  return [
    [A * k, -(b * i - c * h) * k, (b * f - c * e) * k],
    [B * k, (a * i - c * g) * k, -(a * f - c * d) * k],
    [C * k, -(a * h - b * g) * k, (a * e - b * d) * k],
  ];
}

/**
 * Blended colours as whole layers: smoothed, rounded, patches too small to print well dropped
 * (fewer strings and dots), none in the band where the picture fades into the ring.
 */
function colourLayers(
  mm: Float32Array,
  grid: LightGrid,
  shape: LightPanelShape,
): Uint8Array {
  const p = LIGHT_PRINT;
  const { cols, rows } = grid;
  const soft = blur(mm, cols, rows, p.colourBlurMm / p.cellMm);
  const out = new Uint8Array(cols * rows);
  for (let i = 0; i < out.length; i++)
    out[i] =
      grid.inside[i]! >= shape.rimMm + p.fadeMm
        ? Math.min(
            p.colourLayers,
            Math.max(0, Math.round(soft[i]! / p.photoLayerMm)),
          )
        : 0;
  const smallest = Math.ceil(p.minColourMm2 / (p.cellMm * p.cellMm));
  for (let level = p.colourLayers; level >= 1; level--)
    dropSmall(out, cols, rows, level, smallest);
  return out;
}

/** Patches of `level` or more smaller than `smallest` cells are lowered below it. */
function dropSmall(
  values: Uint8Array,
  cols: number,
  rows: number,
  level: number,
  smallest: number,
): void {
  const seen = new Uint8Array(values.length);
  const queue = new Int32Array(values.length);
  for (let s = 0; s < values.length; s++) {
    if (seen[s] || values[s]! < level) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = s;
    seen[s] = 1;
    while (head < tail) {
      const i = queue[head++]!;
      const r = Math.floor(i / cols);
      const c = i - r * cols;
      for (const j of [
        c > 0 ? i - 1 : -1,
        c + 1 < cols ? i + 1 : -1,
        r > 0 ? i - cols : -1,
        r + 1 < rows ? i + cols : -1,
      ])
        if (j >= 0 && !seen[j] && values[j]! >= level) {
          seen[j] = 1;
          queue[tail++] = j;
        }
    }
    if (tail < smallest)
      for (let q = 0; q < tail; q++) values[queue[q]!] = level - 1;
  }
}

/**
 * Cells of each colour level that touch only at a corner are joined (one corner cell raised),
 * so each colour prints as one clean solid.
 */
function joinCorners(values: Uint8Array, cols: number, rows: number): void {
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (let r = 0; r + 1 < rows; r++)
      for (let c = 0; c + 1 < cols; c++) {
        const a = r * cols + c;
        const [p, q, s, t] = [
          values[a]!,
          values[a + 1]!,
          values[a + cols]!,
          values[a + cols + 1]!,
        ];
        // Diagonal pairs at some level, the other pair below it.
        const d1 = Math.min(p, t);
        const d2 = Math.min(q, s);
        if (d1 > Math.max(q, s)) {
          values[a + 1] = d1;
          changed = true;
        } else if (d2 > Math.max(p, t)) {
          values[a] = d2;
          changed = true;
        }
      }
    if (!changed) return;
  }
}

/** What the customer's picture is like, and the way it is best made. */
export interface PictureAdvice {
  suggested: LightMode;
  /** It needs blue or green, which these filaments can't make. */
  needsBlueGreen: boolean;
  /** Few flat colours: a logo, best inlaid. */
  logoLike: boolean;
  /** Hardly any colour. */
  grey: boolean;
}

/**
 * Looks at a picture (RGBA, small is enough) and suggests a way: a few flat colours → a flat
 * logo; a warm colour photo → blended; a grey photo, or one much of whose colour is blue or
 * green → white only.
 */
export function adviseFor(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
): PictureAdvice {
  const n = width * height;
  let chroma = 0;
  let coolChroma = 0;
  let visible = 0;
  const colours = new Map<number, number>();
  for (let i = 0; i < n; i++) {
    if (rgba[i * 4 + 3]! < 128) continue;
    visible++;
    const r = rgba[i * 4]! / 255;
    const g = rgba[i * 4 + 1]! / 255;
    const b = rgba[i * 4 + 2]! / 255;
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const c = max - min;
    chroma += c;
    if (c > 0.08) {
      let hue: number;
      if (max === r) hue = ((g - b) / c + 6) % 6;
      else if (max === g) hue = (b - r) / c + 2;
      else hue = (r - g) / c + 4;
      const deg = hue * 60;
      // Green through blue to violet: what magenta and gold can't make.
      if (deg >= 75 && deg <= 260) coolChroma += c;
    }
    const key = ((r * 15) | 0) * 256 + ((g * 15) | 0) * 16 + ((b * 15) | 0);
    colours.set(key, (colours.get(key) ?? 0) + 1);
  }
  if (visible === 0)
    return {
      suggested: 'WHITE',
      needsBlueGreen: false,
      logoLike: false,
      grey: true,
    };
  const sorted = [...colours.values()].sort((x, y) => y - x);
  let covered = 0;
  let used = 0;
  for (const count of sorted) {
    covered += count;
    used++;
    if (covered >= visible * 0.93) break;
  }
  const logoLike = used <= 6;
  const grey = chroma / visible < 0.06;
  const needsBlueGreen =
    chroma > 0 && coolChroma / chroma >= LIGHT_PRINT.blueGreenShare && !grey;
  const suggested: LightMode = logoLike
    ? 'FLAT'
    : grey || needsBlueGreen
      ? 'WHITE'
      : 'BLENDED';
  return { suggested, needsBlueGreen, logoLike, grey };
}

/** The filaments of a panel by role, as the product offers them (shown colour, hex). */
export type RoleColours = Partial<Record<LightRole, string>>;

/** How each role's filament looks when a reel says nothing (the studio's own reels). */
export const ROLE_HEX: Readonly<Record<LightRole, string>> = {
  WHITE: '#f2f2ee',
  MAGENTA: '#ec008c',
  GOLD: '#d4a24c',
  BLACK: '#1c1c1c',
};

/**
 * A panel made from the customer's picture (WHITE or BLENDED): its layer map. `rgba` is the
 * picture as it lies on the panel's cells (the browser draws it there, moved and zoomed as
 * the customer chose), white where it doesn't reach. `quick` skips the printability pass (the
 * server always does it when the panel comes in).
 */
export function pictureMap(
  rgba: ArrayLike<number>,
  shape: LightPanelShape,
  mode: Exclude<LightMode, 'FLAT'>,
  own?: Absorption,
  quick = false,
): LayerMap {
  const grid = lightGrid(shape);
  const rules = layerRules(mode);
  const muW = absorptionOf('WHITE', own)[1];
  const target = lightTarget(rgba, grid, shape);
  const n = grid.cols * grid.rows;
  let magenta: Uint8Array = new Uint8Array(n);
  let gold: Uint8Array = new Uint8Array(n);
  let thickness: Float32Array;
  if (mode === 'BLENDED') {
    const mm = colourFor(rgba, grid, shape, own);
    magenta = colourLayers(mm.magenta, grid, shape);
    gold = colourLayers(mm.gold, grid, shape);
    joinCorners(magenta, grid.cols, grid.rows);
    joinCorners(gold, grid.cols, grid.rows);
    const t = thicknessFor(target, grid, shape, rules.minMm, rules.maxMm, muW);
    // The colours take some light (their luminance) that the white needn't then.
    const M = absorptionOf('MAGENTA', own);
    const G = absorptionOf('GOLD', own);
    const muM = luminance(M[0], M[1], M[2]);
    const muG = luminance(G[0], G[1], G[2]);
    thickness = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const tm = magenta[i]! * LIGHT_PRINT.photoLayerMm;
      const tg = gold[i]! * LIGHT_PRINT.photoLayerMm;
      thickness[i] = Math.max(
        rules.minMm,
        t[i]! - ((muM - muW) * tm + (muG - muW) * tg) / muW,
      );
    }
    thickness = faded(thickness, grid, shape, rules.minMm, rules.maxMm);
  } else {
    thickness = thicknessFor(
      target,
      grid,
      shape,
      rules.minMm,
      rules.maxMm,
      muW,
    );
  }
  const minLayers = Math.ceil(
    (rules.minMm - LIGHT_PRINT.firstLayerMm) / rules.layerMm - 1e-6,
  );
  const maxLayers = Math.floor(
    (rules.maxMm - LIGHT_PRINT.firstLayerMm) / rules.layerMm + 1e-6,
  );
  let layers = dither(
    thickness,
    grid,
    shape,
    rules.layerMm,
    minLayers,
    maxLayers,
    muW,
  );
  if (!quick) layers = printable(layers, grid, shape);
  return { cols: grid.cols, rows: grid.rows, layers, magenta, gold };
}

/**
 * A layer map from anywhere (the browser) made safe to print: the size this panel's cells are,
 * every count within its limits, the ring exactly the ring, nothing outside the panel,
 * colours only where they may be (none in white only), printable islands. Null when it is
 * not this panel's.
 */
export function cleanMap(
  map: LayerMap,
  shape: LightPanelShape,
  mode: Exclude<LightMode, 'FLAT'>,
): LayerMap | null {
  const grid = lightGrid(shape);
  if (map.cols !== grid.cols || map.rows !== grid.rows) return null;
  const rules = layerRules(mode);
  const minLayers = Math.ceil(
    (rules.minMm - LIGHT_PRINT.firstLayerMm) / rules.layerMm - 1e-6,
  );
  const maxLayers = Math.floor(
    (rules.maxMm - LIGHT_PRINT.firstLayerMm) / rules.layerMm + 1e-6,
  );
  const ring = rimLayers(shape, rules.layerMm);
  const n = grid.cols * grid.rows;
  const layers = new Uint8Array(n);
  const magenta = new Uint8Array(n);
  const gold = new Uint8Array(n);
  const colourFrom = shape.rimMm + LIGHT_PRINT.fadeMm;
  for (let i = 0; i < n; i++) {
    const at = grid.inside[i]!;
    if (at < 0) continue;
    if (at < shape.rimMm) {
      layers[i] = ring;
      continue;
    }
    layers[i] = Math.min(
      maxLayers,
      Math.max(Math.min(minLayers, ring), map.layers[i]!),
    );
    if (mode === 'BLENDED' && at >= colourFrom) {
      magenta[i] = Math.min(LIGHT_PRINT.colourLayers, map.magenta[i]!);
      gold[i] = Math.min(LIGHT_PRINT.colourLayers, map.gold[i]!);
    }
  }
  if (mode === 'BLENDED') {
    joinCorners(magenta, grid.cols, grid.rows);
    joinCorners(gold, grid.cols, grid.rows);
    // The colour layers sit behind the face: the white must reach past them.
    const needs = Math.ceil(
      (LIGHT_PRINT.colourMm +
        LIGHT_PRINT.colourLayers * rules.layerMm -
        LIGHT_PRINT.firstLayerMm) /
        rules.layerMm,
    );
    for (let i = 0; i < n; i++)
      if ((magenta[i]! || gold[i]!) && layers[i]! < needs) layers[i] = needs;
  }
  return {
    cols: grid.cols,
    rows: grid.rows,
    layers: printable(layers, grid, shape),
    magenta,
    gold,
  };
}

/** A panel's filament volumes (mm³) by role, from its layer map. */
export function mapVolumes(
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
): Partial<Record<LightRole, number>> {
  const { layerMm } = layerRules(mode);
  const area = LIGHT_PRINT.cellMm * LIGHT_PRINT.cellMm;
  let white = 0;
  let magenta = 0;
  let gold = 0;
  for (let i = 0; i < map.layers.length; i++) {
    const n = map.layers[i]!;
    if (n === 0) continue;
    const m = map.magenta[i]! * layerMm;
    const g = map.gold[i]! * layerMm;
    white += layersToMm(n, layerMm) - m - g;
    magenta += m;
    gold += g;
  }
  const out: Partial<Record<LightRole, number>> = { WHITE: white * area };
  if (mode === 'BLENDED') {
    if (magenta > 0) out.MAGENTA = magenta * area;
    if (gold > 0) out.GOLD = gold * area;
  }
  return out;
}

/** Each cell's thickness of every filament (mm), for the look and the meshes. */
function cellFilaments(
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
  i: number,
): { white: number; magenta: number; gold: number } {
  const { layerMm } = layerRules(mode);
  const n = map.layers[i]!;
  const m = map.magenta[i]! * layerMm;
  const g = map.gold[i]! * layerMm;
  return { white: n ? layersToMm(n, layerMm) - m - g : 0, magenta: m, gold: g };
}

/** A panel's look as RGBA pixels, one per cell: with the light off (`day`) and on (`lit`). */
export interface PanelLook {
  width: number;
  height: number;
  day: Uint8ClampedArray;
  lit: Uint8ClampedArray;
}

/** Light through so much of each filament, per channel (before tint and scaling). */
function through(
  white: number,
  magenta: number,
  gold: number,
  black: number,
  own: Absorption | undefined,
  ch: number,
): number {
  return Math.exp(
    -(
      absorptionOf('WHITE', own)[ch]! * white +
      absorptionOf('MAGENTA', own)[ch]! * magenta +
      absorptionOf('GOLD', own)[ch]! * gold +
      absorptionOf('BLACK', own)[ch]! * black
    ),
  );
}

/**
 * How a panel looks: lit, the light through each cell (the strip's uneven light, the
 * filaments' absorption, the glow blurred as light spreads in the plastic), the LED's warmth
 * half kept, scaled so the brightest part is white; unlit, the filaments' own colours as the
 * face shows them (white over colours seen faintly through it).
 */
function lookFrom(
  shape: LightPanelShape,
  cells: (
    i: number,
  ) => { white: number; magenta: number; gold: number; black: number } | null,
  colours: RoleColours,
  own: Absorption | undefined,
  dayOf: (i: number, rgb: [number, number, number]) => [number, number, number],
): PanelLook {
  const grid = lightGrid(shape);
  const { cols, rows } = grid;
  const n = cols * rows;
  const chans = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
  const [W, M, G, B] = LIGHT_ROLES.map((role) => absorptionOf(role, own)) as [
    Rgb,
    Rgb,
    Rgb,
    Rgb,
  ];
  for (let i = 0; i < n; i++) {
    if (grid.inside[i]! < shape.coverMm) continue;
    const f = cells(i);
    if (!f) continue;
    for (let ch = 0; ch < 3; ch++)
      chans[ch]![i] =
        grid.light[i]! *
        Math.exp(
          -(
            W[ch]! * f.white +
            M[ch]! * f.magenta +
            G[ch]! * f.gold +
            B[ch]! * f.black
          ),
        );
  }
  const sigma = LIGHT_PRINT.scatterMm / LIGHT_PRINT.cellMm;
  const soft = chans.map((c) => blur(c, cols, rows, sigma));
  const tint = LED_TINT.map((v) => v ** (1 - LIGHT_PRINT.whiteBalance));
  const top = new Float32Array(n);
  for (let i = 0; i < n; i++)
    top[i] = Math.max(
      soft[0]![i]! * tint[0]!,
      soft[1]![i]! * tint[1]!,
      soft[2]![i]! * tint[2]!,
    );
  let max = 0;
  for (let i = 0; i < n; i++)
    if (grid.inside[i]! >= shape.coverMm) max = Math.max(max, top[i]!);
  const k = max > 0 ? 1 / (percentileOf(top, grid, shape, 0.995) || max) : 1;
  const lit = new Uint8ClampedArray(n * 4);
  const day = new Uint8ClampedArray(n * 4);
  const white = linearRgb(colours.WHITE ?? ROLE_HEX.WHITE);
  for (let i = 0; i < n; i++) {
    const shown = grid.inside[i]! >= 0;
    for (let ch = 0; ch < 3; ch++)
      lit[i * 4 + ch] = shown ? toSrgb(soft[ch]![i]! * tint[ch]! * k) : 0;
    lit[i * 4 + 3] = 255;
    const d = dayOf(i, [...white] as [number, number, number]);
    for (let ch = 0; ch < 3; ch++) day[i * 4 + ch] = toSrgb(d[ch]!);
    day[i * 4 + 3] = 255;
  }
  return { width: cols, height: rows, day, lit };
}

function percentileOf(
  values: Float32Array,
  grid: LightGrid,
  shape: LightPanelShape,
  share: number,
): number {
  let max = 0;
  for (let i = 0; i < values.length; i++) max = Math.max(max, values[i]!);
  if (max <= 0) return 0;
  const scaled = new Float32Array(values.length);
  for (let i = 0; i < values.length; i++) scaled[i] = values[i]! / max;
  return (
    percentile(scaled, (i) => grid.inside[i]! >= shape.coverMm, share) * max
  );
}

const mix = (
  a: readonly number[],
  b: readonly number[],
  t: number,
): [number, number, number] => [
  a[0]! + (b[0]! - a[0]!) * t,
  a[1]! + (b[1]! - a[1]!) * t,
  a[2]! + (b[2]! - a[2]!) * t,
];

/** A picture panel's look, from its layer map. */
export function mapLook(
  map: LayerMap,
  shape: LightPanelShape,
  mode: Exclude<LightMode, 'FLAT'>,
  colours: RoleColours,
  own?: Absorption,
): PanelLook {
  const magenta = linearRgb(colours.MAGENTA ?? ROLE_HEX.MAGENTA);
  const gold = linearRgb(colours.GOLD ?? ROLE_HEX.GOLD);
  return lookFrom(
    shape,
    (i) =>
      map.layers[i] ? { ...cellFilaments(map, mode, i), black: 0 } : null,
    colours,
    own,
    (i, white) => {
      // Seen through the 0.2 mm white face: magenta faintly, gold (deeper) more faintly.
      const m = map.magenta[i]! / LIGHT_PRINT.colourLayers;
      const g = map.gold[i]! / LIGHT_PRINT.colourLayers;
      return mix(mix(white, magenta, 0.3 * m), gold, 0.18 * g);
    },
  );
}

/** A flat logo panel: which role each cell's face is (0 white, else 1 + role index). */
export interface FlatCells {
  cols: number;
  rows: number;
  role: Uint8Array;
}

/** A flat logo panel's look, from its cells. */
export function flatLook(
  cells: FlatCells,
  shape: LightPanelShape,
  colours: RoleColours,
  own?: Absorption,
): PanelLook {
  const grid = lightGrid(shape);
  const inlay = LIGHT_PRINT.inlayMm;
  const t = shape.thicknessMm;
  const hex = (role: LightRole) => linearRgb(colours[role] ?? ROLE_HEX[role]);
  return lookFrom(
    shape,
    (i) => {
      if (grid.inside[i]! < 0) return null;
      const role = LIGHT_ROLES[cells.role[i]! - 1];
      if (!role || role === 'WHITE')
        return { white: t, magenta: 0, gold: 0, black: 0 };
      return {
        white: t - inlay,
        magenta: role === 'MAGENTA' ? inlay : 0,
        gold: role === 'GOLD' ? inlay : 0,
        black: role === 'BLACK' ? inlay : 0,
      };
    },
    colours,
    own,
    (i, white) => {
      const role = LIGHT_ROLES[cells.role[i]! - 1];
      return role && role !== 'WHITE' ? hex(role) : white;
    },
  );
}

/**
 * The colour a part glows when lit, for a part of `thicknessMm` of this filament with the
 * panel's white behind it to `panelMm` (the product's own panel: its white glows warm, gold
 * amber, magenta deep pink, black stays black), relative to the plain white panel.
 */
export function glowColour(
  role: LightRole,
  thicknessMm: number,
  panelMm: number = DEFAULT_PANEL_SHAPE.thicknessMm,
  own?: Absorption,
): string {
  const tint = LED_TINT.map((v) => v ** (1 - LIGHT_PRINT.whiteBalance));
  const white = role === 'WHITE' ? panelMm : Math.max(0, panelMm - thicknessMm);
  const of = (ch: number) =>
    through(
      white,
      role === 'MAGENTA' ? thicknessMm : 0,
      role === 'GOLD' ? thicknessMm : 0,
      role === 'BLACK' ? thicknessMm : 0,
      own,
      ch,
    ) * tint[ch]!;
  const base = through(panelMm, 0, 0, 0, own, 0) * tint[0]!;
  const hex = [0, 1, 2]
    .map((ch) =>
      toSrgb(of(ch) / base)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
  return `#${hex}`;
}

/** What a panel is made of: filament by colour role (mm³) and its colour changes. */
export interface PanelMeasure {
  mode: LightMode;
  volumes: Partial<Record<LightRole, number>>;
  /** Filament changes while it prints (each layer starts with the colour the last ended on). */
  swaps: number;
}

/**
 * Colour changes of a photo panel: every layer holding a colour holds white and that one colour
 * (magenta layers, then gold layers), one change each, and one back to white after them.
 */
export function mapSwaps(
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
): number {
  if (mode !== 'BLENDED') return 0;
  let magenta = 0;
  let gold = 0;
  for (let i = 0; i < map.magenta.length; i++) {
    if (map.magenta[i]! > magenta) magenta = map.magenta[i]!;
    if (map.gold[i]! > gold) gold = map.gold[i]!;
  }
  return magenta + gold === 0 ? 0 : magenta + gold + 1;
}

/** A photo panel's measure (WHITE or BLENDED). */
export const mapMeasure = (
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
): PanelMeasure => ({
  mode,
  volumes: mapVolumes(map, mode),
  swaps: mapSwaps(map, mode),
});

/** The flat logo's inlay layers: the first layer, then 0.12 mm layers down to its depth. */
export const flatInlayLayers = (): number =>
  1 +
  Math.ceil(
    (LIGHT_PRINT.inlayMm - LIGHT_PRINT.firstLayerMm) / LIGHT_PRINT.flatLayerMm -
      1e-9,
  );

/** Settings of the time and grams estimate (named, as the print-lab measured them). */
const LIGHT_ESTIMATE = {
  /** Filament purged into the prime tower and the purge line at each change, grams. */
  purgeGramsPerSwap: 0.5,
  /** Time each change takes (cut, purge, prime), hours: 45 s. */
  hoursPerSwap: 0.0125,
} as const;

/** What a panel takes to print: grams by role (purge included), total grams and hours. */
export interface PanelEstimate {
  filaments: { role: LightRole; grams: number }[];
  grams: number;
  printHours: number;
  swaps: number;
}

const roundUp = (x: number, places: number) => {
  const f = 10 ** places;
  return Math.ceil(x * f - 1e-9) / f;
};

/**
 * An estimate of a panel's print: solid filament at PLA's density, `gramsPerHour` for its
 * time (photo panels print slowly at 0.08 mm layers, logo panels faster), and each colour
 * change's purge and time. Purges go half to white, half to the colours (by their share).
 * Grams to 0.1 g and hours to 0.01 h, rounded up as the site's estimates are.
 */
export function panelEstimate(
  measure: PanelMeasure,
  gramsPerHour: number,
): PanelEstimate {
  const solid = LIGHT_ROLES.map((role) => ({
    role,
    grams: ((measure.volumes[role] ?? 0) / 1000) * LIGHT_PRINT.density,
  })).filter((f) => f.grams > 0);
  const solidGrams = solid.reduce((s, f) => s + f.grams, 0);
  const purge = measure.swaps * LIGHT_ESTIMATE.purgeGramsPerSwap;
  const coloured = solid.filter((f) => f.role !== 'WHITE');
  const colouredGrams = coloured.reduce((s, f) => s + f.grams, 0);
  const filaments = solid.map((f) => {
    const share =
      purge === 0
        ? 0
        : f.role === 'WHITE'
          ? coloured.length > 0
            ? purge / 2
            : purge
          : colouredGrams > 0
            ? (purge / 2) * (f.grams / colouredGrams)
            : 0;
    return { role: f.role, grams: roundUp(f.grams + share, 1) };
  });
  return {
    filaments,
    grams: roundUp(solidGrams + purge, 1),
    printHours: roundUp(
      (gramsPerHour > 0 ? solidGrams / gramsPerHour : 0) +
        measure.swaps * LIGHT_ESTIMATE.hoursPerSwap,
      2,
    ),
    swaps: measure.swaps,
  };
}
