import { minkowskiSumD, type PathD, simplifyPathsD } from 'clipper2-ts';
import { clipperPaths, differenceOfPaths } from './clip.js';
import { nearestIn } from './nearest.js';
import type { Point, Region } from './outline.js';

/** Directions the shape's outer edge is taken in (a circle is 1 % wider than it is). */
const SIDES = 16;
/** Points of the place's edge closer than this to a straight line are left out, mm. */
const TOLERANCE_MM = 0.03;

/**
 * Where a shape's centre may be for all of it to stay inside `face`: the face less everything
 * the shape's outer edge (`SIDES` straight sides around it) would sweep along the face's own
 * edges and holes. `shape` is drawn around 0, 0. Empty: it fits nowhere at this size.
 */
export function roomFor(
  face: readonly Region[],
  shape: readonly Region[],
): Region[] {
  const edge = outerEdge(shape);
  if (edge.length < 3 || face.length === 0) return [];
  const paths = simplifyPathsD(clipperPaths(face), TOLERANCE_MM, true);
  // Turned round: what the centre must keep from an edge is the shape seen from that edge.
  const turned: PathD = edge.map(({ x, y }) => ({ x: -x, y: -y }));
  return differenceOfPaths(
    paths,
    paths.flatMap((path) => [
      ...minkowskiSumD(turned, path, true),
      // Its outline swept along the edge, and the whole of it at each corner: a shape bigger
      // than the face leaves no hole in its sweep to sit in.
      ...path.map((p) =>
        turned.map(({ x, y }) => ({ x: x + p.x, y: y + p.y })),
      ),
    ]),
  );
}

/** The straight-sided outline holding the shape: its furthest reach in each direction. */
function outerEdge(shape: readonly Region[]): PathD {
  const points = shape.flatMap((r) => r.outer);
  if (points.length === 0) return [];
  const reach = Array.from({ length: SIDES }, (_, i) => {
    const a = (i / SIDES) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    let far = -Infinity;
    for (const [x, y] of points) far = Math.max(far, x * c + y * s);
    return { c, s, far };
  });
  // Each corner: where two neighbouring sides meet.
  return reach.map((a, i) => {
    const b = reach[(i + 1) % SIDES]!;
    const det = a.c * b.s - a.s * b.c;
    return {
      x: (a.far * b.s - b.far * a.s) / det,
      y: (a.c * b.far - b.c * a.far) / det,
    };
  });
}

/** A shape kept inside a face: its scale, where its centre is, and where it may be dragged. */
export interface Kept {
  k: number;
  x: number;
  y: number;
  room: Region[];
}

/**
 * A shape (drawn around 0, 0 at scale 1) at scale `k` with its centre at `at`, kept inside the
 * face: smaller when that size fits nowhere, then moved to the nearest place it fits. Null
 * when it fits at no size.
 */
export function keptInside(
  face: readonly Region[],
  shape: readonly Region[],
  k: number,
  at: Point,
): Kept | null {
  const sized = (s: number) =>
    shape.map((r) => ({
      outer: r.outer.map(([x, y]): Point => [x * s, y * s]),
      holes: [],
    }));
  let room = roomFor(face, sized(k));
  if (room.length === 0) {
    let [lo, hi] = [0, k];
    for (let i = 0; i < 10; i++) {
      const mid = (lo + hi) / 2;
      const r = roomFor(face, sized(mid));
      if (r.length) [lo, room] = [mid, r];
      else hi = mid;
    }
    k = lo;
  }
  const p = nearestIn(at, room);
  return p && k > 0 ? { k, x: p[0], y: p[1], room } : null;
}
