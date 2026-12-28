import { DRAWING, drawingProblem } from '@forgea/text3d/design';
import type { ModelPieces } from '@forgea/types';
import { describe, expect, it } from 'vitest';
import {
  type Brush,
  colourInPrint,
  drawnTo,
  erasedAt,
  type Mark,
  marksNow,
  reliefOf,
  type SpotOn,
  stuckOn,
  undone,
  usedOf,
} from './drawing';

const brush: Brush = {
  colour: 'red',
  width: 1.6,
  motif: 'STAR',
  size: 8,
  turn: 15,
};
const at = (x: number, z = 50, wear?: SpotOn['wear']): SpotOn => ({
  origin: [x, -10, z],
  normal: [0, -1, 0],
  wear,
});
const line = (stroke: number, spots: SpotOn[], from: readonly Mark[] = []) =>
  spots.reduce((m, s) => drawnTo(m, stroke, brush, s), from);

const pieces: ModelPieces = {
  start: { Hair: 'Short', Pose: 'Straight' },
  choices: { Hair: ['Short', 'Curly'], Pose: ['Straight', 'Left'] },
  forms: {
    axis: [0, 0],
    pivot: 30,
    bend: [30, 40],
    choices: { Pose: { Left: { turn: 90 } } },
  },
};

describe('drawing on a model', () => {
  it('draws one line from the spots the pointer passes, not from each tremble', () => {
    const marks = line(1, [at(0), at(0.1), at(1), at(2)]);
    expect(marks).toHaveLength(1);
    expect(marks[0]!.spots).toHaveLength(3 * 6);
  });

  it('starts afresh where the pointer jumped or came onto another piece', () => {
    const hair = { Hair: ['Short'] };
    expect(line(1, [at(0), at(20)])).toHaveLength(2);
    expect(line(1, [at(0), at(1, 50, hair), at(2, 50, hair)])).toHaveLength(2);
  });

  it('undoes and erases a whole stroke, however many marks it is in', () => {
    const one = line(1, [at(0), at(20)]);
    const two = line(2, [at(40), at(41)], one);
    expect(undone(two)).toEqual(one);
    expect(erasedAt(two, at(20.5))).toEqual(two.slice(2));
    expect(erasedAt(two, at(30))).toBe(two);
  });

  it('moves a sticker while it is held, and keeps the last place', () => {
    const marks = stuckOn(stuckOn([], 1, brush, at(0)), 1, brush, at(5));
    expect(marks).toHaveLength(1);
    expect(marks[0]).toMatchObject({ width: 8, motif: 'STAR', turn: 15 });
    expect(marks[0]!.spots[0]).toBe(5);
  });

  it('bends a sticker with the surface, but bridges an edge', () => {
    const side = DRAWING.reliefSide;
    const across = (f: (x: number) => number | null) =>
      Array.from({ length: side * side }, (_, i) => f((i % side) - 3));
    const row = (felt: (number | null)[]) => reliefOf(felt, 6).slice(0, side);
    expect(row(across((x) => -x * x * 0.1))).toEqual([
      -90, -40, -10, 0, -10, -40, -90,
    ]);
    // Past an edge, a drop or nothing at all: down at its steepest, 1.5 mm a mm.
    for (const past of [-50, null])
      expect(row(across((x) => (x > 0 ? past : 0)))).toEqual([
        0, 0, 0, 0, -150, -300, -450,
      ]);
    // Never in the surface, however fast it rises.
    expect(row(across((x) => (x > 0 ? 3 : 0)))[4]).toBe(300);
  });

  it('goes away with the hair it is on, and comes back with it', () => {
    const marks = line(1, [at(0, 50, { Hair: ['Short'] })]);
    expect(marksNow(marks, pieces, { Hair: 'Curly' })).toEqual([]);
    expect(marksNow(marks, pieces, { Hair: 'Short' })).toHaveLength(1);
  });

  it('turns with the head', () => {
    const [mark] = marksNow(line(1, [at(0)]), pieces, { Pose: 'Left' });
    const [x, y, z, nx, ny] = mark!.points;
    expect([Math.abs(x!), Math.abs(y!), z]).toEqual([1000, 0, 5000]);
    // Still straight out of the face.
    expect([nx, ny]).toEqual([x! / 10, 0]);
  });

  it('gives marks the server takes, and stops when the drawing is full', () => {
    let marks: readonly Mark[] = [];
    for (let i = 0; i < DRAWING.maxSpots + 50; i++)
      marks = drawnTo(marks, 1, brush, at((i % 60) * 0.7, Math.floor(i / 60)));
    expect(usedOf(marks)).toBe(1);
    const now = marksNow(marks, null, {});
    expect(drawingProblem(now)).toBeNull();
    // It travels as JSON: within what the API reads (100 kB).
    expect(JSON.stringify(now).length).toBeLessThan(80_000);
  });

  it('keeps to the colours in the print', () => {
    const colours = [
      { id: 'red', swatchHex: '#ff0000' },
      { id: 'pink', swatchHex: '#ff8080' },
      { id: 'blue', swatchHex: '#0000ff' },
    ];
    const kept = colourInPrint(colours, new Set(['pink', 'blue']));
    expect(['red', 'blue'].map(kept)).toEqual(['pink', 'blue']);
    expect(colourInPrint(colours, null)('red')).toBe('red');
  });
});
