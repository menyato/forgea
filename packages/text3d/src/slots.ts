import type { BufferGeometry } from 'three';
import { Matrix4, Vector3 } from 'three';
import {
  type DesignSlot,
  drawingProblem,
  type LogoShape,
  SLOT_LIMITS,
  type SlotChoice,
  type SlotPlacement,
  type SlotPlace,
  slotState,
  slotTextProblem,
} from './design.js';
import {
  areaOutside,
  clipperPaths,
  difference,
  grown,
  intersection,
  union,
} from './clip.js';
import {
  blockedRegions,
  faceRegions,
  FITS_WITHIN_MM2,
  slotFrame,
} from './face.js';
import { markGeometry } from './drawing.js';
import { partGeometry, volumeMm3 } from './geometry.js';
import {
  boundsOf,
  mapRegions,
  pointInPolygon,
  type Region,
} from './outline.js';
import { halfOf, keptInside, reachFor, roomFor } from './room.js';
import type { FontSet } from './shaper.js';

/** How far a slot reaches into the surface under it, so the two print as one piece (mm). */
const EMBED_MM = 0.4;

/**
 * A slot as it prints: one solid in the model file's frame (mm, Z up), and its volume. A logo
 * in its own colours is one per colour, all with the slot's id.
 */
export interface BuiltSlot {
  slotId: string;
  colour: string;
  geometry: BufferGeometry;
  volumeMm3: number;
  /** Where it was made: settled on its face, or on the one the customer moved it to. */
  placement: SlotPlacement;
  /** Its place there, when it isn't its usual one. */
  place?: SlotPlace;
}

/**
 * Why the slots can't be made as chosen, in the customer's words, or null: each editable
 * text checked, and every letter in its font.
 */
export function slotsProblem(
  fonts: FontSet,
  slots: readonly DesignSlot[],
  choices: Readonly<Record<string, SlotChoice>>,
): string | null {
  for (const slot of slots) {
    if (slot.kind === 'DRAWING') {
      const problem = drawingProblem(choices[slot.id]?.marks ?? [], slot.faces);
      if (problem) return problem;
    }
    if (slot.kind !== 'TEXT') continue;
    const state = slotState(slot, choices[slot.id]);
    const problem = slotTextProblem(slot, state.text);
    if (problem) return `${slot.label}: ${problem}`;
    if (!state.on) continue;
    if (!fonts.has(state.fontId))
      return `${slot.label}: choose one of the fonts offered`;
    const missing = fonts.missing(state.fontId, state.text);
    if (missing.length)
      return `${slot.label}: this font has no ${missing.join(' ')}, choose another font`;
  }
  return null;
}

/**
 * The slots that show, as solids on the model: text in its font, logos from `logos` (each as
 * `logoRegionsFromSvg` gives it, 1 across), sized to fit, raised along the surface's normal.
 */
export function buildSlots(
  fonts: FontSet,
  slots: readonly DesignSlot[],
  choices: Readonly<Record<string, SlotChoice>>,
  logos: ReadonlyMap<string, LogoShape>,
): BuiltSlot[] {
  return [
    ...solidsOf(layoutSlots(fonts, slots, choices, logos)),
    ...drawn(slots, choices),
  ];
}

/** What was drawn on the model, a solid for each line and sticker. */
function drawn(
  slots: readonly DesignSlot[],
  choices: Readonly<Record<string, SlotChoice>>,
): BuiltSlot[] {
  return slots
    .filter((s) => s.kind === 'DRAWING')
    .flatMap((slot) =>
      (choices[slot.id]?.marks ?? []).flatMap((mark) => {
        const geometry = markGeometry(mark, slot.faces);
        if (geometry.getAttribute('position').count === 0) return [];
        return [
          {
            slotId: slot.id,
            colour: mark.colour,
            geometry,
            volumeMm3: volumeMm3(geometry),
            placement: slot.placement,
          },
        ];
      }),
    );
}

/**
 * The slots as `buildSlots` makes them, with the text and logos the customer may drag and size
 * on their faces (the shop's editor).
 */
export function editableSlots(
  fonts: FontSet,
  slots: readonly DesignSlot[],
  choices: Readonly<Record<string, SlotChoice>>,
  logos: ReadonlyMap<string, LogoShape>,
): { built: BuiltSlot[]; movable: MovableSlot[] } {
  const laid = layoutSlots(fonts, slots, choices, logos);
  return { built: solidsOf(laid), movable: movableOf(laid, slots) };
}

function solidsOf(laid: readonly LaidSlot[]): BuiltSlot[] {
  return laid.flatMap(({ slot, parts, onFace: face, at }) =>
    parts.flatMap(({ colour, regions }) => {
      if (regions.length === 0) return [];
      // Raised: from just under the surface (so they print as one piece) to its height.
      // Flush: sunk into the surface, its top a hair above it (so the view shows it, not the
      // surface it shares; 0.01 mm prints the same).
      const flush = slot.relief === 'FLUSH';
      const geometry = partGeometry({
        colour,
        regions,
        z0: flush ? -slot.depthMm : -EMBED_MM,
        z1: flush ? 0.01 : slot.depthMm,
      });
      geometry.applyMatrix4(placementMatrix(slot));
      return [
        {
          slotId: slot.id,
          colour,
          geometry,
          volumeMm3: volumeMm3(geometry),
          placement: slot.placement,
          ...(face ? { place: at } : {}),
        },
      ];
    }),
  );
}

/** A slot that shows, where it goes (`home`: where the owner put it) and as chosen. */
interface ShownSlot {
  slot: DesignSlot;
  home: DesignSlot;
  state: ReturnType<typeof slotState>;
  onFace: string | undefined;
}

/** A slot laid flat in its own frame, as it prints. */
interface LaidSlot {
  slot: DesignSlot;
  parts: { colour: string; regions: Region[] }[];
  /** Where its centre is and its height (mm). */
  at: SlotPlace;
  /** What it must stay inside (its face less what stands in front and the slots before it). */
  face: Region[] | null;
  /** The place whose face it was moved to. */
  onFace?: string;
}

/**
 * The slots that show, flat, in the list's order. What the customer moved is laid last, so the
 * rest stay where the owner put them (as if nothing had moved) and it keeps clear of them.
 */
function layoutSlots(
  fonts: FontSet,
  slots: readonly DesignSlot[],
  choices: Readonly<Record<string, SlotChoice>>,
  logos: ReadonlyMap<string, LogoShape>,
): LaidSlot[] {
  const shown = slots
    .filter((s) => s.kind !== 'DRAWING')
    .map((s) => settled(s, slots))
    .flatMap((home, _i, all): ShownSlot[] => {
      const state = slotState(home, choices[home.id]);
      if (!state.on) return [];
      const other = all.find(
        (s) =>
          s.id === state.face &&
          s.placement.face !== undefined &&
          !sameFace(home.placement, s.placement),
      );
      if (!other) return [{ slot: home, home, state, onFace: undefined }];
      // On another place's face, kept from its edge as that place is: laid last, where it
      // fits nearest that place's middle.
      const { edgeMm: _edge, ...own } = home;
      void _edge;
      const slot: DesignSlot = {
        ...own,
        placement: other.placement,
        ...(other.edgeMm !== undefined ? { edgeMm: other.edgeMm } : {}),
      };
      const place = state.place ?? { x: 0, y: 0, size: home.heightMm };
      return [{ slot, home, state: { ...state, place }, onFace: other.id }];
    });
  const isMoved = ({ slot, state }: (typeof shown)[number]) =>
    state.place !== undefined && slot.placement.face !== undefined;
  // Each slot as placed, for the ones after it to keep their gap from.
  const placed: { slot: DesignSlot; regions: Region[] }[] = [];
  const laid = new Map<string, LaidSlot>();
  const still = shown.filter((s) => !isMoved(s));
  const last = still.at(-1);
  // Moved away, but the ones after it on its face still make room where it was.
  const usual = shown
    .slice(0, last ? shown.indexOf(last) : 0)
    .filter(isMoved)
    .map((s) => ({
      ...s,
      slot: s.home,
      state: { ...s.state, place: undefined },
    }));
  const order = new Map(shown.map((s, i) => [s.slot.id, i]));
  for (const one of [...still, ...usual].sort(
    (a, b) => order.get(a.slot.id)! - order.get(b.slot.id)!,
  )) {
    const { slot, state } = one;
    const flat = slotRegions(
      fonts,
      slot,
      state,
      logos,
      before(slot, placed, slot.gapMm),
    );
    if (!flat) continue;
    placed.push({ slot, regions: flat.parts.flatMap((f) => f.regions) });
    if (still.some((s) => s.slot === slot))
      laid.set(slot.id, { slot, ...flat });
  }
  // Those usual places are free again for what moved.
  const fixed = placed.filter((p) => laid.has(p.slot.id));
  placed.splice(0, placed.length, ...fixed);
  for (const one of shown.filter(isMoved)) {
    const { slot, state } = one;
    const gap = slot.gapMm ?? MOVED_GAP_MM;
    const flat = slotRegions(
      fonts,
      slot,
      state,
      logos,
      before(slot, placed, gap),
    );
    if (!flat) continue;
    placed.push({ slot, regions: flat.parts.flatMap((f) => f.regions) });
    laid.set(slot.id, {
      slot,
      ...flat,
      ...(one.onFace ? { onFace: one.onFace } : {}),
    });
  }
  return slots.flatMap((s) => laid.get(s.id) ?? []);
}

/** Whether two places are on the same face: one plane, facing the same way, one area. */
function sameFace(a: SlotPlacement, b: SlotPlacement): boolean {
  const one = slotFrame(a);
  const two = slotFrame(b);
  if (one.n.dot(two.n) < 0.99) return false;
  const d = two.origin.clone().sub(one.origin);
  if (Math.abs(d.dot(one.n)) > ON_FACE_MM) return false;
  const face = faceRegions(a, a.face, 0);
  return (
    !face ||
    face.some((g) => pointInPolygon([d.dot(one.r), d.dot(one.u)], g.outer))
  );
}

/** A place this near another's face (mm) is meant to be on it. */
const ON_FACE_MM = 1.5;

/**
 * A slot placed on no face of the model (over a plate, on the model's own top) settles on the
 * face of another slot of the product it stands over: it prints on the surface, never above it,
 * and may move on it.
 */
function settled(slot: DesignSlot, slots: readonly DesignSlot[]): DesignSlot {
  if (slot.placement.face) return slot;
  const mine = slotFrame(slot.placement);
  for (const other of slots) {
    const face = other.placement.face;
    if (!face) continue;
    const theirs = slotFrame(other.placement);
    if (theirs.n.dot(mine.n) < 0.99) continue;
    const off = mine.origin.clone().sub(theirs.origin).dot(theirs.n);
    if (Math.abs(off) > ON_FACE_MM) continue;
    const origin = mine.origin.clone().addScaledVector(theirs.n, -off);
    const placement = {
      ...slot.placement,
      origin: origin.toArray() as [number, number, number],
      face,
      ...(other.placement.blocked ? { blocked: other.placement.blocked } : {}),
    };
    if (
      faceRegions(placement, face, 0)?.some((g) =>
        pointInPolygon([0, 0], g.outer),
      )
    )
      return { ...slot, placement };
  }
  return slot;
}

/** A moved text's or logo's gap from the other text and logos when the owner set none, mm. */
const MOVED_GAP_MM = 1;

/** A slot the customer may move: where it is, where it may go and what is around it. */
export interface MovableSlot {
  slotId: string;
  /** The face it sits on (its outer edge), in the slot's flat frame (mm, y up). */
  face: Region[];
  /** Parts of the model standing in front of it (a trophy's sculpture before its board). */
  blocked: Region[];
  /** Where its centre may be, at its size; and a smaller one's (made smaller there). */
  room: Region[];
  reach: Region[];
  /** The faces it may be on: its own first (its own id), then those other places are on. */
  faces: { id: string; label: string }[];
  /** The one it is on. */
  onFace: string;
  /** Half its larger side, mm: it slides this far along an edge (`draggedTo`). */
  half: number;
  /** The other text and logos on that face, by colour. */
  others: { colour: string; regions: Region[] }[];
  /** The text or logo drawn around 0, 0 at its size, by colour. */
  shape: { colour: string; regions: Region[] }[];
  at: SlotPlace;
  /** The largest height worth asking for: what its face could hold (it is kept inside anyway). */
  maxSize: number;
  /** The slot's own frame in the model's (mm, Z up): to drag it on the model itself. */
  frame: {
    origin: [number, number, number];
    right: [number, number, number];
    up: [number, number, number];
    out: [number, number, number];
  };
}

/**
 * The editable text and logos that show, ready to be dragged and sized on their faces: what the shop's
 * editor draws and keeps them inside, worked out as they print.
 */
function movableOf(
  laid: readonly LaidSlot[],
  slots: readonly DesignSlot[],
): MovableSlot[] {
  const all = slots.map((s) => settled(s, slots));
  return laid.flatMap((one): MovableSlot[] => {
    const { slot, parts, at, face } = one;
    if (!slot.editable || !face) return [];
    const gap = slot.gapMm ?? MOVED_GAP_MM;
    const whole = faceRegions(
      slot.placement,
      slot.placement.face,
      slot.edgeMm,
      slot.gapMm ?? 0,
    );
    if (!whole) return [];
    // Clear of every other slot on its face: once moved, it is laid last.
    const rest = laid.filter((l) => l !== one);
    const clear = before(
      slot,
      rest.map((l) => ({
        slot: l.slot,
        regions: l.parts.flatMap((p) => p.regions),
      })),
      gap,
    );
    const shape = parts.map((p) => ({
      colour: p.colour,
      regions: mapRegions(p.regions, ([x, y]) => [x - at.x, y - at.y]),
    }));
    const flat = shape.flatMap((s) => s.regions);
    const b = boundsOf(flat);
    const fb = boundsOf(whole);
    if (!b || !fb) return [];
    const free = clear.length ? difference(whole, clear) : whole;
    const { origin, r, u, n } = slotFrame(slot.placement);
    const outline =
      faceRegions({ ...slot.placement, blocked: [] }, slot.placement.face, 0) ??
      whole;
    return [
      {
        slotId: slot.id,
        faces: facesFor(slot.id, all),
        onFace: one.onFace ?? slot.id,
        face: outline,
        blocked: intersection(outline, union(blockedRegions(slot.placement))),
        room: roomFor(free, flat),
        reach: reachFor(free, flat),
        half: halfOf(flat),
        others: rest.flatMap((l) =>
          l.parts.flatMap((p) => {
            const regions = onFace(slot, [
              { slot: l.slot, regions: p.regions },
            ]);
            return regions.length ? [{ colour: p.colour, regions }] : [];
          }),
        ),
        shape,
        at,
        maxSize: Math.min(
          ((fb.maxY - fb.minY) / (b.maxY - b.minY)) * at.size,
          ((fb.maxX - fb.minX) / (b.maxX - b.minX)) * at.size,
          SLOT_LIMITS.maxHeightMm,
        ),
        frame: {
          origin: origin.toArray(),
          right: r.toArray(),
          up: u.toArray(),
          out: n.toArray(),
        },
      },
    ];
  });
}

/** The faces a place's text or logo may be on, each once, by the places on them. */
function facesFor(
  id: string,
  slots: readonly DesignSlot[],
): MovableSlot['faces'] {
  const own = slots.find((s) => s.id === id);
  if (!own?.placement.face) return [];
  const found = [own];
  for (const s of slots)
    if (
      s.placement.face &&
      !found.some((f) => sameFace(f.placement, s.placement))
    )
      found.push(s);
  return found.map((s) => ({ id: s.id, label: s.label }));
}

/**
 * What the slots placed before this one on the same face take of it, in this one's flat frame,
 * grown by its gap; none when it has no gap set or no face recorded.
 */
function before(
  slot: DesignSlot,
  placed: readonly { slot: DesignSlot; regions: Region[] }[],
  gapMm: number | undefined,
): Region[] {
  if (!slot.placement.face || gapMm === undefined || placed.length === 0)
    return [];
  const out = onFace(slot, placed);
  return out.length ? grown(union(out), gapMm) : [];
}

/** Other slots' outlines in this one's flat frame: those on its face (same plane, same way out). */
function onFace(
  slot: DesignSlot,
  placed: readonly { slot: DesignSlot; regions: Region[] }[],
): Region[] {
  const mine = slotFrame(slot.placement);
  const out: Region[] = [];
  for (const other of placed) {
    const theirs = slotFrame(other.slot.placement);
    if (theirs.n.dot(mine.n) < 0.99) continue;
    if (Math.abs(theirs.origin.clone().sub(mine.origin).dot(mine.n)) > 1)
      continue;
    const p = new Vector3();
    out.push(
      ...mapRegions(other.regions, ([x, y]) => {
        p.copy(theirs.origin)
          .addScaledVector(theirs.r, x)
          .addScaledVector(theirs.u, y)
          .sub(mine.origin);
        return [p.dot(mine.r), p.dot(mine.u)];
      }),
    );
  }
  return out;
}

/**
 * The slot's flat outline (mm), centred on 0, 0, sized to its height and width, by colour: a
 * logo in its own colours is its outline in the first colour, less the other colours' areas,
 * each in its own (side by side, never overlapping).
 */
function slotRegions(
  fonts: FontSet,
  slot: DesignSlot,
  state: ReturnType<typeof slotState>,
  logos: ReadonlyMap<string, LogoShape>,
  others: readonly Region[] = [],
): Omit<LaidSlot, 'slot'> | null {
  let regions: Region[];
  let unitHeight: number;
  let inks: Region[][] = [];
  if (slot.kind === 'TEXT') {
    if (!state.text || !fonts.has(state.fontId)) return null;
    const shaped = fonts.shape(state.fontId, state.text);
    regions = shaped.regions;
    unitHeight = shaped.referenceHeight;
  } else {
    const logo = state.logoId ? logos.get(state.logoId) : undefined;
    if (!logo) return null;
    regions = [...logo.outline];
    const b = boundsOf(regions);
    unitHeight = b ? b.maxY - b.minY : 0;
    if (
      logo.inks &&
      logo.inks.length >= 2 &&
      state.logoColours?.length === logo.inks.length
    )
      inks = logo.inks.slice(1).map((i) => i.regions);
  }
  // Widened or narrowed by the customer, its height kept.
  const stretch = state.place?.stretch ?? 1;
  const wide = (r: readonly Region[]) =>
    stretch === 1 ? [...r] : mapRegions(r, ([x, y]) => [x * stretch, y]);
  regions = wide(regions);
  inks = inks.map(wide);
  const b = boundsOf(regions);
  if (!b || unitHeight <= 0) return null;
  let k = slot.heightMm / unitHeight;
  const width = (b.maxX - b.minX) * k;
  if (width > slot.maxWidthMm) k *= slot.maxWidthMm / width;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  let [dx, dy] = [0, 0];
  const at = (r: readonly Region[], s: number) =>
    mapRegions(r, ([x, y]) => [(x - cx) * s + dx, (y - cy) * s + dy]);
  // On a recorded face: smaller until it sits inside it, `edgeMm` from its edge (never off the
  // edge of the print, nor over a border drawn round it) and `gapMm` from what stands in front
  // of it and the slots before it, and when that leaves it much smaller where it was clicked,
  // moved to where on the face it fits largest (a click near the edge of a narrow face).
  // Centred: across the free part of its row, wherever along it the owner clicked.
  const whole = faceRegions(
    slot.placement,
    slot.placement.face,
    slot.edgeMm,
    slot.gapMm ?? 0,
  );
  const face = whole && others.length ? difference(whole, others) : whole;
  const across = (y: number, s: number, near: number): number => {
    if (!face || !slot.centred) return near;
    const half = ((b.maxY - b.minY) * s) / 2;
    const fb = boundsOf(face)!;
    const band = [
      {
        outer: [
          [fb.minX - 1, y - half],
          [fb.maxX + 1, y - half],
          [fb.maxX + 1, y + half],
          [fb.minX - 1, y + half],
        ] as [number, number][],
        holes: [],
      },
    ];
    const spans = intersection(face, band)
      .map((g) => boundsOf([g]))
      .filter((x): x is NonNullable<typeof x> => x !== null);
    if (spans.length === 0) return near;
    const span =
      spans.find((s_) => s_.minX <= near && near <= s_.maxX) ??
      spans.reduce((w, s_) => (s_.maxX - s_.minX > w.maxX - w.minX ? s_ : w));
    return (span.minX + span.maxX) / 2;
  };
  if (state.place && face) {
    // Where the customer put it and as tall as they made it, kept inside the face.
    const unit = mapRegions(regions, ([x, y]) => [x - cx, y - cy]);
    const kept = keptInside(face, unit, state.place.size / unitHeight, [
      state.place.x,
      state.place.y,
    ]);
    if (!kept) return null;
    [k, dx, dy] = [kept.k, kept.x, kept.y];
  } else if (state.place) {
    // No face recorded: smaller only.
    k = Math.min(k, state.place.size / unitHeight);
  }
  const auto = state.place === undefined;
  if (face && slot.centred && auto) dx = across(0, k, 0);
  // Whether the outline, at this size where it is now (dx, dy), fits on the face: the test the
  // search below repeats hundreds of times, so both outlines are Clipper paths once, each move
  // maps the points as `at` does, and a test already made is remembered.
  const facePaths = face && clipperPaths(face);
  const unitPaths = face && clipperPaths(regions);
  const tested = new Map<string, boolean>();
  const fits = (s: number): boolean => {
    const key = `${s} ${dx} ${dy}`;
    let ok = tested.get(key);
    if (ok === undefined) {
      const moved = unitPaths!.map((path) =>
        path.map(({ x, y }) => ({
          x: (x - cx) * s + dx,
          y: (y - cy) * s + dy,
        })),
      );
      ok = areaOutside(moved, facePaths!) < FITS_WITHIN_MM2;
      tested.set(key, ok);
    }
    return ok;
  };
  if (face && auto && !fits(k)) {
    const largest = (ox: number, oy: number, steps: number) => {
      [dx, dy] = [ox, oy];
      let [lo, hi] = [0, k];
      for (let i = 0; i < steps; i++) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) lo = mid;
        else hi = mid;
      }
      return lo;
    };
    let best = { s: largest(dx, 0, 14), x: dx, y: 0 };
    // Centred: the row's middle again for the smaller size (the free span may change with it).
    for (let i = 0; i < 2 && slot.centred; i++) {
      const x = across(0, best.s, best.x);
      best = { s: largest(x, 0, 14), x, y: 0 };
    }
    const fb = boundsOf(face);
    if (fb && best.s < k * 0.9) {
      const n = 9;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const y = fb.minY + ((j + 0.5) / n) * (fb.maxY - fb.minY);
          const x = slot.centred
            ? across(y, best.s, fb.minX + ((i + 0.5) / n) * (fb.maxX - fb.minX))
            : fb.minX + ((i + 0.5) / n) * (fb.maxX - fb.minX);
          if (!face.some((g) => pointInPolygon([x, y], g.outer))) continue;
          // Only a spot where it fits clearly bigger can win: one test at that size rules the
          // others out (the search stays under k, so past k none can).
          const clearly = best.s * 1.08;
          if (clearly >= k) continue;
          [dx, dy] = [x, y];
          if (!fits(clearly)) continue;
          const s = largest(x, y, 10);
          // A clearly better spot only: the owner's click wins a near tie.
          if (s > best.s * 1.08) best = { s, x, y };
        }
      if (best.y !== 0 || !slot.centred) best.s = largest(best.x, best.y, 14);
    }
    [dx, dy] = [best.x, best.y];
    if (best.s <= 0) return null;
    k = best.s;
  }
  const place = (r: readonly Region[]) => at(r, k);
  const laid = {
    at: {
      x: dx,
      y: dy,
      size: k * unitHeight,
      ...(stretch === 1 ? {} : { stretch }),
    },
    face: face ?? null,
  };
  if (inks.length === 0)
    return {
      ...laid,
      parts: [{ colour: state.colour, regions: place(regions) }],
    };
  // Each colour over the ones before it (as the logo is drawn).
  const placed = inks.map(place);
  const colours = state.logoColours!;
  return {
    ...laid,
    parts: [
      {
        colour: colours[0]!,
        regions: difference(place(regions), placed.flat()),
      },
      ...placed.map((r, i) => ({
        colour: colours[i + 1]!,
        regions: difference(r, placed.slice(i + 1).flat()),
      })),
    ],
  };
}

/**
 * From the slot's own flat frame (x along the text, y up the letters, z out of the surface) to
 * the model's: the text faces along `normal`, upright along `up` as far as the face allows.
 */
export function placementMatrix(slot: DesignSlot): Matrix4 {
  const { origin, r, u, n } = slotFrame(slot.placement);
  return new Matrix4().makeBasis(r, u, n).setPosition(origin);
}
