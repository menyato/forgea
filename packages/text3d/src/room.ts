import { type PathD, simplifyPathsD } from 'clipper2-ts';
import { clipperPaths, differenceOfPaths } from './clip.js';
import { draggedTo, inside, nearestIn } from './nearest.js';
import type { Point, Region } from './outline.js';

/** Directions the shape's outer edge is taken in (a circle is 1 % wider than it is). */
const SIDES = 16;
/** Points of the place's edge closer than this to a straight line are left out, mm. */
const TOLERANCE_MM = 0.08;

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
  // What the shape sweeps along each of the face's edges: one convex outline an edge.
  return differenceOfPaths(
    paths,
    paths.flatMap((path) =>
      path.map((from, i) => swept(turned, from, path[(i + 1) % path.length]!)),
    ),
  );
}

/**
 * A convex, counter-clockwise outline moved from one point to another: what it covers on the
 * way, its back half where it starts and its front half where it ends.
 */
function swept(
  convex: PathD,
  from: { x: number; y: number },
  to: { x: number; y: number },
): PathD {
  // Furthest to the left and to the right of the way.
  const [nx, ny] = [from.y - to.y, to.x - from.x];
  let [left, right] = [0, 0];
  const across = convex.map((p) => p.x * nx + p.y * ny);
  across.forEach((v, i) => {
    if (v > across[left]!) left = i;
    if (v < across[right]!) right = i;
  });
  const out: PathD = [];
  const n = convex.length;
  const run = (a: number, b: number, at: { x: number; y: number }) => {
    for (let i = a; ; i = (i + 1) % n) {
      out.push({ x: convex[i]!.x + at.x, y: convex[i]!.y + at.y });
      if (i === b) break;
    }
  };
  if (left === right) run(0, n - 1, from);
  else {
    run(left, right, from);
    run(right, left, to);
  }
  return out;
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

/** The smallest a logo is made to fit where it was dragged: this share of the size asked… */
const SMALLEST = 0.3;
/** …and never under this, mm. */
const SMALLEST_MM = 5;

/** Half the larger side of a shape drawn around 0, 0. */
export function halfOf(shape: readonly Region[]): number {
  let half = 0;
  for (const r of shape)
    for (const [x, y] of r.outer)
      half = Math.max(half, Math.abs(x), Math.abs(y));
  return half;
}

/** Where a smaller one of a shape (drawn around 0, 0 at its size) may be. */
export function reachFor(
  face: readonly Region[],
  shape: readonly Region[],
): Region[] {
  return roomFor(face, scaled(shape, smallest(shape)));
}

const scaled = (shape: readonly Region[], s: number): Region[] =>
  shape.map((r) => ({
    outer: r.outer.map(([x, y]): Point => [x * s, y * s]),
    holes: [],
  }));

/** How many times its size a shape may shrink to fit. */
function smallest(shape: readonly Region[]): number {
  const size = 2 * halfOf(shape);
  return size > 0 ? Math.min(1, Math.max(SMALLEST, SMALLEST_MM / size)) : 1;
}

/**
 * A shape (drawn around 0, 0 at scale 1) at scale `k` with its centre at `at`, kept inside the
 * face: moved a little to fit (`draggedTo`), smaller where only a smaller one fits, and at no
 * size that fits nowhere. Null when none does.
 */
export function keptInside(
  face: readonly Region[],
  shape: readonly Region[],
  k: number,
  at: Point,
): Kept | null {
  const room = roomFor(face, scaled(shape, k));
  const asked = scaled(shape, k);
  const reach = reachFor(face, asked);
  const to = draggedTo(at, room, reach, halfOf(asked));
  // Fits there at its size.
  if (to && room.length && nearestIn(to, room)?.join() === to.join())
    return { k, x: to[0], y: to[1], room };
  // Smaller, there: the largest that fits.
  const least = k * smallest(asked);
  if (to && inside(to, reach)) {
    const found = largest(least, k, (s) => {
      const r = roomFor(face, scaled(shape, s));
      return inside(to, r) ? r : null;
    }) ?? { k: least, room: reach };
    return { ...found, x: to[0], y: to[1] };
  }
  // Nowhere near at any such size: the largest that fits anywhere, as close as it can be.
  const found = largest(0, k, (s) => {
    const r = roomFor(face, scaled(shape, s));
    return r.length ? r : null;
  });
  const p = found && nearestIn(at, found.room);
  return found && p ? { ...found, x: p[0], y: p[1] } : null;
}

/** The largest scale between the two with room, to a 250th. */
function largest(
  from: number,
  to: number,
  roomAt: (k: number) => Region[] | null,
): { k: number; room: Region[] } | null {
  let best: { k: number; room: Region[] } | null = null;
  let [lo, hi] = [from, to];
  for (let i = 0; i < 8; i++) {
    const k = (lo + hi) / 2;
    const room = roomAt(k);
    if (room) {
      best = { k, room };
      lo = k;
    } else hi = k;
  }
  return best;
}
