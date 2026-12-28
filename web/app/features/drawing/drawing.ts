import {
  type BoardMotif,
  DRAWING,
  type DrawnMark,
  nearestColour,
} from '@forgea/text3d/design';
import {
  isWorn,
  type ModelPieces,
  poseOf,
  type Wear,
  wornChoices,
} from '@forgea/types';

/**
 * What a customer draws on a model, as the page keeps it: on the model as its file has it, each
 * mark with the choices its piece belongs to. So a drawing turns with a figure's head and goes
 * away with the hair it was drawn on (and comes back with it); `marksNow` gives the marks as
 * they show and print.
 */
export interface Mark {
  /** The stroke it was made in: undone and erased together. */
  stroke: number;
  colour: string;
  width: number;
  motif?: BoardMotif;
  turn?: number;
  /** A sticker: how the surface lies under it (`DrawnMark.relief`). */
  relief?: number[] | undefined;
  /** x, y, z and the way out of the surface, spot after spot (mm, Z up). */
  spots: number[];
  wear: Wear | undefined;
}

export interface SpotOn {
  origin: readonly [number, number, number];
  normal: readonly [number, number, number];
  wear: Wear | undefined;
}

/** What the pointer does on the model. */
export type Tool = 'turn' | 'line' | 'sticker' | 'erase';

export interface Brush {
  colour: string;
  width: number;
  motif: BoardMotif;
  size: number;
  turn: number;
}

/** A line's spots are this far apart (mm): closer only adds jitter and weight. */
const STEP_MM = 0.6;
/** The pointer jumped (off the model and back, or fast across it): the line starts afresh. */
const JUMP_MM = 6;

const spotsIn = (marks: readonly Mark[]) =>
  marks.reduce((n, m) => n + m.spots.length / 6, 0);

/** How much of the drawing's room is used, 0 to 1. */
export const usedOf = (marks: readonly Mark[]): number =>
  Math.min(
    1,
    Math.max(
      marks.length / DRAWING.maxMarks,
      spotsIn(marks) / DRAWING.maxSpots,
    ),
  );

const sameWear = (a: Wear | undefined, b: Wear | undefined) =>
  JSON.stringify(a) === JSON.stringify(b);

/** The marks with the line of `stroke` drawn on to a spot; the same marks when it adds nothing. */
export function drawnTo(
  marks: readonly Mark[],
  stroke: number,
  { colour, width }: Pick<Brush, 'colour' | 'width'>,
  spot: SpotOn,
): readonly Mark[] {
  if (usedOf(marks) >= 1) return marks;
  const last = marks.at(-1);
  const fresh = (): Mark[] => [
    ...marks,
    {
      stroke,
      colour,
      width,
      spots: [...spot.origin, ...spot.normal],
      wear: spot.wear,
    },
  ];
  if (!last || last.stroke !== stroke) return fresh();
  const [x, y, z, nx, ny, nz] = last.spots.slice(-6) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const far = Math.hypot(
    spot.origin[0] - x,
    spot.origin[1] - y,
    spot.origin[2] - z,
  );
  if (far > JUMP_MM || !sameWear(last.wear, spot.wear)) return fresh();
  if (far < STEP_MM) return marks;
  // The model is made of flat facets: the way out is evened along the line.
  const out = [nx + spot.normal[0], ny + spot.normal[1], nz + spot.normal[2]];
  const long = Math.hypot(...out) || 1;
  return [
    ...marks.slice(0, -1),
    {
      ...last,
      spots: [...last.spots, ...spot.origin, ...out.map((v) => v / long)],
    },
  ];
}

/** The marks with a sticker put on a spot (moved there, while it is the same stroke). */
export function stuckOn(
  marks: readonly Mark[],
  stroke: number,
  { colour, motif, size, turn }: Brush,
  spot: SpotOn,
  relief?: number[],
): readonly Mark[] {
  const others = marks.filter((m) => m.stroke !== stroke);
  if (usedOf(others) >= 1) return marks;
  return [
    ...others,
    {
      stroke,
      colour,
      width: size,
      motif,
      turn,
      relief,
      // Up from its middle, along the surface: a tilted head tilts it.
      spots: [...spot.origin, ...spot.normal, ...upFrom(spot), ...spot.normal],
      wear: spot.wear,
    },
  ];
}

/** The steepest a sticker falls away (mm a mm): beyond, as over a chin's edge, it bridges. */
const STEEPEST = 1.5;

/**
 * The surface under a sticker as it is kept: on it or over it everywhere, never in it, and never
 * falling away more steeply than a sticker bends (nor off an edge, where nothing was felt).
 */
export function reliefOf(
  felt: readonly (number | null)[],
  size: number,
): number[] {
  const side = DRAWING.reliefSide;
  const step = size / (side - 1);
  const spots = felt.flatMap((v, i) =>
    v === null ? [] : [{ v, x: i % side, y: Math.floor(i / side) }],
  );
  return felt.map((_, i) => {
    const [x, y] = [i % side, Math.floor(i / side)];
    const out = Math.max(
      ...spots.map((s) => s.v - STEEPEST * step * Math.hypot(s.x - x, s.y - y)),
    );
    return Math.round(Math.min(Math.max(out, -size), size) * DRAWING.unit) || 0;
  });
}

const UP_MM = 3;

/** A spot up from another along its surface; behind it, where the surface itself looks up. */
function upFrom({ origin: [x, y, z], normal: [a, b, c] }: SpotOn): number[] {
  const up = Math.abs(c) < 0.99 ? [-c * a, -c * b, 1 - c * c] : [0, 1, 0];
  const long = Math.hypot(...up);
  const [u, v, w] = up.map((n) => (n / long) * UP_MM) as [
    number,
    number,
    number,
  ];
  return [x + u, y + v, z + w];
}

/** The marks without the stroke under a spot; the same marks when there is none. */
export function erasedAt(
  marks: readonly Mark[],
  spot: SpotOn,
): readonly Mark[] {
  let found: { stroke: number; far: number } | null = null;
  for (const m of marks) {
    const reach = m.width / 2 + 1;
    // A sticker's second spot only says which way is up.
    for (let i = 0; i < (m.motif ? 6 : m.spots.length); i += 6) {
      const far = Math.hypot(
        m.spots[i]! - spot.origin[0],
        m.spots[i + 1]! - spot.origin[1],
        m.spots[i + 2]! - spot.origin[2],
      );
      if (far <= reach && (!found || far <= found.far))
        found = { stroke: m.stroke, far };
    }
  }
  return found ? marks.filter((m) => m.stroke !== found.stroke) : marks;
}

/** Without the last stroke. */
export const undone = (marks: readonly Mark[]): readonly Mark[] => {
  const last = marks.at(-1)?.stroke;
  return marks.filter((m) => m.stroke !== last);
};

/**
 * The marks as they show and print with these pieces picked: those on a piece that is not worn
 * left out, the rest where the head's pose takes them. `colourOf` keeps to the print's colours.
 */
export function marksNow(
  marks: readonly Mark[],
  pieces: ModelPieces | null,
  picked: Readonly<Record<string, string>>,
  colourOf: (colour: string) => string = (c) => c,
): DrawnMark[] {
  const worn = pieces && wornChoices(pieces, picked);
  const pose = pieces && worn && poseOf(pieces.forms, worn);
  return marks
    .filter((m) => !worn || !m.wear || isWorn(m.wear, worn))
    .map(({ colour, width, motif, turn, relief, spots }) => ({
      colour: colourOf(colour),
      width,
      points: packed(pose ? moved(spots, pose) : spots),
      ...(motif
        ? {
            motif,
            ...(turn ? { turn } : {}),
            ...(relief ? { relief } : {}),
          }
        : {}),
    }));
}

/** Each spot moved by a pose, and the tip of its way out with it. */
function moved(
  spots: readonly number[],
  pose: (points: Float64Array) => void,
): number[] {
  const ends = new Float64Array(spots);
  for (let i = 0; i < ends.length; i += 6)
    for (let k = 0; k < 3; k++) ends[i + 3 + k]! += ends[i + k]!;
  pose(ends);
  const out: number[] = [];
  for (let i = 0; i < ends.length; i += 6) {
    const [x, y, z, a, b, c] = ends.subarray(i, i + 6) as unknown as number[];
    const n = [a! - x!, b! - y!, c! - z!];
    const long = Math.hypot(...n) || 1;
    out.push(x!, y!, z!, ...n.map((v) => v / long));
  }
  return out;
}

const packed = (spots: readonly number[]) =>
  // `|| 0`: no minus zero, which would read as another drawing.
  spots.map((v) => Math.round(v * DRAWING.unit) || 0);

/** The colour nearest to `id` among those the print has now (itself, when it is one). */
export function colourInPrint(
  colours: readonly { id: string; swatchHex: string | null }[],
  inPrint: ReadonlySet<string> | null,
): (id: string) => string {
  if (!inPrint) return (id) => id;
  const there = colours.filter((c) => inPrint.has(c.id));
  return (id) => {
    if (inPrint.has(id)) return id;
    const hex = colours.find((c) => c.id === id)?.swatchHex;
    return ((hex && nearestColour(hex, there)) || there[0])?.id ?? id;
  };
}
