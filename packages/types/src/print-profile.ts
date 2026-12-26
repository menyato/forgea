import { isWorn, type Wear } from './model-pieces.js';

/**
 * What a multi-colour print takes in any of its shapes and colours, without slicing it. The piece
 * itself is a few grams: the rest is changing filament, so it depends on which colours meet in one
 * layer. The profile says at which heights each piece prints; the sum goes up the print layer by
 * layer, as the slicer does, and counts the changes. Written by the studio's Figurine Maker
 * (`figtool/takes.py`, the same sum: change both or neither), kept on the product.
 */
export interface PrintProfile {
  version: 1;
  /** Layers in the print. */
  layers: number;
  /** The file colour on the second nozzle: it changes without flushing. */
  right: string;
  /** The value each choice starts in: the shape the product's own grams and hours are for. */
  start: Record<string, string>;
  /** What a gram flushed, a change of filament and a change of nozzle take. */
  weights: Record<keyof PrintTake, FilamentChanges>;
  /** What a choice takes besides its changes (its plastic, its supports), by choice and value. */
  values: Record<string, Record<string, PrintTake>>;
  pieces: ProfilePiece[];
}

interface ProfilePiece {
  /** Its colour in the file. */
  hex: string;
  /** The layers it prints in: from, to, from, to… (`to` not included). */
  runs: number[];
  /** The choices it belongs to; none = always there. */
  wear?: Wear;
  /** The layers a value of another choice covers (hair under a hat), by choice and value. */
  less?: Record<string, Record<string, number[]>>;
}

export interface PrintTake {
  grams: number;
  hours: number;
}

interface FilamentChanges {
  /** Grams flushed out of the main nozzle. */
  flushed: number;
  /** Changes of filament on the main nozzle. */
  change: number;
  /** Changes from one nozzle to the other. */
  nozzle: number;
}

/** What a print is ordered in: the values picked, and the colour each of the file's prints in. */
export interface PrintedAs {
  picked: Readonly<Record<string, string>>;
  /** By file colour, both `#rrggbb`; a colour not named prints as it is. */
  colours: Readonly<Record<string, string>>;
  /** What is added to it (a name, a logo): the colour it prints in and its layers (`layersOf`). */
  added?: readonly { hex: string; runs: number[] }[];
}

/** The layers from one height to another (mm), as Figurine Maker's figures are sliced. */
export function layersOf(from: number, to: number): number[] {
  const at = (z: number) =>
    z <= FIRST_LAYER ? 0 : (z - FIRST_LAYER) / LAYER + 1;
  return [Math.floor(at(from)), Math.ceil(at(to))];
}

const GRAMS_PER_MM3 = 0.00124;
/** Layer heights, mm (`FIRST` and `LAYER` in figtool/takes.py). */
const FIRST_LAYER = 0.2;
const LAYER = 0.12;
/** From here up to the last change, both nozzles come to the prime tower in every layer. */
const PRIMED_FROM = 3;

/** How light a colour looks: 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const at = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return 0.2126 * at(1) + 0.7152 * at(3) + 0.0722 * at(5);
}

/** The purge from one filament to another, mm³: going lighter takes the most. */
export const purgeBetween = (from: string, to: string): number =>
  Math.round((140 + 520 * Math.max(0, luminance(to) - luminance(from))) / 10) *
  10;

/**
 * What a print takes more (or less) than the product's own: `as` against `start`, the starting
 * shape in the starting colours.
 */
export function profileExtra(
  profile: PrintProfile,
  as: PrintedAs,
  start: PrintedAs['colours'],
): PrintTake {
  const now = changes(profile, as);
  const before = changes(profile, { picked: {}, colours: start });
  const extra = (of: keyof PrintTake) => {
    const w = profile.weights[of];
    const own = Object.entries(profile.values).reduce(
      (n, [choice, values]) => n + (values[as.picked[choice] ?? '']?.[of] ?? 0),
      0,
    );
    return (
      own +
      w.flushed * (now.flushed - before.flushed) +
      w.change * (now.change - before.change) +
      w.nozzle * (now.nozzle - before.nozzle)
    );
  };
  return { grams: extra('grams'), hours: extra('hours') };
}

/** The changes a print makes from its first layer to its last. */
function changes(profile: PrintProfile, as: PrintedAs): FilamentChanges {
  const inColour = (hex: string) =>
    (as.colours[hex.toLowerCase()] ?? hex).toLowerCase();
  const right = inColour(profile.right);
  const layers = layerColours(profile, as.picked, inColour);
  for (const { hex, runs } of as.added ?? [])
    eachLayer(runs, layers.length, (i) => layers[i]!.add(hex.toLowerCase()));
  const last = lastChange(layers);
  const cheapest = new Map<string, Way>();
  let purged = 0;
  let change = 0;
  let nozzle = 0;
  /** What the main nozzle holds, and whether the second one printed last. */
  let loaded: string | null = null;
  let onRight: boolean | null = null;
  for (const [i, colours] of layers.entries()) {
    if (colours.size === 0) continue;
    const left = [...colours].filter((c) => c !== right).sort();
    const second = colours.has(right) || (i >= PRIMED_FROM && i <= last);
    if (left.length > 0) {
      const key: string = `${loaded}>${left.join()}`;
      const way: Way = cheapest.get(key) ?? cheapestWay(loaded, left);
      cheapest.set(key, way);
      purged += way.purged;
      change += way.changes;
      loaded = way.last;
    }
    if (left.length > 0 && second) {
      nozzle++;
      onRight = onRight === null ? null : !onRight;
    } else {
      if (onRight !== null && onRight !== second) nozzle++;
      onRight = second;
    }
  }
  return { flushed: purged * GRAMS_PER_MM3, change, nozzle };
}

/** The colours printed in each layer. */
function layerColours(
  { layers, start, pieces }: PrintProfile,
  picked: PrintedAs['picked'],
  inColour: (hex: string) => string,
): Set<string>[] {
  const worn = Object.fromEntries(
    Object.entries(start).map(([c, value]) => [c, picked[c] ?? value]),
  );
  const out = Array.from({ length: layers }, () => new Set<string>());
  for (const { hex, runs, wear, less } of pieces) {
    if (wear && !isWorn(wear, worn)) continue;
    const covered = Object.entries(less ?? {}).flatMap(([choice, values]) => {
      const gone = values[worn[choice] ?? ''];
      return gone ? [gone] : [];
    });
    const colour = inColour(hex);
    eachLayer(runs, layers, (i) => {
      if (!covered.some((gone) => within(gone, i))) out[i]!.add(colour);
    });
  }
  return out;
}

function eachLayer(
  runs: readonly number[],
  layers: number,
  each: (i: number) => void,
): void {
  for (let r = 0; r + 1 < runs.length; r += 2)
    for (let i = runs[r]!; i < Math.min(runs[r + 1]!, layers); i++) each(i);
}

const within = (runs: readonly number[], i: number): boolean =>
  runs.some((from, r) => r % 2 === 0 && i >= from && i < (runs[r + 1] ?? 0));

/** The last layer that isn't in the one colour of the layer below. */
function lastChange(layers: readonly ReadonlySet<string>[]): number {
  for (let i = layers.length - 1; i > 0; i--) {
    const here = layers[i]!;
    if (here.size === 0) continue;
    const [only] = here;
    const below = layers[i - 1]!;
    if (here.size > 1 || below.size !== 1 || !below.has(only!)) return i;
  }
  return 0;
}

interface Way {
  purged: number;
  changes: number;
  last: string;
}

/** The order of a layer's colours that flushes the least, from what the nozzle holds. */
function cheapestWay(loaded: string | null, colours: readonly string[]): Way {
  const ways: Way[] = [];
  const go = (
    from: string | null,
    rest: readonly string[],
    purged: number,
    count: number,
  ): void => {
    if (rest.length === 0) {
      ways.push({ purged, changes: count, last: from! });
      return;
    }
    for (const c of rest) {
      const changed = from !== null && from !== c;
      go(
        c,
        rest.filter((x) => x !== c),
        purged + (changed ? purgeBetween(from, c) : 0),
        count + (changed ? 1 : 0),
      );
    }
  };
  go(loaded, colours, 0, 0);
  return ways.reduce((a, b) =>
    b.purged < a.purged ||
    (b.purged === a.purged &&
      (b.changes < a.changes || (b.changes === a.changes && b.last < a.last)))
      ? b
      : a,
  );
}

const MOST_LAYERS = 5000;
const MOST_PIECES = 500;
const HEX = /^#[0-9a-f]{6}$/i;

/** Whether this is a profile the sum can trust: from an imported file, so every part is checked. */
export function isPrintProfile(v: unknown): v is PrintProfile {
  if (!isRecord(v) || v['version'] !== 1) return false;
  const { layers, right, start, weights, values, pieces } = v;
  return (
    Number.isInteger(layers) &&
    (layers as number) > 0 &&
    (layers as number) <= MOST_LAYERS &&
    isHex(right) &&
    everyValue(start, (x) => typeof x === 'string') &&
    isRecord(weights) &&
    isNumbers(weights['grams'], ['flushed', 'change', 'nozzle']) &&
    isNumbers(weights['hours'], ['flushed', 'change', 'nozzle']) &&
    everyValue(values, (c) =>
      everyValue(c, (t) => isNumbers(t, ['grams', 'hours'])),
    ) &&
    Array.isArray(pieces) &&
    pieces.length > 0 &&
    pieces.length <= MOST_PIECES &&
    pieces.every(
      (p) =>
        isRecord(p) &&
        isHex(p['hex']) &&
        isRuns(p['runs']) &&
        (p['wear'] === undefined ||
          everyValue(
            p['wear'],
            (x) => Array.isArray(x) && x.every((s) => typeof s === 'string'),
          )) &&
        (p['less'] === undefined ||
          everyValue(p['less'], (c) => everyValue(c, isRuns))),
    )
  );
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const everyValue = (v: unknown, ok: (x: unknown) => boolean): boolean =>
  isRecord(v) && Object.values(v).every(ok);
const isHex = (v: unknown): boolean => typeof v === 'string' && HEX.test(v);
const isNumbers = (v: unknown, keys: readonly string[]): boolean =>
  isRecord(v) && keys.every((k) => Number.isFinite(v[k]));
const isRuns = (v: unknown): boolean =>
  Array.isArray(v) &&
  v.length % 2 === 0 &&
  v.length <= MOST_LAYERS &&
  v.every((n) => Number.isInteger(n) && n >= 0 && n <= MOST_LAYERS);
