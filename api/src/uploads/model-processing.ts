import { Document, type Mesh, NodeIO } from '@gltf-transform/core';
import {
  EXTMeshoptCompression,
  KHRMeshQuantization,
} from '@gltf-transform/extensions';
import {
  meshVolume,
  PricingError,
  stlPositions,
  stlTriangleCount,
} from '@forgea/pricing';
import {
  isWorn,
  type ModelPieces,
  type Wear,
  wornChoices,
} from '@forgea/types';
import type { ModelVariant } from '@forgea/validation';
import {
  MeshoptDecoder,
  MeshoptEncoder,
  MeshoptSimplifier,
} from 'meshoptimizer';
import { glbProblem } from './glb-check.js';
import { withNormals } from './mesh-normals.js';
import { type Glow, stillOf } from './model-still.js';
import { readThreeMf, type ThreeMfInfo } from './three-mf.js';
import { stlFromPositions } from '@forgea/text3d';
import { printProject } from '../text-studio/print-project.js';

/** Triangles kept in the `lite` copy: plenty for a shop card or the home page bed. */
export const LITE_TRIANGLES = 30_000;
/** How far `lite` may drift from the original, as a share of the model's size. */
const LITE_MAX_ERROR = 0.005;
/**
 * How far `view` may drift from the original (metres): a quarter of a printed layer, which
 * nobody sees. A sculpted figure loses five triangles in six to it, and a phone waits for a
 * fifth of the download.
 */
const VIEW_MAX_ERROR = 0.00005;
/** More than any printable model has (a 100 MB binary STL holds 2 million). */
const MAX_TRIANGLES = 3_000_000;

/**
 * The compressed copies of an uploaded model that browsers download (the upload itself stays
 * untouched, for printing). Output is GLB with meshopt compression, which three.js decodes
 * with the decoder it ships. Runs in a worker thread (model-worker.ts), never on the API's
 * main thread: see ModelOptimizer.
 *
 * STL (millimetres, Z-up, one flat triangle list) becomes an indexed, welded mesh in metres,
 * Y-up, positions stored as 16-bit numbers (0.0015% of the model's size: far finer than any
 * printer). The `view` copy has normals, so it looks as detailed as the file in far fewer
 * triangles; the `lite` one has none (flat-shaded, as STL facets are). GLB files are re-encoded
 * as they are; both copies are the same.
 */
export async function makeVariants(
  data: Uint8Array,
  extension: string,
): Promise<Record<Exclude<ModelVariant, 'still'>, Uint8Array>> {
  const io = await nodeIo();
  if (extension === 'stl') {
    const mesh = weldedStl(data);
    return {
      view: await io.writeBinary(
        meshDocument([{ mesh: detailed(mesh), hex: null }]),
      ),
      lite: await io.writeBinary(
        meshDocument([{ mesh: simplified(mesh, LITE_TRIANGLES), hex: null }]),
      ),
    };
  }
  if (extension === '3mf') {
    // One mesh per filament, each in its colour; the lite copy shares its triangles out by size.
    // Swappable pieces: all of them in the view copy, for the customer to pick from; the lite
    // one is only looked at, so it has what the model starts with.
    const { parts, pieces } = readThreeMf(data);
    const every = parts.map((p) => ({
      mesh: welded(p.positions),
      hex: p.hex,
      wear: p.wear,
    }));
    const first = pieces && wornChoices(pieces);
    const meshes = first ? every.filter((m) => isWorn(m.wear, first)) : every;
    const total = meshes.reduce((n, m) => n + m.mesh.indices.length / 3, 0);
    return {
      view: await io.writeBinary(
        meshDocument(
          every.map((m) => ({ ...m, mesh: detailed(m.mesh) })),
          pieces,
        ),
      ),
      lite: await io.writeBinary(
        meshDocument(
          meshes.map(({ mesh, hex }) => ({
            mesh: simplified(
              mesh,
              Math.max(
                500,
                Math.floor((LITE_TRIANGLES * mesh.indices.length) / 3 / total),
              ),
            ),
            hex,
          })),
        ),
      ),
    };
  }
  if (extension === 'glb') {
    // Checked again here: files uploaded before the check existed.
    const problem = glbProblem(data);
    if (problem) throw new Error(problem);
    const document = await io.readBinary(data);
    document
      .createExtension(EXTMeshoptCompression)
      .setRequired(true)
      .setEncoderOptions({
        method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
      });
    const view = await io.writeBinary(document);
    return { view, lite: view };
  }
  throw new Error(`Not a 3D model: .${extension}`);
}

/** A model's picture for the shop's cards, from its `lite` copy. */
export async function makeStill(
  lite: Uint8Array,
  glow: Glow,
): Promise<Uint8Array> {
  return stillOf(await (await nodeIo()).readBinary(lite), glow);
}

/**
 * A product's model with more parts placed on it (its text and logos), as one 3MF project for
 * the slicer: the model's own colours (an STL is one part), then the extra parts, all in the
 * model file's frame. Made here, in the worker: the model is the uploaded file.
 */
export function projectWith(
  data: Uint8Array,
  extension: string,
  title: string,
  extras: readonly { label: string; hex: string | null; stl: Uint8Array }[],
): Uint8Array {
  const model =
    extension === '3mf'
      ? startingParts(data).map((p, i, all) => ({
          label: all.length > 1 ? `Model ${p.hex}` : 'Model',
          hex: p.hex,
          stl: stlFromPositions(p.positions, `part-${i + 1}`),
        }))
      : extension === 'stl'
        ? [{ label: 'Model', hex: null, stl: data }]
        : [];
  if (model.length === 0)
    throw new Error('Only an STL or 3MF model can take printed text');
  return printProject(title, [...model, ...extras]);
}

/** A 3MF's parts as it starts: of swappable pieces, the ones it starts with. */
function startingParts(data: Uint8Array) {
  const { parts, pieces } = readThreeMf(data);
  if (!pieces) return parts;
  const first = wornChoices(pieces);
  return parts.filter((p) => isWorn(p.wear, first));
}

/**
 * What a model says about printing it (colours, volumes, the slicer's time and grams): a 3MF
 * (a zip) as its slicer left it; an STL as one part, never sliced, so it is estimated from its
 * volume like any unsliced file.
 */
export function threeMfInfo(data: Uint8Array): ThreeMfInfo {
  const zip = data[0] === 0x50 && data[1] === 0x4b;
  return zip ? readThreeMf(data).info : stlInfo(data);
}

function stlInfo(data: Uint8Array): ThreeMfInfo {
  const triangles = stlTriangleCount(data);
  if (triangles > MAX_TRIANGLES)
    throw new Error(`More than ${MAX_TRIANGLES} triangles`);
  const positions = stlPositions(data);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    const axis = i % 3;
    low[axis] = Math.min(low[axis]!, positions[i]!);
    high[axis] = Math.max(high[axis]!, positions[i]!);
  }
  const size = (axis: number) =>
    positions.length > 0 ? high[axis]! - low[axis]! : 0;
  return {
    sizeMm: [size(0), size(1), size(2)],
    triangles,
    colours: [
      {
        slot: 1,
        hex: '#FFFFFF',
        type: null,
        volumeMm3: Math.abs(meshVolume(positions)),
        grams: null,
      },
    ],
    printSeconds: null,
    setup: {
      plates: 0,
      supports: false,
      primeTower: false,
      printer: null,
      nozzleMm: null,
      layerHeightMm: null,
      infill: null,
      profile: null,
      objects: [],
    },
  };
}

/**
 * An STL's volume in mm³ for the instant estimate, or null when it can't be measured (not a
 * readable STL, or more than MAX_TRIANGLES): the studio then prices it by hand.
 */
export function measureVolume(data: Uint8Array): number | null {
  try {
    return stlTriangleCount(data) > MAX_TRIANGLES
      ? null
      : meshVolume(stlPositions(data));
  } catch (error) {
    if (error instanceof PricingError) return null;
    throw error;
  }
}

let io: Promise<NodeIO> | null = null;

function nodeIo(): Promise<NodeIO> {
  io ??= Promise.all([
    MeshoptEncoder.ready,
    MeshoptDecoder.ready,
    MeshoptSimplifier.ready,
  ]).then(() =>
    new NodeIO()
      .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
      .registerDependencies({
        'meshopt.encoder': MeshoptEncoder,
        'meshopt.decoder': MeshoptDecoder,
      }),
  );
  return io;
}

interface IndexedMesh {
  /** x, y, z per vertex, metres, Y-up. */
  positions: Float32Array;
  indices: Uint32Array;
  /** Signed bytes, x, y, z per vertex; without them a mesh is shown in its flat facets. */
  normals?: Int8Array;
}

/**
 * STL triangles as an indexed mesh: identical corners merged into one vertex, and triangles
 * with no area (two corners in the same place) dropped. Those draw nothing, and a file made
 * of them is what makes mesh optimisers slow down to a crawl.
 */
function weldedStl(data: Uint8Array): IndexedMesh {
  if (stlTriangleCount(data) > MAX_TRIANGLES) {
    throw new Error(`More than ${MAX_TRIANGLES} triangles`);
  }
  return welded(stlPositions(data));
}

/** Triangle corners (millimetres, Z-up) as an indexed mesh in metres, Y-up. */
function welded(raw: Float32Array): IndexedMesh {
  const positions = new Float32Array(raw.length);
  for (let i = 0; i < raw.length; i += 3) {
    // Z-up millimetres → Y-up metres (a quarter turn about X, as the viewer does).
    positions[i] = raw[i]! / 1000;
    positions[i + 1] = raw[i + 2]! / 1000;
    positions[i + 2] = -raw[i + 1]! / 1000;
  }
  // Each corner points at the first vertex with the same position; the unused copies are
  // dropped by `compact`.
  const corners = MeshoptSimplifier.generatePositionRemap(positions, 3);
  const indices = new Uint32Array(corners.length);
  let kept = 0;
  for (let i = 0; i < corners.length; i += 3) {
    const [a, b, c] = [corners[i]!, corners[i + 1]!, corners[i + 2]!];
    if (a === b || b === c || a === c) continue;
    indices.set([a, b, c], kept);
    kept += 3;
  }
  if (kept === 0) throw new Error('The model has no surface');
  return compact({ positions, indices: indices.subarray(0, kept) });
}

/**
 * The mesh as it looks, in as few triangles as show it: it keeps how light falls on every
 * detail (the normals of the whole mesh) while the flat and gently curved parts need fewer.
 */
function detailed(mesh: IndexedMesh): IndexedMesh {
  const smooth = withNormals(mesh.positions, mesh.indices);
  const [indices] = MeshoptSimplifier.simplify(
    smooth.indices,
    smooth.positions,
    3,
    0,
    VIEW_MAX_ERROR,
    ['ErrorAbsolute'],
  );
  // Too thin to keep anything of at that tolerance: as it is.
  return compact(indices.length > 0 ? { ...smooth, indices } : smooth);
}

/** Fewer triangles, same outline. A model already small enough is left as it is. */
function simplified(mesh: IndexedMesh, triangles: number): IndexedMesh {
  if (mesh.indices.length / 3 <= triangles) return mesh;
  const [indices] = MeshoptSimplifier.simplify(
    mesh.indices,
    mesh.positions,
    3,
    triangles * 3,
    LITE_MAX_ERROR,
  );
  return compact({ positions: mesh.positions, indices });
}

/** Keeps only the vertices in use, in the order that compresses and renders best. */
function compact(mesh: IndexedMesh): IndexedMesh {
  const indices = mesh.indices.slice();
  const [remap, unique] = MeshoptEncoder.reorderMesh(indices, true, true);
  const positions = new Float32Array(unique * 3);
  const normals = mesh.normals && new Int8Array(unique * 3);
  for (let i = 0; i < remap.length; i++) {
    const to = remap[i]!;
    if (to === 0xffffffff) continue;
    positions.set(mesh.positions.subarray(i * 3, i * 3 + 3), to * 3);
    normals?.set(mesh.normals!.subarray(i * 3, i * 3 + 3), to * 3);
  }
  return { positions, indices, ...(normals && { normals }) };
}

/**
 * One node (and one more per set of choices of swappable pieces, which say so in `extras`:
 * a node's `wear`, the scene's `pieces`), positions as 16-bit fractions of the whole model's bounding box (the node scales
 * them back). A part with a colour (a 3MF's filament) gets a plastic material in it; one
 * without (an STL) has none, and the viewer paints it.
 */
function meshDocument(
  parts: readonly { mesh: IndexedMesh; hex: string | null; wear?: Wear }[],
  pieces: ModelPieces | null = null,
): Document {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const { mesh } of parts) {
    const { positions } = mesh;
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      min[axis] = Math.min(min[axis]!, positions[i]!);
      max[axis] = Math.max(max[axis]!, positions[i]!);
    }
  }
  const extent = max.map((m, axis) => Math.max(m - min[axis]!, 1e-9));

  const document = new Document();
  const buffer = document.createBuffer();
  const scene = document.createScene();
  if (pieces) scene.setExtras({ pieces });
  // The meshes of one set of choices share a node.
  const nodes = new Map<string, Mesh>();
  const meshFor = (wear: Wear = {}): Mesh => {
    const key = JSON.stringify(wear);
    let found = nodes.get(key);
    if (!found) {
      const name = Object.values(wear).flat().join(' ') || 'model';
      found = document.createMesh(name);
      const node = document
        .createNode(name)
        .setMesh(found)
        .setTranslation(min as [number, number, number])
        .setScale(extent as [number, number, number]);
      if (Object.keys(wear).length > 0) node.setExtras({ wear });
      scene.addChild(node);
      nodes.set(key, found);
    }
    return found;
  };
  for (const { mesh, hex, wear } of parts) {
    const { positions, indices } = mesh;
    const quantized = new Uint16Array(positions.length);
    for (let i = 0; i < positions.length; i++) {
      const axis = i % 3;
      quantized[i] = Math.round(
        ((positions[i]! - min[axis]!) / extent[axis]!) * 65535,
      );
    }
    const position = document
      .createAccessor()
      .setType('VEC3')
      .setArray(quantized)
      .setNormalized(true)
      .setBuffer(buffer);
    const index = document
      .createAccessor()
      .setType('SCALAR')
      .setArray(
        positions.length / 3 <= 65535
          ? Uint16Array.from(indices)
          : Uint32Array.from(indices),
      )
      .setBuffer(buffer);
    const primitive = document
      .createPrimitive()
      .setAttribute('POSITION', position)
      .setIndices(index);
    if (mesh.normals) {
      // The node stretches the box back to size: normals go the other way.
      primitive.setAttribute(
        'NORMAL',
        document
          .createAccessor()
          .setType('VEC3')
          .setArray(stretched(mesh.normals, extent))
          .setNormalized(true)
          .setBuffer(buffer),
      );
    }
    if (hex) {
      primitive.setMaterial(
        document
          .createMaterial(hex)
          .setBaseColorFactor([...linearRgb(hex), 1])
          .setRoughnessFactor(0.5)
          .setMetallicFactor(0.05),
      );
    }
    meshFor(wear).addPrimitive(primitive);
  }
  document.createExtension(KHRMeshQuantization).setRequired(true);
  document
    .createExtension(EXTMeshoptCompression)
    .setRequired(true)
    .setEncoderOptions({
      method: EXTMeshoptCompression.EncoderMethod.QUANTIZE,
    });
  return document;
}

/** Normals for a mesh kept in a box of 1 × 1 × 1 that its node stretches to `extent`. */
function stretched(normals: Int8Array, extent: readonly number[]) {
  const out = new Int8Array(normals.length);
  for (let i = 0; i < normals.length; i += 3) {
    const n = [0, 1, 2].map((axis) => normals[i + axis]! * extent[axis]!);
    const k = 127 / (Math.hypot(...n) || 1);
    for (let axis = 0; axis < 3; axis++)
      out[i + axis] = Math.round(n[axis]! * k);
  }
  return out;
}

/** #RRGGBB as glTF wants colours: linear, 0–1. */
function linearRgb(hex: string): [number, number, number] {
  return [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
}
