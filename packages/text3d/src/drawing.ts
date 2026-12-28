import {
  BufferGeometry,
  Float32BufferAttribute,
  Matrix4,
  Vector3,
} from 'three';
import { intersection, stroked } from './clip.js';
import {
  DRAWING,
  type DrawingFace,
  type DrawnMark,
  faceDrawnOn,
} from './design.js';
import { faceRegions, slotFrame } from './face.js';
import { partGeometry } from './geometry.js';
import { motif } from './motifs.js';
import { boundsOf, mapRegions, type Point, type Region } from './outline.js';

/** Where a mark runs: a point on the surface and the way out of it. */
interface Spot {
  at: Vector3;
  out: Vector3;
}

/** How far a mark reaches into the surface, so the two print as one piece (mm). */
const EMBED_MM = 0.8;
/** A sticker is flat and a figure is round: its rim reaches deeper to meet the surface. */
const STICKER_EMBED_MM = 1.6;
/** Points closer than this say nothing about where the line goes (mm). */
const SAME_SPOT_MM = 0.1;
/** Round ends: how far round each of their cross-sections is, from the tip (degrees). */
const CAP = [80, 55, 28];

/**
 * One thing drawn on a model as a closed solid in the model file's frame (mm, Z up): a line
 * swept along the surface with round ends, or a sticker standing on it. With `faces` it lies on
 * the one it starts on, cut at its edge: empty when nothing of it is there. `lift`: this much
 * higher (mm), so that a view tells marks over each other apart.
 */
export function markGeometry(
  mark: DrawnMark,
  faces?: readonly DrawingFace[],
  lift = 0,
): BufferGeometry {
  const spots = spotsOf(mark.points);
  const first = spots[0];
  if (!first) return empty();
  if (faces) {
    const face = faceDrawnOn(mark.points, faces);
    return face ? onFace(mark, spots, face, lift) : empty();
  }
  if (mark.motif) return sticker(mark, spots);
  const positions: number[] = [];
  for (const run of runsOf(spots, mark.width / 2))
    sweep(run, mark.width / 2, positions);
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.computeVertexNormals();
  return g;
}

const empty = () =>
  new BufferGeometry().setAttribute(
    'position',
    new Float32BufferAttribute([], 3),
  );

/** How far a raised mark reaches into its face, and an inlaid one stands before it (mm). */
const FACE_EMBED_MM = 0.4;
const FLUSH_MM = 0.01;

function onFace(
  mark: DrawnMark,
  spots: readonly Spot[],
  { placement, inlaidMm }: DrawingFace,
  lift: number,
): BufferGeometry {
  const { origin, r, u, n } = slotFrame(placement);
  const flat = ({ at }: Spot): Point => {
    const d = at.clone().sub(origin);
    return [d.dot(r), d.dot(u)];
  };
  const regions = intersection(
    mark.motif
      ? stickerOn(mark, spots.map(flat))
      : stroked(spots.map(flat), mark.width),
    faceRegions(placement, placement.face) ?? [],
  );
  if (regions.length === 0) return empty();
  return partGeometry({
    colour: '',
    regions,
    z0: -(inlaidMm ?? FACE_EMBED_MM),
    z1: (inlaidMm === undefined ? DRAWING.heightMm : FLUSH_MM) + lift,
  }).applyMatrix4(new Matrix4().makeBasis(r, u, n).setPosition(origin));
}

/** A sticker's shape round its spot, its tip up, turned. */
function stickerOn(
  { motif: kind, width, turn = 0 }: DrawnMark,
  [spot, tip]: readonly Point[],
): Region[] {
  const [x, y] = spot!;
  const up = tip ? Math.atan2(tip[1] - y, tip[0] - x) - Math.PI / 2 : 0;
  const a = up + (turn * Math.PI) / 180;
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return mapRegions(centred(kind!, width), ([p, q]) => [
    x + p * c - q * s,
    y + p * s + q * c,
  ]);
}

/** A sticker's shape with its middle at 0, 0. */
function centred(kind: NonNullable<DrawnMark['motif']>, width: number) {
  const drawn = motif(kind, width);
  const b = boundsOf(drawn)!;
  const [cx, cy] = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2];
  return mapRegions(drawn, ([x, y]) => [x - cx, y - cy]);
}

function spotsOf(points: readonly number[]): Spot[] {
  const spots: Spot[] = [];
  for (let i = 0; i + 5 < points.length; i += 6) {
    const [x, y, z, nx, ny, nz] = points
      .slice(i, i + 6)
      .map((v) => v / DRAWING.unit) as [
      number,
      number,
      number,
      number,
      number,
      number,
    ];
    const at = new Vector3(x, y, z);
    const out = new Vector3(nx, ny, nz);
    if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
    const last = spots.at(-1);
    if (last && last.at.distanceTo(at) < SAME_SPOT_MM) continue;
    spots.push({ at, out: out.normalize() });
  }
  return spots;
}

/**
 * The line in runs that sweep cleanly: where it turns too tightly for its width its inner edge
 * would fold over itself, so it ends there and the next run starts, both round.
 */
function runsOf(spots: readonly Spot[], half: number): Spot[][] {
  const runs: Spot[][] = [[spots[0]!]];
  for (let i = 1; i < spots.length; i++) {
    const [a, b, c] = [spots[i - 1]!, spots[i]!, spots[i + 1]];
    runs.at(-1)!.push(b);
    if (!c) break;
    const into = b.at.clone().sub(a.at);
    const on = c.at.clone().sub(b.at);
    const step = Math.min(into.length(), on.length());
    const fold = half * Math.tan(into.angleTo(on) / 2);
    if (fold > step * 0.45) runs.push([b]);
  }
  return runs;
}

/** Across (in half widths) and out of the surface (mm): flat below, rounded on top. */
const PROFILE: readonly (readonly [number, number])[] = [
  [-1, -EMBED_MM],
  [1, -EMBED_MM],
  [1, DRAWING.heightMm * 0.4],
  [0.72, DRAWING.heightMm * 0.85],
  [0.3, DRAWING.heightMm],
  [-0.3, DRAWING.heightMm],
  [-0.72, DRAWING.heightMm * 0.85],
  [-1, DRAWING.heightMm * 0.4],
];

/** Sweeps the profile along a run and closes both ends round. */
function sweep(run: readonly Spot[], half: number, positions: number[]): void {
  const sections: Vector3[][] = [];
  const section = ({ at, out }: Spot, along: Vector3, ahead: number, k = 1) => {
    const right = along.clone().cross(out).normalize();
    const centre = at.clone().addScaledVector(along, ahead);
    sections.push(
      PROFILE.map(([x, z]) =>
        centre
          .clone()
          .addScaledVector(right, x * half * k)
          .addScaledVector(out, z),
      ),
    );
  };
  const ways = run.map((s, i) => way(run, i, s));
  const cap = (deg: number) => [
    half * Math.sin((deg * Math.PI) / 180),
    Math.cos((deg * Math.PI) / 180),
  ];
  for (const deg of CAP) {
    const [far, k] = cap(deg) as [number, number];
    section(run[0]!, ways[0]!, -far, k);
  }
  run.forEach((s, i) => section(s, ways[i]!, 0));
  for (const deg of [...CAP].reverse()) {
    const [far, k] = cap(deg) as [number, number];
    section(run.at(-1)!, ways.at(-1)!, far, k);
  }
  const tri = (a: Vector3, b: Vector3, c: Vector3) =>
    positions.push(...a.toArray(), ...b.toArray(), ...c.toArray());
  const n = PROFILE.length;
  for (let s = 1; s < sections.length; s++)
    for (let i = 0; i < n; i++) {
      const [p, q] = [sections[s - 1]!, sections[s]!];
      const j = (i + 1) % n;
      tri(p[i]!, q[j]!, p[j]!);
      tri(p[i]!, q[i]!, q[j]!);
    }
  const [start, end] = [sections[0]!, sections.at(-1)!];
  for (let i = 1; i < n - 1; i++) {
    tri(start[0]!, start[i]!, start[i + 1]!);
    tri(end[0]!, end[i + 1]!, end[i]!);
  }
}

/** Which way the line goes at a spot, along the surface; a dot goes any way. */
function way(run: readonly Spot[], i: number, { at, out }: Spot): Vector3 {
  const sum = new Vector3();
  if (run[i - 1])
    sum.add(
      at
        .clone()
        .sub(run[i - 1]!.at)
        .normalize(),
    );
  if (run[i + 1]) sum.add(run[i + 1]!.at.clone().sub(at).normalize());
  sum.addScaledVector(out, -sum.dot(out));
  if (sum.lengthSq() > 1e-6) return sum.normalize();
  const any = Math.abs(out.z) < 0.9 ? new Vector3(0, 0, 1) : new Vector3(1);
  return any.addScaledVector(out, -any.dot(out)).normalize();
}

/** A bent sticker's triangles are at most this share of its width: small enough to bend. */
const BENDS_EVERY = 0.12;

function sticker(
  { motif: kind, width, turn = 0, relief }: DrawnMark,
  [spot, tip]: readonly Spot[],
): BufferGeometry {
  const flat = partGeometry({
    colour: '',
    regions: centred(kind!, width),
    z0: -STICKER_EMBED_MM,
    z1: DRAWING.heightMm,
  });
  const g = relief ? finer(flat, width * BENDS_EVERY) : flat;
  if (relief) {
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++)
      p.setZ(
        i,
        p.getZ(i) + reliefAt(relief, p.getX(i) / width, p.getY(i) / width),
      );
    g.computeVertexNormals();
  }
  const { origin, r, u, n } = slotFrame({
    origin: spot!.at.toArray(),
    normal: spot!.out.toArray(),
    up: tip ? tip.at.clone().sub(spot!.at).toArray() : [0, 0, 1],
  });
  return g.applyMatrix4(
    new Matrix4()
      .makeBasis(r, u, n)
      .setPosition(origin)
      .multiply(new Matrix4().makeRotationZ((turn * Math.PI) / 180)),
  );
}

/**
 * The same solid in smaller triangles: every edge longer than `most` is halved, whichever
 * triangle it is met from, so neighbours still share theirs and the solid stays closed.
 */
function finer(g: BufferGeometry, most: number): BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const p = flat.getAttribute('position');
  const at = (i: number) => new Vector3().fromBufferAttribute(p, i);
  const out: number[] = [];
  const cut = (a: Vector3, b: Vector3, c: Vector3): void => {
    const [ab, bc, ca] = [
      a.distanceToSquared(b),
      b.distanceToSquared(c),
      c.distanceToSquared(a),
    ];
    const longest = Math.max(ab, bc, ca);
    if (longest <= most * most) {
      out.push(...a.toArray(), ...b.toArray(), ...c.toArray());
      return;
    }
    // Turned so that the longest edge is a to b.
    if (longest === bc) return halve(b, c, a);
    if (longest === ca) return halve(c, a, b);
    halve(a, b, c);
  };
  const halve = (a: Vector3, b: Vector3, c: Vector3) => {
    const m = a.clone().add(b).multiplyScalar(0.5);
    cut(a, m, c);
    cut(m, b, c);
  };
  for (let i = 0; i < p.count; i += 3) cut(at(i), at(i + 1), at(i + 2));
  return new BufferGeometry().setAttribute(
    'position',
    new Float32BufferAttribute(out, 3),
  );
}

/** How far out the surface is (mm) at x, y (-0.5 to 0.5 across the sticker), between its spots. */
function reliefAt(relief: readonly number[], x: number, y: number): number {
  const last = DRAWING.reliefSide - 1;
  const on = (v: number) => Math.min(Math.max((v + 0.5) * last, 0), last);
  const [u, v] = [on(x), on(y)];
  const [i, j] = [
    Math.min(Math.floor(u), last - 1),
    Math.min(Math.floor(v), last - 1),
  ];
  const at = (a: number, c: number) => relief[c * DRAWING.reliefSide + a]!;
  const [s, t] = [u - i, v - j];
  return (
    (at(i, j) * (1 - s) * (1 - t) +
      at(i + 1, j) * s * (1 - t) +
      at(i, j + 1) * (1 - s) * t +
      at(i + 1, j + 1) * s * t) /
    DRAWING.unit
  );
}
