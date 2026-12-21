/**
 * Flat logo panels: a logo inlaid at the panel's face in flat colours, 0.8 mm deep, white
 * behind. The logo is the customer's own (traced in their browser, read in the API's worker
 * into outlines, as own logos on other products are); here it is placed on the panel, each of
 * its colours given a filament, thin strokes the printer can't make dropped. No 3D library.
 */
import { difference, grown, intersection, union } from './clip.js';
import { type LogoShape, STRETCH_LIMITS } from './design.js';
import {
  type FlatCells,
  flatInlayLayers,
  insetLoop,
  LIGHT_PRINT,
  LIGHT_ROLES,
  type LightPanelShape,
  type LightRole,
  lightGrid,
  linearRgb,
  type PanelMeasure,
  type RoleColours,
} from './light.js';
import { boundsOf, mapRegions, type Region, signedArea } from './outline.js';

/** Where a flat logo sits on the panel: its centre (mm from the panel's, y up), height, widening. */
export interface FlatPlace {
  x: number;
  y: number;
  /** Height (mm). */
  size: number;
  /** How many times as wide as drawn (1: as drawn). */
  stretch?: number;
}

/** Said when nothing of a logo is left to inlay (all of it too thin, or white). */
export const FLAT_TOO_SMALL = 'Make the logo larger: it is too small to print';

/** Whether a flat panel has anything inlaid (else it is a plain white panel). */
export const hasInlays = (
  regions: Partial<Record<LightRole, Region[]>>,
): boolean =>
  LIGHT_ROLES.some((r) => r !== 'WHITE' && (regions[r]?.length ?? 0) > 0);

export const FLAT_PLACE_LIMITS = {
  sizeMm: { min: 10, max: 250 },
  // As text and logos stretch on other pieces.
  stretch: STRETCH_LIMITS,
} as const;

/**
 * A logo's drawing at a place (mm, y up), not yet cut to the panel: its outline, then each of
 * its inks (none for an outline-only logo). Null for a logo with no size.
 */
export function logoAt(
  logo: LogoShape,
  place: FlatPlace,
): { outline: Region[]; inks: Region[][] } | null {
  const b = boundsOf(logo.outline);
  if (!b) return null;
  const unit = b.maxY - b.minY;
  if (unit <= 0) return null;
  const k = place.size / unit;
  const stretch = place.stretch ?? 1;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const at = (r: readonly Region[]) =>
    mapRegions(r, ([x, y]) => [
      (x - cx) * k * stretch + place.x,
      (y - cy) * k + place.y,
    ]);
  return {
    outline: at(logo.outline),
    inks: (logo.inks ?? []).map((i) => at(i.regions)),
  };
}

/** The panel's area a logo may use: its edge moved in by the margin (mm, y up). */
export function logoArea(shape: LightPanelShape): Region[] {
  const loop = insetLoop(shape, LIGHT_PRINT.logoMarginMm, 1);
  return [{ outer: ccw(loop), holes: [] }];
}

/** The whole panel's outline (mm, y up). */
export function panelOutline(shape: LightPanelShape, step = 1): Region[] {
  return [{ outer: ccw(insetLoop(shape, 0, step)), holes: [] }];
}

const ccw = (loop: [number, number][]) =>
  signedArea(loop) < 0 ? [...loop].reverse() : loop;

/** The filament nearest a colour, among those the panel offers (white never for an outline-only logo). */
function nearestRole(
  hex: string,
  colours: RoleColours,
  roles: readonly LightRole[],
): LightRole {
  const [r, g, b] = linearRgb(hex);
  let best: LightRole = roles[0] ?? 'BLACK';
  let bestD = Infinity;
  for (const role of roles) {
    const offered = colours[role];
    if (!offered) continue;
    const [r2, g2, b2] = linearRgb(offered);
    // Compared as seen (gamma), red and blue weighted as the eye does.
    const d =
      2 * (r ** 0.45 - r2 ** 0.45) ** 2 +
      4 * (g ** 0.45 - g2 ** 0.45) ** 2 +
      3 * (b ** 0.45 - b2 ** 0.45) ** 2;
    if (d < bestD) {
      bestD = d;
      best = role;
    }
  }
  return best;
}

/** The filaments a logo's colours start as: each its nearest (a one-colour logo: the darkest offered). */
export function startingRoles(
  logo: LogoShape,
  colours: RoleColours,
): LightRole[] {
  const offered = LIGHT_ROLES.filter((r) => colours[r]);
  if (logo.inks && logo.inks.length > 0)
    return logo.inks.map((i) => nearestRole(i.hex, colours, offered));
  const dark =
    offered.find((r) => r === 'BLACK') ??
    offered.find((r) => r !== 'WHITE') ??
    'WHITE';
  return [dark];
}

/** The logo's starting place: centred, as large as fits the logo area (most of the panel's height). */
export function startingPlace(
  logo: LogoShape,
  shape: LightPanelShape,
): FlatPlace {
  const b = boundsOf(logo.outline);
  const w = b ? b.maxX - b.minX : 1;
  const h = b ? b.maxY - b.minY : 1;
  const area = logoArea(shape);
  // The largest height whose box still fits inside the area, found by halving.
  let lo: number = FLAT_PLACE_LIMITS.sizeMm.min;
  let hi: number = Math.min(FLAT_PLACE_LIMITS.sizeMm.max, shape.heightMm);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const k = mid / h;
    const box: Region = {
      outer: [
        [(-w * k) / 2, (-h * k) / 2],
        [(w * k) / 2, (-h * k) / 2],
        [(w * k) / 2, (h * k) / 2],
        [(-w * k) / 2, (h * k) / 2],
      ],
      holes: [],
    };
    const out = difference([box], area);
    const left = out.reduce((n, r) => n + Math.abs(signedArea(r.outer)), 0);
    if (left < 1e-3) lo = mid;
    else hi = mid;
  }
  return { x: 0, y: 0, size: Math.round(lo * 10) / 10 };
}

/**
 * The logo on the panel by filament: each colour's regions (mm, y up, centred on the panel),
 * the first colour its outline less the others (painted over it), all inside the logo area,
 * strokes thinner than the printer's line dropped. White regions are left out (the panel is white).
 */
export function flatRegions(
  logo: LogoShape,
  roles: readonly LightRole[],
  place: FlatPlace,
  shape: LightPanelShape,
): Partial<Record<LightRole, Region[]>> {
  const drawn = logoAt(logo, place);
  if (!drawn) return {};
  const area = logoArea(shape);
  const half = LIGHT_PRINT.minStrokeMm / 2;
  const clean = (r: Region[]) =>
    grown(grown(intersection(r, area), -half), half);
  const inks = drawn.inks.length > 0 ? drawn.inks : null;
  const painted: { role: LightRole; regions: Region[] }[] = [];
  if (!inks) {
    painted.push({ role: roles[0] ?? 'BLACK', regions: drawn.outline });
  } else {
    const others = union(inks.slice(1).flat());
    painted.push({
      role: roles[0] ?? 'BLACK',
      regions: others.length
        ? difference(drawn.outline, others)
        : drawn.outline,
    });
    inks.slice(1).forEach((own, n) => {
      // Later colours are painted over earlier ones.
      const over = union(inks.slice(n + 2).flat());
      painted.push({
        role: roles[n + 1] ?? roles[0] ?? 'BLACK',
        regions: over.length ? difference(own, over) : own,
      });
    });
  }
  const byRole: Partial<Record<LightRole, Region[]>> = {};
  for (const p of painted) {
    if (p.role === 'WHITE') continue;
    byRole[p.role] = [...(byRole[p.role] ?? []), ...p.regions];
  }
  for (const role of Object.keys(byRole) as LightRole[]) {
    const r = clean(union(byRole[role]!));
    if (r.length) byRole[role] = r;
    else delete byRole[role];
  }
  return byRole;
}

/** Area (mm²) of regions. */
function areaOf(regions: readonly Region[]): number {
  return regions.reduce(
    (n, r) =>
      n +
      Math.abs(signedArea(r.outer)) -
      r.holes.reduce((m, h) => m + Math.abs(signedArea(h)), 0),
    0,
  );
}

/** A flat logo panel's measure: its volumes, and the colour changes in its inlay layers. */
export function flatMeasure(
  regions: Partial<Record<LightRole, Region[]>>,
  shape: LightPanelShape,
): PanelMeasure {
  const inlays = LIGHT_ROLES.filter(
    (r) => r !== 'WHITE' && (regions[r]?.length ?? 0) > 0,
  ).length;
  return {
    mode: 'FLAT',
    volumes: flatVolumes(regions, shape),
    // Each inlay layer holds white and every inlay colour, in alternating order.
    swaps: inlays === 0 ? 0 : flatInlayLayers() * inlays,
  };
}

/** A flat logo panel's filament volumes (mm³) by role. */
export function flatVolumes(
  regions: Partial<Record<LightRole, Region[]>>,
  shape: LightPanelShape,
): Partial<Record<LightRole, number>> {
  const plate = areaOf(panelOutline(shape)) * shape.thicknessMm;
  const out: Partial<Record<LightRole, number>> = {};
  let inlays = 0;
  for (const role of LIGHT_ROLES) {
    const r = regions[role];
    if (!r || role === 'WHITE') continue;
    const v = areaOf(r) * LIGHT_PRINT.inlayMm;
    out[role] = v;
    inlays += v;
  }
  out.WHITE = plate - inlays;
  return out;
}

/**
 * Which filament each cell's face shows (0 white, else 1 + its index in `LIGHT_ROLES`), filled
 * row by row from the regions' edges (even-odd), for the panel's look.
 */
export function flatCells(
  regions: Partial<Record<LightRole, Region[]>>,
  shape: LightPanelShape,
): FlatCells {
  const grid = lightGrid(shape);
  const { cols, rows } = grid;
  const role = new Uint8Array(cols * rows);
  const cell = LIGHT_PRINT.cellMm;
  LIGHT_ROLES.forEach((name, index) => {
    const list = regions[name];
    if (!list || name === 'WHITE') return;
    const edges: [number, number, number, number][] = [];
    for (const r of list)
      for (const loop of [r.outer, ...r.holes])
        for (let i = 0; i < loop.length; i++) {
          const p = loop[i]!;
          const q = loop[(i + 1) % loop.length]!;
          if (p[1] !== q[1]) edges.push([p[0], p[1], q[0], q[1]]);
        }
    const xs: number[] = [];
    for (let r = 0; r < rows; r++) {
      const y = shape.heightMm / 2 - (r + 0.5) * cell;
      xs.length = 0;
      for (const [x1, y1, x2, y2] of edges)
        if ((y1 <= y && y < y2) || (y2 <= y && y < y1))
          xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const c0 = Math.max(
          0,
          Math.ceil((xs[k]! + shape.widthMm / 2) / cell - 0.5),
        );
        const c1 = Math.min(
          cols - 1,
          Math.floor((xs[k + 1]! + shape.widthMm / 2) / cell - 0.5),
        );
        for (let c = c0; c <= c1; c++) role[r * cols + c] = index + 1;
      }
    }
  });
  return { cols, rows, role };
}
