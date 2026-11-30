import {
  type Contour,
  type Point,
  pointInPolygon,
  type Region,
} from './outline.js';

/** Whether a point is in one of the regions (and in none of its holes). */
export const inside = (p: Point, regions: readonly Region[]): boolean =>
  regions.some(
    (r) =>
      pointInPolygon(p, r.outer) && !r.holes.some((h) => pointInPolygon(p, h)),
  );

/**
 * The point itself when it is in the regions, else the closest point of their edges: where a
 * thing dragged past its place's edge stays. Null without regions.
 */
export function nearestIn(p: Point, regions: readonly Region[]): Point | null {
  if (inside(p, regions)) return p;
  let best: Point | null = null;
  let bestD = Infinity;
  const along = (c: Contour) => {
    for (let i = 0; i < c.length; i++) {
      const [ax, ay] = c[i]!;
      const [bx, by] = c[(i + 1) % c.length]!;
      const [dx, dy] = [bx - ax, by - ay];
      const len = dx * dx + dy * dy;
      const t = len
        ? Math.min(1, Math.max(0, ((p[0] - ax) * dx + (p[1] - ay) * dy) / len))
        : 0;
      const q: Point = [ax + dx * t, ay + dy * t];
      const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2;
      if (d < bestD) [best, bestD] = [q, d];
    }
  };
  for (const r of regions) for (const c of [r.outer, ...r.holes]) along(c);
  return best;
}

/**
 * Where a logo dragged to `p` goes: there, when it fits (`room`); to the nearest place it fits
 * when that is close (`half` its size: it slides along an edge); else there all the same when
 * a smaller one fits (`reach`: it is then made smaller); else the nearest place.
 */
export function draggedTo(
  p: Point,
  room: readonly Region[],
  reach: readonly Region[],
  half: number,
): Point | null {
  const q = nearestIn(p, room);
  if (q && Math.hypot(q[0] - p[0], q[1] - p[1]) <= half) return q;
  return inside(p, reach) ? p : (q ?? nearestIn(p, reach));
}
