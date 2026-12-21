import {
  boardLayout,
  boardShapes,
  buildDesign,
  designProblem,
  type Layout,
  type MovableLogo,
  type MovableSlot,
  type Region,
} from '@forgea/text3d';
import type { SlotChoice } from '@forgea/text3d/design';
import type {
  LightPanelShape,
  PanelMake,
  PanelMeasure,
  PanelPlacement,
  RoleColours,
} from '@forgea/text3d/light';
import type {
  ProductSlotsOffer,
  ProductTextOffer,
  TextDesignInput,
} from '@forgea/types';
import type { BufferGeometry } from 'three';
import { buildOfferSlots } from '~/features/design-slots/slot-geometry.client';
import { fontsFor } from '~/features/text-studio/font-set.client';
import { settingsOf } from '~/features/text-studio/text-settings';

/**
 * The text studio's heavy work (shaping, fitting, booleans, solids), as plain data so it can
 * run in the worker and come back to the page without copying; the page runs the same
 * functions itself where workers can't run.
 */
export interface Solid {
  colour: string;
  position: Float32Array;
  normal: Float32Array;
  volumeMm3?: number;
}

export type Task =
  | {
      kind: 'slots';
      offer: ProductSlotsOffer;
      choices: Record<string, SlotChoice>;
    }
  | { kind: 'design'; offer: ProductTextOffer; design: TextDesignInput }
  | { kind: 'board'; offer: ProductTextOffer; design: TextDesignInput }
  | {
      kind: 'light';
      shape: LightPanelShape;
      colours: RoleColours;
      /** Where the panel sits on the product (model file's frame). */
      placement: PanelPlacement;
      make: PanelMake;
    };

export interface SlotsResult {
  problem: string | null;
  /** Each with its slot's id (`slotId`), in the order they were made. */
  solids: (Solid & { slotId: string })[];
  /** The logos the customer may move and size on their faces. */
  movable: MovableSlot[];
}
export interface DesignResult {
  problem: string | null;
  solids: Solid[];
  size: { x: number; y: number; z: number } | null;
  /** A keychain's logo beside its name, which the customer may move and size. */
  logo: MovableLogo | null;
  /** A couple's pieces, each the customer's to move. */
  couple: Layout['couple'] | null;
}
/** The flat board view: the base, and each item's shape drawn at the middle. */
export interface BoardResult {
  problem: string | null;
  base: Region[];
  items: BoardThing[];
}
export interface BoardThing {
  id: string;
  /** Drawn around 0, 0, at its size (a trophy's is made to fit inside it). */
  regions: Region[];
  at: { x: number; y: number; size: number };
  /** A trophy: where its centre may be. */
  room: Region[] | null;
}
/** A customer's light panel, made to show on the product and to price. */
export interface LightResult {
  problem: string | null;
  /** Its face with the light off and on (RGBA, a pixel a cell, top row first). */
  look: {
    width: number;
    height: number;
    day: Uint8ClampedArray;
    lit: Uint8ClampedArray;
  };
  /** On the product, in the model file's frame; the face's triangles first. */
  mesh: {
    positions: Float32Array;
    uvs: Float32Array;
    indices: Uint32Array;
    faceTriangles: number;
  };
  measure: PanelMeasure;
  /** A picture panel's layer map, gzipped, to send with the order (not while moving). */
  map: Uint8Array | null;
}
export type Result<T extends Task> = T['kind'] extends 'slots'
  ? SlotsResult
  : T['kind'] extends 'design'
    ? DesignResult
    : T['kind'] extends 'light'
      ? LightResult
      : BoardResult;

const solid = (
  colour: string,
  geometry: BufferGeometry,
  volumeMm3?: number,
): Solid => {
  const out: Solid = {
    colour,
    position: geometry.getAttribute('position').array as Float32Array,
    normal: geometry.getAttribute('normal').array as Float32Array,
    ...(volumeMm3 === undefined ? {} : { volumeMm3 }),
  };
  geometry.dispose();
  return out;
};

const fontIds = (d: TextDesignInput) => [
  d.fontId,
  ...(d.accentFontId ? [d.accentFontId] : []),
  ...(d.letters ?? []).flatMap((l) => l.fontId ?? []),
  ...(d.items ?? []).flatMap((i) => i.fontId ?? []),
];

export async function run(
  task: Task,
): Promise<SlotsResult | DesignResult | BoardResult | LightResult> {
  if (task.kind === 'light') return lightPanel(task);
  if (task.kind === 'slots') {
    const { problem, built, movable } = await buildOfferSlots(
      task.offer,
      task.choices,
    );
    return {
      problem,
      movable,
      solids: built.map((b) => ({
        ...solid(b.colour, b.geometry),
        slotId: b.slotId,
      })),
    };
  }
  const { offer, design: d } = task;
  const set = await fontsFor(offer.fonts, fontIds(d));
  const settings = settingsOf(offer, d.heightMm);
  const problem = designProblem(set, d, settings);
  const logos = new Map(offer.logos.map((l) => [l.id, l]));
  if (task.kind === 'design') {
    if (problem)
      return { problem, solids: [], size: null, logo: null, couple: null };
    const built = buildDesign(set, d, settings, logos);
    return {
      problem: null,
      solids: built.parts.map((p) => solid(p.colour, p.geometry, p.volumeMm3)),
      size: { x: built.size.x, y: built.size.y, z: built.size.z },
      logo: built.logo ?? null,
      couple: built.couple ?? null,
    };
  }
  if (problem) return { problem, base: [], items: [] };
  const layout = boardLayout(set, d, settings, logos);
  const base = layout.parts
    .filter((p) => p.colour === d.textColour && p.z0 <= 0)
    .flatMap((p) => p.regions);
  // Each item drawn at the middle: the screen moves it, so a drag reshapes nothing.
  return {
    problem: null,
    base,
    items: boardShapes(set, d, settings, logos).items.map((i) => ({
      id: i.id,
      regions: i.regions.map((r) => ({
        outer: r.outer.map(([x, y]) => [x - i.at.x, y - i.at.y] as const),
        holes: r.holes.map((hole) =>
          hole.map(([x, y]) => [x - i.at.x, y - i.at.y] as const),
        ),
      })),
      at: i.at,
      room: i.room,
    })),
  };
}

async function lightPanel(
  task: Extract<Task, { kind: 'light' }>,
): Promise<LightResult> {
  const l = await import('@forgea/text3d/light');
  const made = l.panelPreview(task.make, task.shape, task.colours);
  const mesh = l.placedMesh(made.mesh, task.placement);
  return {
    problem: made.problem,
    look: made.look,
    mesh: {
      positions: mesh.positions,
      uvs: mesh.uvs ?? new Float32Array(0),
      indices: mesh.indices,
      faceTriangles: mesh.faceTriangles ?? 0,
    },
    measure: made.measure,
    map: made.map ? await gzip(l.encodeMap(made.map)) : null,
  };
}

/** Bytes gzipped (as the API reads a panel's map). */
async function gzip(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Every solid's buffers, to move rather than copy across. */
export const transfers = (
  r: SlotsResult | DesignResult | BoardResult | LightResult,
): ArrayBufferLike[] => {
  if ('look' in r)
    return [
      r.look.day.buffer,
      r.look.lit.buffer,
      r.mesh.positions.buffer,
      r.mesh.uvs.buffer,
      r.mesh.indices.buffer,
      ...(r.map ? [r.map.buffer] : []),
    ];
  return 'solids' in r
    ? r.solids.flatMap((s) => [s.position.buffer, s.normal.buffer])
    : [];
};
