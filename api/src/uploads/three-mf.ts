import {
  formsMoved,
  isWorn,
  type ModelPieces,
  type Wear,
  wornChoices,
} from '@forgea/types';
import { piecesOf } from './model-pieces.js';
import { zipEntries, type ZipEntry } from './zip-reader.js';

/**
 * Reading a 3MF file: the model, its colours and, for Bambu Studio files, what the slicer
 * said it takes. Runs only in the 3D worker (model-worker.ts), never on the API's main thread.
 *
 * Understood: the 3MF core (meshes, components, build items, transforms, units, base
 * materials' display colours), the production extension (objects in other files of the
 * archive), and Bambu Studio / Orca / PrusaSlicer project data: filament slots and colours
 * (`Metadata/project_settings.config`), each object's and part's filament
 * (`Metadata/model_settings.config`), colours painted on the surface (`paint_color`,
 * `slic3rpe:mmu_segmentation`) and the sliced plates' time and grams per filament
 * (`Metadata/slice_info.config`). Modifiers, negative parts and support blockers are not part
 * of the printed piece and are left out. The G-code inside a sliced file is never read.
 */

/** What a 3MF says about the piece, for prices, stock and the dashboard. */
export interface ThreeMfInfo {
  /** Bounding box of the printed parts, millimetres (width, depth, height). */
  sizeMm: [number, number, number];
  triangles: number;
  /** One per filament the piece uses, in slot order. */
  colours: {
    /** The slicer's filament number, 1 and up. */
    slot: number;
    /** #RRGGBB. */
    hex: string;
    /** PLA, PETG…: the file's filament type, when it says. */
    type: string | null;
    /** The share of the solid printed in this colour (mm³); painted areas count as a shell. */
    volumeMm3: number;
    /** What the slicer said this filament takes (sliced files only). */
    grams: number | null;
  }[];
  /** The slicer's print time over all plates; null when the file was never sliced. */
  printSeconds: number | null;
  /** How the file was set up to print: what the slicer's settings and plates say. */
  setup: ThreeMfSetup;
}

/** A 3MF's print set-up, each field only when the file says it. */
interface ThreeMfSetup {
  /** Sliced plates in the file (0 when it was never sliced). */
  plates: number;
  /** A plate prints supports. */
  supports: boolean;
  /** A prime tower is printed (multi-colour purging). */
  primeTower: boolean;
  /** "Bambu Lab X2D". */
  printer: string | null;
  nozzleMm: number | null;
  layerHeightMm: number | null;
  /** "15%". */
  infill: string | null;
  /** The print profile's name ("0.08mm High Quality @BBL X2D"). */
  profile: string | null;
  /** The objects on its plates, by name (the first few). */
  objects: string[];
  plateList?: {
    name: string;
    grams: string;
    printHours: string;
    colours: { hex: string; grams: string }[];
  }[];
}

export interface ThreeMfModel {
  /** Triangles per filament (x, y, z per corner, millimetres, Z-up, as placed on the plate). */
  parts: {
    slot: number;
    hex: string;
    positions: Float32Array;
    /** The choices a swappable piece belongs to; empty = always there. */
    wear: Wear;
  }[];
  /** Its choices, when it is made of swappable pieces; `info` is then about the starting one. */
  pieces: ModelPieces | null;
  info: ThreeMfInfo;
}

/** Set-up text kept from a file: short, and only a few object names. */
const SETUP_TEXT_MAX = 80;
const SETUP_OBJECTS_MAX = 24;
/** A file's own words, as plain text the owner reads: no control characters or markup signs. */
const setupText = (value: string) =>
  value
    .replace(/[\u0000-\u001f\u007f<>]/g, '')
    .trim()
    .slice(0, SETUP_TEXT_MAX);

const LIMITS = {
  maxEntries: 10_000,
  // A model file is read as text: V8 strings stop a little past 500 MB.
  maxEntryBytes: 400 * 1024 * 1024,
  // Every file read from one 3MF, together.
  maxTotalBytes: 600 * 1024 * 1024,
};
/** A settings or metadata file: a few hundred kilobytes in a real project. */
const MAX_SETTINGS_BYTES = 16 * 1024 * 1024;
/** More than any printable model has. */
const MAX_TRIANGLES = 3_000_000;
/** How deep components may nest (a loop in a hostile file stops here). */
const MAX_DEPTH = 8;
/** When a file doesn't say: Bambu's default walls, and a line width of 0.42 mm. */
const DEFAULT_WALLS = 2;
const LINE_WIDTH_MM = 0.42;
const GREY = '#9a9a9a';

type Matrix = readonly number[]; // 12 numbers, 3MF order: m00 m01 m02 m10 … m30 m31 m32
const IDENTITY: Matrix = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

interface MeshObject {
  kind: 'mesh';
  vertices: Float64Array;
  /** v1 v2 v3 per triangle. */
  triangles: Uint32Array;
  /** A triangle's painted filament (0 = the part's own) and the painted share of it. */
  paint: Uint8Array | null;
  paintShare: Float32Array | null;
  /** Base-material colour per triangle, when the file uses them (index into the colours). */
  triangleColour: Int32Array | null;
}

interface ComponentsObject {
  kind: 'components';
  components: { path: string; objectId: string; transform: Matrix }[];
}

type ModelObject = (MeshObject | ComponentsObject) & {
  /** Slicer project data: other parts (modifiers…) are skipped. */
  colour: number | null;
};

/** A 3MF's model and what it says about printing it. Throws on a file it can't read. */
export function readThreeMf(data: Uint8Array): ThreeMfModel {
  const entries = new Map<string, ZipEntry>();
  for (const e of zipEntries(data, LIMITS)) {
    entries.set(normalisePath(e.name), e);
  }
  const rootPath = rootModelPath(entries);
  const settings = projectSettings(entries);
  const parts = modelSettings(entries);
  const sliced = sliceInfo(entries);
  const swappable = piecesOf(entries);
  const first = swappable && wornChoices(swappable);

  const files = new Map<string, ModelFile>();
  const file = (path: string): ModelFile => {
    let f = files.get(path);
    if (!f) {
      const entry = entries.get(path);
      if (!entry) throw new Error(`The 3MF names a missing file: ${path}`);
      f = parseModelFile(entry.read().toString('latin1'));
      files.set(path, f);
    }
    return f;
  };
  const root = file(rootPath);

  // The filament colours: the slicer's slots, then base-material colours found on the way.
  const slotHex = settings.colours.map(normaliseHex);
  const colourSlot = new Map<string, number>();
  const slotForHex = (hex: string): number => {
    let slot = colourSlot.get(hex);
    if (slot === undefined) {
      const known = slotHex.indexOf(hex);
      slot = known >= 0 ? known + 1 : slotHex.push(hex);
      colourSlot.set(hex, slot);
    }
    return slot;
  };

  // One mesh per filament and set of choices.
  const soups = new Map<
    string,
    { slot: number; wear: Wear; soup: Growing<Float32Array> }
  >();
  const volume = new Map<number, number>();
  const painted = new Map<number, number>();
  let triangles = 0;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const walls =
    (Number.isFinite(settings.walls) ? settings.walls : DEFAULT_WALLS) *
    LINE_WIDTH_MM;

  const addMesh = (
    from: ModelFile,
    mesh: MeshObject,
    transform: Matrix,
    slot: number,
    wear: Wear,
  ) => {
    // What the file says of itself is about the piece as it starts.
    const counts = !first || isWorn(wear, first);
    const wearKey = JSON.stringify(wear);
    const count = mesh.triangles.length / 3;
    triangles += count;
    if (triangles > MAX_TRIANGLES) {
      throw new Error(`More than ${MAX_TRIANGLES} triangles`);
    }
    const scale = from.unitMm;
    const point = (v: number): [number, number, number] => {
      const x = mesh.vertices[v * 3]! * scale;
      const y = mesh.vertices[v * 3 + 1]! * scale;
      const z = mesh.vertices[v * 3 + 2]! * scale;
      const t = transform;
      return [
        x * t[0]! + y * t[3]! + z * t[6]! + t[9]!,
        x * t[1]! + y * t[4]! + z * t[7]! + t[10]!,
        x * t[2]! + y * t[5]! + z * t[8]! + t[11]!,
      ];
    };
    const corners = new Float64Array(mesh.vertices.length);
    const used = new Uint8Array(mesh.vertices.length / 3);
    for (let i = 0; i < mesh.triangles.length; i++)
      used[mesh.triangles[i]!] = 1;
    for (let v = 0; v < used.length; v++) {
      if (!used[v]) continue;
      const p = point(v);
      corners.set(p, v * 3);
      if (!counts) continue;
      for (let a = 0; a < 3; a++) {
        if (p[a]! < min[a]!) min[a] = p[a]!;
        if (p[a]! > max[a]!) max[a] = p[a]!;
      }
    }
    let partVolume = 0;
    for (let t = 0; t < count; t++) {
      const [a, b, c] = [
        mesh.triangles[t * 3]!,
        mesh.triangles[t * 3 + 1]!,
        mesh.triangles[t * 3 + 2]!,
      ];
      const ax = corners[a * 3]!,
        ay = corners[a * 3 + 1]!,
        az = corners[a * 3 + 2]!;
      const bx = corners[b * 3]!,
        by = corners[b * 3 + 1]!,
        bz = corners[b * 3 + 2]!;
      const cx = corners[c * 3]!,
        cy = corners[c * 3 + 1]!,
        cz = corners[c * 3 + 2]!;
      partVolume +=
        (ax * (by * cz - bz * cy) -
          ay * (bx * cz - bz * cx) +
          az * (bx * cy - by * cx)) /
        6;
      let own = slot;
      const bm = mesh.triangleColour?.[t] ?? -1;
      if (bm >= 0) own = slotForHex(from.colours[bm] ?? GREY);
      const state = mesh.paint?.[t] ?? 0;
      const drawn = state > 0 ? state : own;
      if (counts && state > 0 && state !== own) {
        const ux = bx - ax,
          uy = by - ay,
          uz = bz - az;
        const vx = cx - ax,
          vy = cy - ay,
          vz = cz - az;
        const area =
          Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) /
          2;
        const share = mesh.paintShare?.[t] ?? 1;
        painted.set(state, (painted.get(state) ?? 0) + area * share * walls);
        painted.set(own, (painted.get(own) ?? 0) - area * share * walls);
      }
      const key = `${drawn} ${wearKey}`;
      let into = soups.get(key);
      if (!into)
        soups.set(
          key,
          (into = { slot: drawn, wear, soup: new Growing(Float32Array) }),
        );
      const { soup } = into;
      soup.add(ax).add(ay).add(az).add(bx).add(by).add(bz);
      soup.add(cx).add(cy).add(cz);
    }
    if (counts)
      volume.set(slot, (volume.get(slot) ?? 0) + Math.abs(partVolume));
  };

  const place = (
    from: ModelFile,
    id: string,
    transform: Matrix,
    slot: number,
    objectSettings: ObjectSettings | null,
    wear: Wear,
    depth: number,
  ) => {
    if (depth > MAX_DEPTH) throw new Error('The 3MF nests too deeply');
    const object = from.objects.get(id);
    if (!object) throw new Error(`The 3MF names a missing object: ${id}`);
    const own =
      object.colour !== null
        ? slotForHex(from.colours[object.colour] ?? GREY)
        : slot;
    if (object.kind === 'mesh') {
      addMesh(from, object, transform, own, wear);
      return;
    }
    for (const c of object.components) {
      const part = depth === 0 ? objectSettings?.parts.get(c.objectId) : null;
      if (part && part.subtype !== 'normal_part') continue;
      const next = c.path ? file(c.path) : from;
      place(
        next,
        c.objectId,
        multiply(c.transform, transform),
        part?.extruder ?? own,
        null,
        (depth === 0 && swappable?.wears.get(c.objectId)) || wear,
        depth + 1,
      );
    }
  };

  for (const item of root.build) {
    const object = parts.get(item.objectId) ?? null;
    if (object?.subtype && object.subtype !== 'normal_part') continue;
    if (item.printable === false) continue;
    place(
      root,
      item.objectId,
      item.transform,
      object?.extruder ?? 1,
      object,
      {},
      0,
    );
  }
  if (triangles === 0) throw new Error('The 3MF has no printable model');

  // Painted areas: a shell of the walls' thickness moves from the part's colour to the paint.
  for (const [slot, delta] of painted) {
    volume.set(slot, Math.max(0, (volume.get(slot) ?? 0) + delta));
  }
  const slots = [
    ...new Set([
      ...[...soups.values()].map((s) => s.slot),
      ...sliced.grams.keys(),
    ]),
  ].sort((a, b) => a - b);
  return {
    parts: [...soups.values()].map(({ slot, wear, soup }) => ({
      slot,
      hex: slotHex[slot - 1] ?? GREY,
      positions: soup.done(),
      wear,
    })),
    pieces: swappable && {
      start: swappable.start,
      choices: swappable.choices,
      // As placed on the plate, like the parts: a figure stands there upright.
      ...(swappable.forms && root.build[0]
        ? {
            forms: formsMoved(
              swappable.forms,
              root.build[0].transform.slice(9) as [number, number, number],
            ),
          }
        : {}),
    },
    info: {
      sizeMm: [0, 1, 2].map((a) => round(max[a]! - min[a]!, 2)) as [
        number,
        number,
        number,
      ],
      triangles,
      colours: slots.map((slot) => ({
        slot,
        hex: sliced.hex.get(slot) ?? slotHex[slot - 1] ?? GREY,
        type: sliced.type.get(slot) ?? settings.types[slot - 1] ?? null,
        volumeMm3: round(volume.get(slot) ?? 0, 1),
        grams: sliced.grams.has(slot)
          ? round(sliced.grams.get(slot)!, 2)
          : null,
      })),
      printSeconds: sliced.seconds,
      setup: {
        plates: sliced.plates,
        supports: sliced.supports,
        primeTower: settings.primeTower && slots.length > 1,
        printer: settings.printer,
        nozzleMm: settings.nozzleMm,
        layerHeightMm: settings.layerHeightMm,
        infill: settings.infill,
        profile: settings.profile,
        objects: sliced.objects,
        ...(sliced.plateList.length > 1
          ? {
              plateList: sliced.plateList.map((p) => ({
                name: p.name,
                grams: round(
                  p.colours.reduce((n, c) => n + c.grams, 0),
                  2,
                ).toFixed(2),
                printHours: (Math.ceil(p.seconds / 36) / 100).toFixed(2),
                colours: p.colours.map((c) => ({
                  hex: c.hex,
                  grams: c.grams.toFixed(2),
                })),
              })),
            }
          : {}),
      },
    },
  };
}

interface ModelFile {
  unitMm: number;
  objects: Map<string, ModelObject>;
  build: { objectId: string; transform: Matrix; printable: boolean }[];
  /** Base materials' display colours, by "<group id>:<index>" order of appearance. */
  colours: string[];
}

const UNITS: Record<string, number> = {
  micron: 0.001,
  millimeter: 1,
  centimeter: 10,
  inch: 25.4,
  foot: 304.8,
  meter: 1000,
};

/** One `.model` XML part of the archive, scanned as text (it can be hundreds of MB). */
function parseModelFile(xml: string): ModelFile {
  const modelTag = tagAt(xml, xml.indexOf('<model'));
  const unit = modelTag ? attributes(modelTag)['unit'] : undefined;
  const unitMm = UNITS[unit ?? 'millimeter'];
  if (unitMm === undefined) throw new Error(`Unknown 3MF unit: ${unit}`);

  // Base materials: <basematerials id> <base displaycolor/>…
  const colours: string[] = [];
  const groupStart = new Map<string, number>();
  for (let at = xml.indexOf('<basematerials'); at >= 0;) {
    const end = xml.indexOf('</basematerials>', at);
    const id = attributes(tagAt(xml, at) ?? '')['id'];
    if (id !== undefined) groupStart.set(id, colours.length);
    const block = xml.slice(at, end < 0 ? undefined : end);
    for (const m of block.matchAll(/<base\b[^>]*>/g)) {
      colours.push(normaliseHex(attributes(m[0])['displaycolor'] ?? GREY));
    }
    at = end < 0 ? -1 : xml.indexOf('<basematerials', end);
  }
  const colourIndex = (pid: string | undefined, index: string | undefined) => {
    if (pid === undefined) return null;
    const start = groupStart.get(pid);
    return start === undefined ? null : start + Number(index ?? 0);
  };

  const objects = new Map<string, ModelObject>();
  for (let at = findTag(xml, 'object', 0); at >= 0;) {
    const tag = tagAt(xml, at) ?? '';
    const a = attributes(tag);
    const end = tag.endsWith('/>')
      ? at + tag.length
      : xml.indexOf('</object>', at);
    if (end < 0) throw new Error('The 3MF model is cut short');
    const type = a['type'] ?? 'model';
    if (a['id'] && (type === 'model' || type === 'solidsupport')) {
      const colour = colourIndex(a['pid'], a['pindex']);
      const meshAt = findTag(xml, 'mesh', at);
      if (meshAt >= 0 && meshAt < end) {
        objects.set(a['id'], {
          ...parseMesh(xml, meshAt, end, colourIndex),
          colour,
        });
      } else {
        const components: ComponentsObject['components'] = [];
        for (let c = xml.indexOf('<component ', at); c >= 0 && c < end;) {
          const ct = tagAt(xml, c) ?? '';
          const ca = attributes(ct);
          if (ca['objectid']) {
            components.push({
              path: ca['p:path'] ? normalisePath(ca['p:path']) : '',
              objectId: ca['objectid'],
              transform: matrix(ca['transform']),
            });
          }
          c = xml.indexOf('<component ', c + ct.length);
        }
        objects.set(a['id'], { kind: 'components', components, colour });
      }
    }
    at = findTag(xml, 'object', end);
  }

  const build: ModelFile['build'] = [];
  const buildAt = findTag(xml, 'build', 0);
  for (let at = buildAt < 0 ? -1 : findTag(xml, 'item', buildAt); at >= 0;) {
    const tag = tagAt(xml, at) ?? '';
    const a = attributes(tag);
    if (a['objectid']) {
      build.push({
        objectId: a['objectid'],
        transform: matrix(a['transform']),
        printable: a['printable'] !== '0',
      });
    }
    at = findTag(xml, 'item', at + tag.length);
  }
  return { unitMm, objects, build, colours };
}

function parseMesh(
  xml: string,
  from: number,
  to: number,
  colourIndex: (
    pid: string | undefined,
    index: string | undefined,
  ) => number | null,
): MeshObject {
  const vertices = new Growing(Float64Array);
  const vEnd = Math.min(to, endOf(xml, '</vertices>', from, to));
  for (let at = findTag(xml, 'vertex', from); at >= 0 && at < vEnd;) {
    const close = xml.indexOf('>', at);
    const tag = xml.slice(at, close + 1);
    vertices.add(num(tag, 'x')).add(num(tag, 'y')).add(num(tag, 'z'));
    at = findTag(xml, 'vertex', close);
  }
  const count = vertices.length / 3;
  const tris = new Growing(Uint32Array);
  const paints = new Growing(Uint8Array);
  const shares = new Growing(Float32Array);
  const colours = new Growing(Int32Array);
  let anyPaint = false;
  let anyColour = false;
  for (let at = findTag(xml, 'triangle', vEnd); at >= 0 && at < to;) {
    const close = xml.indexOf('>', at);
    const tag = xml.slice(at, close + 1);
    const v1 = num(tag, 'v1');
    const v2 = num(tag, 'v2');
    const v3 = num(tag, 'v3');
    at = findTag(xml, 'triangle', close);
    if (!(
      v1 >= 0 &&
      v2 >= 0 &&
      v3 >= 0 &&
      v1 < count &&
      v2 < count &&
      v3 < count
    )) {
      throw new Error('A triangle names a missing vertex');
    }
    tris.add(v1).add(v2).add(v3);
    const code =
      attr(tag, 'paint_color') ?? attr(tag, 'slic3rpe:mmu_segmentation');
    if (code) {
      const [state, share] = paintState(code);
      paints.add(state);
      shares.add(share);
      anyPaint ||= state > 0;
    } else {
      paints.add(0);
      shares.add(0);
    }
    const pid = attr(tag, 'pid');
    const c = pid === undefined ? null : colourIndex(pid, attr(tag, 'p1'));
    colours.add(c ?? -1);
    anyColour ||= c !== null;
    if (tris.length / 3 > MAX_TRIANGLES) {
      throw new Error(`More than ${MAX_TRIANGLES} triangles`);
    }
  }
  return {
    kind: 'mesh',
    vertices: vertices.done(),
    triangles: tris.done(),
    paint: anyPaint ? paints.done() : null,
    paintShare: anyPaint ? shares.done() : null,
    triangleColour: anyColour ? colours.done() : null,
  };
}

/**
 * A painted triangle's filament and how much of it is painted that way. Slicers store the
 * paint as a tree of sub-triangles (hex nibbles, read from the end): each node is either split
 * (its low two bits: sides split) with its children following, or a leaf holding its state.
 * The triangle takes the filament covering most of it; its share counts for the grams.
 */
export function paintState(code: string): [state: number, share: number] {
  const nibbles: number[] = [];
  for (let i = code.length - 1; i >= 0; i--) {
    const n = parseInt(code[i]!, 16);
    if (Number.isNaN(n)) return [0, 0];
    nibbles.push(n);
  }
  let at = 0;
  const areas = new Map<number, number>();
  const visit = (share: number, depth: number): void => {
    if (at >= nibbles.length || depth > 32) return;
    const code = nibbles[at++]!;
    const sides = code & 0b11;
    if (sides === 0) {
      let state = code >> 2;
      if (state === 3) state = (nibbles[at++] ?? 0) + 3;
      areas.set(state, (areas.get(state) ?? 0) + share);
      return;
    }
    // One side split: two halves; two: a quarter and two of 3/8; three: four quarters.
    const children =
      sides === 1
        ? [0.5, 0.5]
        : sides === 2
          ? [0.25, 0.375, 0.375]
          : [0.25, 0.25, 0.25, 0.25];
    for (const c of children) visit(share * c, depth + 1);
  };
  visit(1, 0);
  let best = 0;
  let bestShare = -1;
  let paintedShare = 0;
  for (const [state, share] of areas) {
    if (state > 0) paintedShare += share;
    if (share > bestShare) [best, bestShare] = [state, share];
  }
  return [best, best > 0 ? paintedShare : 0];
}

interface ObjectSettings {
  extruder: number | null;
  subtype: string | null;
  parts: Map<string, { extruder: number | null; subtype: string }>;
}

/** Each object's and part's filament, from the slicer's project data (Bambu, Orca). */
function modelSettings(
  entries: Map<string, ZipEntry>,
): Map<string, ObjectSettings> {
  const result = new Map<string, ObjectSettings>();
  const entry =
    entries.get('Metadata/model_settings.config') ??
    entries.get('Metadata/Slic3r_PE_model.config');
  if (!entry || entry.size > MAX_SETTINGS_BYTES) return result;
  const xml = entry.read(MAX_SETTINGS_BYTES).toString('utf8');
  for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const id = attributes(`<o ${m[1]}>`)['id'];
    if (!id) continue;
    const body = m[2]!;
    const parts = new Map<
      string,
      { extruder: number | null; subtype: string }
    >();
    // <part …>…</part>, or <part …/> with nothing inside.
    const partTags = /<(part|volume)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
    for (const p of body.matchAll(partTags)) {
      const pa = attributes(`<p ${p[2]}>`);
      if (!pa['id']) continue;
      const inside = p[3] ?? '';
      const modifier = metadata(inside, 'modifier') === '1';
      parts.set(pa['id'], {
        extruder: positiveInt(metadata(inside, 'extruder')),
        subtype: pa['subtype'] ?? (modifier ? 'modifier_part' : 'normal_part'),
      });
    }
    const own = body.replace(partTags, '');
    result.set(id, {
      extruder: positiveInt(metadata(own, 'extruder')),
      subtype: null,
      parts,
    });
  }
  return result;
}

/** Filament slots, types and wall count from the slicer's settings (Bambu, Orca: JSON). */
function projectSettings(entries: Map<string, ZipEntry>): {
  colours: string[];
  types: string[];
  walls: number;
  primeTower: boolean;
  printer: string | null;
  nozzleMm: number | null;
  layerHeightMm: number | null;
  infill: string | null;
  profile: string | null;
} {
  const none = {
    colours: [],
    types: [],
    walls: NaN,
    primeTower: false,
    printer: null,
    nozzleMm: null,
    layerHeightMm: null,
    infill: null,
    profile: null,
  };
  const entry = entries.get('Metadata/project_settings.config');
  if (!entry || entry.size > MAX_SETTINGS_BYTES) return none;
  try {
    const json = JSON.parse(
      entry.read(MAX_SETTINGS_BYTES).toString('utf8'),
    ) as Record<string, unknown>;
    const list = (key: string) =>
      Array.isArray(json[key])
        ? (json[key] as unknown[]).map((v) => String(v))
        : [];
    // Settings are text the owner reads: short, printable, never trusted as anything else.
    const text = (key: string) => {
      const v = json[key];
      const one: unknown = Array.isArray(v) ? v[0] : v;
      const clean =
        typeof one === 'string' || typeof one === 'number'
          ? setupText(String(one))
          : '';
      return clean === '' ? null : clean;
    };
    const positive = (key: string) => {
      const n = Number(text(key));
      return Number.isFinite(n) && n > 0 && n < 100 ? round(n, 2) : null;
    };
    return {
      colours: list('filament_colour'),
      types: list('filament_type'),
      walls: Number(json['wall_loops']),
      primeTower: text('enable_prime_tower') === '1',
      printer: text('printer_model'),
      nozzleMm: positive('nozzle_diameter'),
      layerHeightMm: positive('layer_height'),
      infill: text('sparse_infill_density'),
      profile: text('print_settings_id'),
    };
  } catch {
    return none;
  }
}

/** One sliced plate: its objects' names, its time and its grams per colour. */
interface SlicedPlate {
  name: string;
  seconds: number;
  colours: { hex: string; grams: number }[];
}

/** A sliced file's plates: total time, and grams, colour and type per filament slot. */
function sliceInfo(entries: Map<string, ZipEntry>): {
  seconds: number | null;
  grams: Map<number, number>;
  hex: Map<number, string>;
  type: Map<number, string>;
  plates: number;
  supports: boolean;
  objects: string[];
  plateList: SlicedPlate[];
} {
  const plateList: SlicedPlate[] = [];
  const grams = new Map<number, number>();
  const hex = new Map<number, string>();
  const type = new Map<number, string>();
  const objects: string[] = [];
  const entry = entries.get('Metadata/slice_info.config');
  if (!entry || entry.size > 16 * 1024 * 1024) {
    return {
      seconds: null,
      grams,
      hex,
      type,
      plates: 0,
      supports: false,
      objects,
      plateList,
    };
  }
  const xml = entry.read(MAX_SETTINGS_BYTES).toString('utf8');
  let seconds: number | null = null;
  let plates = 0;
  let supports = false;
  for (const plate of xml.matchAll(/<plate\b[^>]*>([\s\S]*?)<\/plate>/g)) {
    plates += 1;
    const on: SlicedPlate = { name: '', seconds: 0, colours: [] };
    const names: string[] = [];
    if (metadata(plate[1]!, 'support_used') === 'true') supports = true;
    for (const o of plate[1]!.matchAll(/<object\b[^>]*>/g)) {
      const a = attributes(o[0]);
      const name = setupText(a['name'] ?? '');
      if (name && a['skipped'] !== 'true') {
        if (objects.length < SETUP_OBJECTS_MAX) objects.push(name);
        if (!names.includes(name)) names.push(name);
      }
    }
    const prediction = Number(metadata(plate[1]!, 'prediction'));
    if (Number.isFinite(prediction) && prediction > 0) {
      seconds = (seconds ?? 0) + prediction;
      on.seconds = prediction;
    }
    for (const f of plate[1]!.matchAll(/<filament\b[^>]*>/g)) {
      const a = attributes(f[0]);
      const slot = positiveInt(a['id']);
      const used = Number(a['used_g']);
      if (slot === null || !Number.isFinite(used) || used <= 0) continue;
      grams.set(slot, (grams.get(slot) ?? 0) + used);
      if (a['color']) hex.set(slot, normaliseHex(a['color']));
      if (a['type']) type.set(slot, a['type']);
      on.colours.push({
        hex: a['color'] ? normaliseHex(a['color']) : GREY,
        grams: used,
      });
    }
    on.name =
      names.length > 3
        ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more`
        : names.join(', ') || `Plate ${plates}`;
    if (on.seconds > 0 && on.colours.length > 0)
      plateList.push({ ...on, name: on.name.slice(0, 70) });
  }
  return { seconds, grams, hex, type, plates, supports, objects, plateList };
}

function rootModelPath(entries: Map<string, ZipEntry>): string {
  const rels = entries.get('_rels/.rels');
  if (rels && rels.size < 1024 * 1024) {
    const xml = rels.read(1024 * 1024).toString('utf8');
    for (const m of xml.matchAll(/<Relationship\b[^>]*>/g)) {
      const a = attributes(m[0]);
      if (a['Type']?.endsWith('/3dmodel') && a['Target']) {
        return normalisePath(a['Target']);
      }
    }
  }
  if (entries.has('3D/3dmodel.model')) return '3D/3dmodel.model';
  throw new Error('Not a 3MF file: no 3D model inside');
}

const normalisePath = (p: string) => p.replace(/\\/g, '/').replace(/^\/+/, '');

function normaliseHex(value: string): string {
  const m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(value.trim());
  return m ? `#${m[1]!.toLowerCase()}` : GREY;
}

/** Where the next `<name …>` tag starts (not `<names>`), or -1. */
function findTag(xml: string, name: string, from: number): number {
  const open = `<${name}`;
  for (
    let at = xml.indexOf(open, from);
    at >= 0;
    at = xml.indexOf(open, at + 1)
  ) {
    const next = xml.charCodeAt(at + open.length);
    // space, tab, newline, carriage return, '/' or '>'
    if (
      next === 32 ||
      next === 9 ||
      next === 10 ||
      next === 13 ||
      next === 47 ||
      next === 62
    ) {
      return at;
    }
  }
  return -1;
}

/** The tag starting at `at` (`<name …>`), or null. */
function tagAt(xml: string, at: number): string | null {
  if (at < 0) return null;
  const close = xml.indexOf('>', at);
  return close < 0 ? null : xml.slice(at, close + 1);
}

function endOf(
  xml: string,
  token: string,
  from: number,
  fallback: number,
): number {
  const at = xml.indexOf(token, from);
  return at < 0 ? fallback : at;
}

function attributes(tag: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const m of tag.matchAll(/([\w:.-]+)\s*=\s*"([^"]*)"/g)) {
    result[m[1]!] = decodeEntities(m[2]!);
  }
  return result;
}

/** One attribute of a short tag, without building them all (vertices and triangles). */
function attr(tag: string, name: string): string | undefined {
  const key = ` ${name}="`;
  const at = tag.indexOf(key);
  if (at < 0) return undefined;
  const end = tag.indexOf('"', at + key.length);
  return end < 0 ? undefined : tag.slice(at + key.length, end);
}

function num(tag: string, name: string): number {
  const v = attr(tag, name);
  const n = v === undefined ? NaN : Number(v);
  if (!Number.isFinite(n)) throw new Error(`A 3MF ${name} is not a number`);
  return n;
}

function metadata(xml: string, key: string): string | undefined {
  const m = new RegExp(`<metadata\\s+key="${key}"\\s+value="([^"]*)"`).exec(
    xml,
  );
  return m ? decodeEntities(m[1]!) : undefined;
}

function positiveInt(value: string | undefined): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 256 ? n : null;
}

function matrix(value: string | undefined): Matrix {
  if (!value) return IDENTITY;
  const n = value.trim().split(/\s+/).map(Number);
  return n.length === 12 && n.every(Number.isFinite) ? n : IDENTITY;
}

/** `first` then `second` (3MF matrices act on row vectors: p · first · second). */
function multiply(first: Matrix, second: Matrix): Matrix {
  const out: number[] = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      out.push(
        r < 3
          ? first[r * 3]! * second[c]! +
              first[r * 3 + 1]! * second[3 + c]! +
              first[r * 3 + 2]! * second[6 + c]!
          : first[9]! * second[c]! +
              first[10]! * second[3 + c]! +
              first[11]! * second[6 + c]! +
              second[9 + c]!,
      );
    }
  }
  return out;
}

function decodeEntities(s: string): string {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

const round = (n: number, places: number) => {
  const f = 10 ** places;
  return Math.round(n * f) / f;
};

type NumberArray =
  Float32Array | Float64Array | Uint32Array | Uint8Array | Int32Array;

/**
 * A typed array that grows as numbers are added (doubling): a model's millions of numbers
 * take 4 or 8 bytes each instead of a plain array's boxed values, which keeps big files well
 * inside the worker's memory.
 */
class Growing<A extends NumberArray> {
  length = 0;
  private data: A;

  constructor(private readonly Type: { new (length: number): A }) {
    this.data = new Type(1024);
  }

  add(value: number): this {
    if (this.length === this.data.length) {
      const bigger = new this.Type(this.data.length * 2);
      bigger.set(this.data);
      this.data = bigger;
    }
    this.data[this.length++] = value;
    return this;
  }

  /** The numbers added, in an array of exactly that length (the spare room is let go). */
  done(): A {
    return this.data.slice(0, this.length) as A;
  }
}

/** One printable object of a slicer project, as the print-ready merge (print-ready.ts) needs it. */
export interface ProjectObject {
  /** Its id in the root model (and in Metadata/model_settings.config). */
  id: string;
  /** Its name in the slicer ("base", "board"…), when the project names it. */
  name: string | null;
  /** Its build item's transform (object → plate), 3MF order. */
  item: readonly number[];
  /** The model file its parts' meshes are in: a new part goes there. */
  partFile: string;
  /** Its parts' box in the object's own frame (component transforms applied), mm. */
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * A slicer project's objects, their names, frames and boxes, and its filament colours: what
 * adding parts to its objects needs. Null for a 3MF that isn't a slicer project of objects
 * made of parts (each object's parts in a model file of their own, as Bambu Studio writes).
 */
export function projectStructure(
  entries: Map<string, ZipEntry>,
): { rootPath: string; objects: ProjectObject[]; colours: string[] } | null {
  const rootPath = rootModelPath(entries);
  const files = new Map<string, ModelFile>();
  const file = (path: string): ModelFile | null => {
    let f = files.get(path);
    if (!f) {
      const entry = entries.get(path);
      if (!entry) return null;
      f = parseModelFile(entry.read().toString('latin1'));
      files.set(path, f);
    }
    return f;
  };
  const root = file(rootPath);
  if (!root) return null;
  const names = new Map<string, string>();
  const settings = entries.get('Metadata/model_settings.config');
  if (!settings || settings.size > MAX_SETTINGS_BYTES) return null;
  const xml = settings.read(MAX_SETTINGS_BYTES).toString('utf8');
  for (const m of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const id = attributes(`<o ${m[1]}>`)['id'];
    const own = m[2]!.replace(/<part\b[\s\S]*?<\/part>/g, '');
    const name = metadata(own, 'name');
    if (id && name) names.set(id, decodeEntities(name));
  }
  const objects: ProjectObject[] = [];
  for (const item of root.build) {
    const object = root.objects.get(item.objectId);
    if (object?.kind !== 'components' || object.components.length === 0)
      return null;
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    let partFile: string | null = null;
    for (const c of object.components) {
      const path = c.path ? normalisePath(c.path) : rootPath;
      const from = file(path);
      const mesh = from?.objects.get(c.objectId);
      if (!from || mesh?.kind !== 'mesh') return null;
      partFile ??= path;
      const t = c.transform;
      for (let v = 0; v < mesh.vertices.length; v += 3) {
        const x = mesh.vertices[v]! * from.unitMm;
        const y = mesh.vertices[v + 1]! * from.unitMm;
        const z = mesh.vertices[v + 2]! * from.unitMm;
        const p = [
          x * t[0]! + y * t[3]! + z * t[6]! + t[9]!,
          x * t[1]! + y * t[4]! + z * t[7]! + t[10]!,
          x * t[2]! + y * t[5]! + z * t[8]! + t[11]!,
        ];
        for (let a = 0; a < 3; a++) {
          if (p[a]! < min[a]!) min[a] = p[a]!;
          if (p[a]! > max[a]!) max[a] = p[a]!;
        }
      }
    }
    if (!partFile || partFile === rootPath) return null;
    objects.push({
      id: item.objectId,
      name: names.get(item.objectId) ?? null,
      item: item.transform,
      partFile,
      min,
      max,
    });
  }
  return {
    rootPath,
    objects,
    colours: projectSettings(entries).colours.map(normaliseHex),
  };
}

/** A 3MF's files by their path in the archive (no leading slash), within the reading limits. */
export function threeMfEntries(data: Uint8Array): Map<string, ZipEntry> {
  const entries = new Map<string, ZipEntry>();
  for (const e of zipEntries(data, LIMITS))
    entries.set(normalisePath(e.name), e);
  return entries;
}

/** Whether a file is a 3MF in swappable pieces: never printed as it is, all of them at once. */
export const inPieces = (file: Uint8Array): boolean =>
  piecesOf(threeMfEntries(file)) !== null;
