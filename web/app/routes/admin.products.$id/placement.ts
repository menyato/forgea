import type { SlotPlacement } from '@forgea/text3d/design';

/**
 * Places on a product's model, as the dashboard sets them by clicking it (text and logos, a
 * light panel): millimetres in the model file's frame, Z up.
 */
export type Vec = [number, number, number];

export const round = (v: Vec): Vec =>
  v.map((n) => Math.round(n * 100) / 100) as Vec;

export const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const unit = (a: Vec): Vec => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** The place's own flat frame: `r` along the text, `u` up the letters, `n` out of the surface. */
export function frameOf(p: SlotPlacement) {
  const n = unit(p.normal);
  let u = p.up.map((v, i) => v - n[i]! * dot(p.up, n)) as Vec;
  if (Math.hypot(...u) < 1e-4) u = Math.abs(n[1]) < 0.9 ? [0, 1, 0] : [0, 0, 1];
  u = unit(u);
  return { r: unit(cross(u, n)), u, n };
}

/** The text's up turned by `degrees` about the face's normal (counter-clockwise as seen). */
export function turned(p: SlotPlacement, degrees = 90): SlotPlacement {
  const { u, n } = frameOf(p);
  const a = (degrees * Math.PI) / 180;
  const side = cross(n, u);
  return {
    ...p,
    up: round(u.map((v, i) => v * Math.cos(a) + side[i]! * Math.sin(a)) as Vec),
  };
}

/** Moved `dx` mm along the text and `dy` mm up it, on its own face (the face it keeps). */
export function moved(p: SlotPlacement, dx: number, dy: number): SlotPlacement {
  const { r, u } = frameOf(p);
  return {
    ...p,
    origin: round(p.origin.map((v, i) => v + r[i]! * dx + u[i]! * dy) as Vec),
  };
}

/** Up for a clicked face: the model's up, unless the face looks up or down (then its back). */
export const upFor = (normal: Vec): Vec =>
  Math.abs(normal[2]) > 0.8 ? [0, 1, 0] : [0, 0, 1];

/**
 * Where the middle of its face is from it, along the text (x) and up it (y), mm; null without
 * a recorded face. The middle of the face's box, as an owner centres by eye.
 */
export function faceCentre(p: SlotPlacement): { x: number; y: number } | null {
  const outer = p.face?.[0];
  if (!outer) return null;
  const { r, u } = frameOf(p);
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i + 2 < outer.length; i += 3) {
    const d: Vec = [
      outer[i]! - p.origin[0],
      outer[i + 1]! - p.origin[1],
      outer[i + 2]! - p.origin[2],
    ];
    xs.push(dot(d, r));
    ys.push(dot(d, u));
  }
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}
