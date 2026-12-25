import { zipTextFiles } from '../common/zip-writer.js';
import {
  isSlicingResult,
  isTextPart,
  type Recolour,
  sameHex,
  withColours,
} from './print-ready.js';
import { piecesOf, withPicked } from './model-pieces.js';
import { withReels } from './filament-settings.js';
import { threeMfEntries } from './three-mf.js';

const PROJECT = 'Metadata/project_settings.config';
const OBJECTS = 'Metadata/model_settings.config';
/** A triangle painted whole in one filament, and how the slicer writes filament n for it. */
const PAINT = / paint_color="(4|8|[0-9A-E]C)"/g;
const paintOf = (n: number) =>
  n < 3 ? (n * 4).toString() : `${(n - 3).toString(16).toUpperCase()}C`;
const PAINTS = new Map(
  Array.from({ length: 17 }, (_, i) => [paintOf(i + 1), i + 1]),
);
/** A triangle painted in pieces (the slicer's brush): its filaments can't be read off. */
const BRUSHED = / paint_color="(?!(?:4|8|[0-9A-E]C)")/;
/** The settings of an object or a part that name a filament (0: the part's own). */
const EXTRUDER =
  /(<metadata key="(?:extruder|(?:wall|sparse_infill|solid_infill|support|support_interface)_filament)" value=")(\d+)(")/g;

/**
 * A slicer project in the colours an order asks for: each filament takes the chosen colour, and
 * parts that came out alike print from one filament (two reels of one colour would be a swap
 * for nothing, and more reels than the printer holds). A reel of another kind (silk) brings its
 * own temperatures and speeds (`withReels`); plates and the other settings stay as they are;
 * the old slicing is left out: open it, slice, print. Of a model in swappable pieces only the
 * `picked` ones stay (choice name -> value). Null when it isn't a slicer project.
 */
export function recoloured(
  project: Uint8Array,
  recolours: readonly Recolour[],
  picked: Readonly<Record<string, string>> = {},
): Uint8Array | null {
  const entries = threeMfEntries(project);
  const read = (path: string) => entries.get(path)?.read().toString('utf8');
  const saved = read(PROJECT);
  const objects = read(OBJECTS);
  if (saved === undefined || objects === undefined) return null;
  const settings = withReels(saved, recolours);
  const filaments = filamentsOf(settings);
  if (!filaments) return null;
  const colours = filaments.colours.map(
    (c) => recolours.find((r) => sameHex(r.from, c))?.to ?? c,
  );
  const all: { name: string; text: string }[] = [];
  // Painted triangles name their filaments in the meshes. Painted by hand, in pieces of
  // triangles, the project keeps all its filaments apart.
  let brushed = false;
  for (const [path] of entries) {
    if (isSlicingResult(path) || !isTextPart(path)) continue;
    const text = read(path)!;
    if (path.endsWith('.model')) brushed ||= BRUSHED.test(text);
    all.push({ name: path, text });
  }
  const files = withPicked(all, piecesOf(entries), picked);
  const slots = alike(colours, filaments);
  const same = brushed || slots.every((s, i) => s === i + 1);
  return zipTextFiles(
    files.map((f) => {
      if (f.name === PROJECT)
        return { name: f.name, text: withColours(settings, colours) };
      if (same) return f;
      if (f.name.endsWith('.model'))
        return {
          name: f.name,
          text: f.text.replace(PAINT, (all, code: string) => {
            const to = slots[PAINTS.get(code)! - 1];
            return to === undefined ? all : ` paint_color="${paintOf(to)}"`;
          }),
        };
      if (f.name === OBJECTS)
        return {
          name: f.name,
          text: f.text.replace(
            EXTRUDER,
            (_, open: string, n: string, close: string) =>
              `${open}${slots[Number(n) - 1] ?? n}${close}`,
          ),
        };
      return f;
    }),
  );
}

/** A project's filaments: their colours, each one's preset (only alike ones merge) and nozzle. */
interface Filaments {
  colours: string[];
  presets: string[];
  /** 1 = the main nozzle, 2 = the second one (one reel beside it). */
  nozzles: string[];
}

function filamentsOf(json: string): Filaments | null {
  let settings: Record<string, unknown>;
  try {
    settings = JSON.parse(json) as Record<string, unknown>;
  } catch {
    return null;
  }
  const list = (key: string) =>
    Array.isArray(settings[key]) ? settings[key].map(String) : [];
  const colours = list('filament_colour');
  if (colours.length === 0) return null;
  const types = list('filament_type');
  const names = list('filament_settings_id');
  return {
    colours,
    presets: colours.map((_, i) => `${types[i] ?? ''}\u0000${names[i] ?? ''}`),
    nozzles: list('filament_map'),
  };
}

/**
 * For each filament (0-based), the one that prints its colour and preset (1-based): the one on
 * the second nozzle when there is one (its reel is loaded there anyway, which leaves the main
 * nozzle's reels to the other colours), else the first.
 */
const alike = (
  colours: readonly string[],
  { presets, nozzles }: Filaments,
): number[] =>
  colours.map((c, i) => {
    const same = colours.flatMap((other, j) =>
      sameHex(other, c) && presets[j] === presets[i] ? [j] : [],
    );
    return (same.find((j) => nozzles[j] === '2') ?? same[0]!) + 1;
  });
