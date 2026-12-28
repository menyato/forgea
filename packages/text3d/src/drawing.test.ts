import { describe, expect, it } from 'vitest';
import {
  BOARD_MOTIFS,
  buildSlots,
  DRAWING,
  drawingProblem,
  type DesignSlot,
  type DrawnMark,
  FontSet,
  withDrawing,
} from './index.js';
import { markGeometry } from './drawing.js';

/** Spots on a ball of `r` mm round 0, 0, 0, at these longitudes and latitudes (degrees). */
const onBall = (r: number, spots: readonly (readonly [number, number])[]) =>
  spots.flatMap(([lon, lat]) => {
    const [a, b] = [(lon * Math.PI) / 180, (lat * Math.PI) / 180];
    const out = [
      Math.cos(b) * Math.cos(a),
      Math.cos(b) * Math.sin(a),
      Math.sin(b),
    ];
    return [...out.map((v) => v * r), ...out].map((v) => Math.round(v * 100));
  });

/** Its signed volume, and whether every edge is met by one running the other way. */
function solid(mark: DrawnMark) {
  const p = markGeometry(mark).getAttribute('position').array;
  const key = (i: number) =>
    [0, 1, 2].map((k) => p[i * 3 + k]!.toFixed(4)).join();
  const edges = new Map<string, number>();
  let volume = 0;
  for (let i = 0; i < p.length / 3; i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => [
      ...p.slice((i + k) * 3, (i + k) * 3 + 3),
    ]) as [number[], number[], number[]];
    volume +=
      (a[0]! * (b[1]! * c[2]! - b[2]! * c[1]!) -
        a[1]! * (b[0]! * c[2]! - b[2]! * c[0]!) +
        a[2]! * (b[0]! * c[1]! - b[1]! * c[0]!)) /
      6;
    for (const [s, t] of [
      [i, i + 1],
      [i + 1, i + 2],
      [i + 2, i],
    ] as const) {
      const [k, back] = [`${key(s)}|${key(t)}`, `${key(t)}|${key(s)}`];
      if (edges.get(back)) edges.set(back, edges.get(back)! - 1);
      else edges.set(k, (edges.get(k) ?? 0) + 1);
    }
  }
  return { volume, open: [...edges.values()].filter((n) => n > 0).length, p };
}

const line = (points: number[], width = 2): DrawnMark => ({
  colour: 'red',
  width,
  points,
});

describe('a drawing on a model', () => {
  it('sweeps a line along a round surface as one closed solid', () => {
    const arc = Array.from({ length: 31 }, (_, i) => [i * 3, 20] as const);
    const { volume, open, p } = solid(line(onBall(15, arc)));
    expect(open).toBe(0);
    // About as long as the arc, 2 mm wide, 1.4 mm through.
    const long = 15 * Math.cos(Math.PI / 9) * (Math.PI / 2);
    expect(volume).toBeGreaterThan(long * 2 * 1.4 * 0.8);
    expect(volume).toBeLessThan((long + 2) * 2 * 1.4);
    // It stands out of the surface by its height, and no further.
    let far = 0;
    for (let i = 0; i < p.length; i += 3)
      far = Math.max(far, Math.hypot(p[i]!, p[i + 1]!, p[i + 2]!));
    expect(far - 15).toBeGreaterThan(DRAWING.heightMm - 0.05);
    expect(far - 15).toBeLessThan(DRAWING.heightMm + 0.1);
  });

  it('keeps every solid whole through sharp corners, tight curls and a dot', () => {
    const corner = onBall(15, [
      [0, 0],
      [10, 0],
      [20, 0],
      [12, 2],
      [4, 4],
    ]);
    const curl = onBall(
      15,
      Array.from({ length: 40 }, (_, i) => {
        const a = (i / 13) * Math.PI * 2;
        return [2 * Math.cos(a), 2 * Math.sin(a)] as const;
      }),
    );
    for (const mark of [
      line(corner, 4),
      line(curl, 3),
      line(onBall(15, [[0, 90]])),
    ]) {
      const { volume, open } = solid(mark);
      expect(open).toBe(0);
      expect(volume).toBeGreaterThan(0);
    }
  });

  it('stands a sticker on its spot, upright and turned', () => {
    const at = onBall(15, [
      [-90, 0],
      [-90, 20],
    ]);
    const { volume, p } = solid({ ...line(at, 8), motif: 'HEART' });
    expect(volume).toBeGreaterThan(20);
    const wide = (points: ArrayLike<number>, k: number) => {
      let [lo, hi] = [Infinity, -Infinity];
      for (let i = k; i < points.length; i += 3)
        [lo, hi] = [Math.min(lo, points[i]!), Math.max(hi, points[i]!)];
      return hi - lo;
    };
    const turned = solid({ ...line(at, 8), motif: 'HEART', turn: 90 }).p;
    expect(wide(turned, 0)).toBeCloseTo(wide(p, 2), 3);
  });

  it('bends a sticker with the surface under it', () => {
    const r = 10;
    const [width, side] = [10, DRAWING.reliefSide];
    const on = (i: number) => (i / (side - 1) - 0.5) * width;
    const relief = Array.from({ length: side * side }, (_, i) => {
      const [x, y] = [on(i % side), on(Math.floor(i / side))];
      return Math.round((Math.sqrt(r * r - x * x - y * y) - r) * 100);
    });
    const points = onBall(r, [
      [-90, 0],
      [-90, 20],
    ]);
    const mark = { ...line(points, width), motif: 'STAR' as const };
    const out = ({ p }: { p: ArrayLike<number> }) => {
      let far = 0;
      for (let i = 0; i < p.length; i += 3)
        far = Math.max(far, Math.hypot(p[i]!, p[i + 1]!, p[i + 2]!));
      return far - r;
    };
    expect(drawingProblem([{ ...mark, relief }])).toBeNull();
    expect(out(solid(mark))).toBeGreaterThan(1.5);
    expect(out(solid({ ...mark, relief }))).toBeLessThan(0.8);
    // One closed solid still, whichever sticker it is.
    for (const motif of BOARD_MOTIFS)
      expect(solid({ ...mark, motif, relief }).open).toBe(0);
  });

  it('is built with the text and logos, each line in its colour', async () => {
    const slots = withDrawing([
      {
        id: 'name',
        kind: 'TEXT',
        label: 'Name',
        editable: true,
        placement: { origin: [0, 0, 0], normal: [0, -1, 0], up: [0, 0, 1] },
        heightMm: 5,
        maxWidthMm: 30,
        depthMm: 1,
        colour: 'white',
      } satisfies DesignSlot,
    ]);
    const marks = [
      line(
        onBall(15, [
          [0, 0],
          [10, 0],
        ]),
      ),
      {
        ...line(
          onBall(15, [
            [40, 0],
            [40, 20],
          ]),
          6,
        ),
        colour: 'blue',
        motif: 'STAR',
      },
    ] as DrawnMark[];
    const built = buildSlots(
      await FontSet.load([]),
      slots,
      { drawing: { marks } },
      new Map(),
    );
    expect(built.map((b) => [b.slotId, b.colour])).toEqual([
      ['drawing', 'red'],
      ['drawing', 'blue'],
    ]);
  });

  it('has no place where customers change nothing', () => {
    const slot = { editable: true } as DesignSlot;
    expect(withDrawing([{ ...slot, editable: false }])).toHaveLength(1);
    expect(withDrawing([])).toHaveLength(0);
  });

  it('refuses what it can not print', () => {
    const ok = line(onBall(15, [[0, 0]]));
    expect(drawingProblem([ok])).toBeNull();
    for (const bad of [
      { ...ok, width: 40 },
      { ...ok, width: NaN },
      { ...ok, points: [1, 2, 3] },
      { ...ok, points: [1e9, 0, 0, 0, 0, 100] },
      { ...ok, points: [0.5, 0, 0, 0, 0, 100] },
      { ...ok, width: 8, motif: 'STAR' as const },
      { ...ok, relief: [1] },
    ])
      expect(drawingProblem([bad])).toMatch(/draw it again/);
    expect(
      drawingProblem([
        line(onBall(15, Array<[number, number]>(2001).fill([0, 0]))),
      ]),
    ).toMatch(/full/);
  });
});

describe('a drawing on a piece with inlaid writing', () => {
  /** A trophy: its foot's front inlaid (y 10, 100 × 30 mm), its board raised (y 86). */
  const front = (y: number, z: number, flush: boolean): DesignSlot => ({
    id: `slot-${y}`,
    kind: 'TEXT',
    label: 'Name',
    editable: true,
    placement: {
      origin: [50, y, z + 15],
      normal: [0, -1, 0],
      up: [0, 0, 1],
      face: [[0, y, z, 100, y, z, 100, y, z + 30, 0, y, z + 30]],
    },
    heightMm: 8,
    maxWidthMm: 80,
    depthMm: 1,
    colour: 'gold',
    ...(flush ? { relief: 'FLUSH' as const } : {}),
  });
  const places = withDrawing([
    front(10, 0, true),
    { ...front(10, 0, true), id: 'second' },
    front(86, 40, false),
  ]);
  const { faces } = places.at(-1)!;
  /** A line at this height, from x to x, on the face at y. */
  const across = (y: number, z: number, from: number, to: number) => {
    const points: number[] = [];
    for (let x = from; x <= to; x += 2)
      points.push(x * 100, y * 100, z * 100, 0, -100, 0);
    return points;
  };
  const drawnOn = async (mark: DrawnMark) => {
    const built = buildSlots(
      await FontSet.load([]),
      places.slice(-1),
      {
        drawing: { marks: [mark] },
      },
      new Map(),
    );
    const box = built[0]?.geometry;
    box?.computeBoundingBox();
    return { volume: built[0]?.volumeMm3 ?? 0, box: box?.boundingBox };
  };

  it('has each face once, as deep as its writing', () => {
    expect(faces?.map((f) => f.inlaidMm)).toEqual([1, undefined]);
  });

  it('inlays a line where the writing is inlaid, level with the face', async () => {
    const { volume, box } = await drawnOn(line(across(10, 15, 20, 60), 4));
    expect(box!.min.y).toBeCloseTo(9.99, 3);
    expect(box!.max.y).toBeCloseTo(11, 3);
    expect(volume).toBeGreaterThan(40 * 4);
    expect(volume).toBeLessThan(45 * 4 * 1.02);
  });

  it('raises it on the board', async () => {
    const { box } = await drawnOn(line(across(86, 55, 20, 60), 4));
    expect(box!.min.y).toBeCloseTo(86 - DRAWING.heightMm, 3);
    expect(box!.max.y).toBeCloseTo(86.4, 3);
  });

  it('cuts a sticker at the edge, upright and turned', async () => {
    const at = [9900, 1000, 1500, 0, -100, 0, 9900, 1000, 1800, 0, -100, 0];
    const heart = { ...line(at, 20), motif: 'HEART' as const };
    const { box, volume } = await drawnOn(heart);
    expect(box!.max.x).toBeLessThanOrEqual(100);
    expect(box!.min.x).toBeLessThan(92);
    expect(volume).toBeGreaterThan(0);
    // The point of a heart is below its middle; turned right round it is above.
    const middle = [5000, 1000, 1500, 0, -100, 0, 5000, 1000, 1800, 0, -100, 0];
    const whole = { ...heart, points: middle };
    const width = (turn: number, z: number) => {
      const p = markGeometry({ ...whole, turn }, faces).getAttribute(
        'position',
      );
      let far = 0;
      for (let i = 0; i < p.count; i++)
        if (
          Math.sign(p.getZ(i) - 15) === Math.sign(z) &&
          Math.abs(p.getZ(i) - 15) > 6
        )
          far = Math.max(far, Math.abs(p.getX(i) - 50));
      return far;
    };
    expect(width(0, 1)).toBeGreaterThan(width(0, -1));
    expect(width(180, 1)).toBeLessThan(width(180, -1));
  });

  it('refuses a mark anywhere else', async () => {
    const top = [5000, 5000, 7000, 0, 0, 100];
    const beside = across(10, 45, 20, 60);
    expect(drawingProblem([line(across(10, 15, 20, 60))], faces)).toBeNull();
    for (const points of [top, beside]) {
      expect(drawingProblem([line(points)], faces)).toMatch(/off the faces/);
      expect((await drawnOn(line(points))).volume).toBe(0);
    }
  });

  it('has no drawing when no face was recorded', () => {
    const { face: _face, ...bare } = front(10, 0, true).placement;
    void _face;
    expect(
      withDrawing([{ ...front(10, 0, true), placement: bare }]),
    ).toHaveLength(1);
  });
});
