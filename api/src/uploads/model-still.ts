import type { Document, Primitive } from '@gltf-transform/core';
import { cameraAt, framing, thinColour } from '@forgea/types';
import sharp from 'sharp';
import { withNormals } from './mesh-normals.js';

/** The picture's side in pixels: sharp on a phone's card, and on the product page until its 3D. */
const SIDE = 720;
/** Drawn this much larger, then shrunk: smooth edges. */
const FINER = 2;
/** The camera the shop's cards look through (degrees up and down). */
const FOV = 30;
/** Pixels a side of the key light's own view, which says what stands in shadow. */
const SHADOW_SIDE = 1024;

type Vec = readonly [number, number, number];
type Rgb = [number, number, number];

/** The parts light comes through (by name) and the colour they give off: a light box's panel. */
export type Glow = readonly { part: string; colour: string }[];

/** A part's corners in the scene (three to a triangle), each with its normal and colour. */
interface Surface {
  positions: Float32Array;
  normals: Float32Array;
  colours: Float32Array;
}

/**
 * A model photographed as the shop's 3D cards show it (the same camera, light and colours), as a
 * small WebP with a clear background: made once by the server's CPU, so a phone shows a page of
 * products without downloading or drawing one of them in 3D.
 */
export async function stillOf(
  model: Document,
  glow: Glow = [],
): Promise<Uint8Array> {
  const surfaces = await surfacesOf(model, glow);
  const pixels = draw(surfaces, SIDE * FINER);
  const side = SIDE * FINER;
  return sharp(pixels, { raw: { width: side, height: side, channels: 4 } })
    .resize(SIDE, SIDE)
    .webp({ quality: 78, alphaQuality: 95, effort: 6 })
    .toBuffer();
}

async function surfacesOf(model: Document, glow: Glow): Promise<Surface[]> {
  const out: Surface[] = [];
  for (const node of model.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const world = node.getWorldMatrix();
    const through = glow.find((g) => g.part === node.getName())?.colour;
    for (const part of mesh.listPrimitives()) {
      // 4: triangles. Lines and points aren't printed.
      if (part.getMode() === 4) out.push(await surfaceOf(part, world, through));
    }
  }
  if (out.length === 0) throw new Error('The model has no surface');
  return out;
}

async function surfaceOf(
  part: Primitive,
  m: readonly number[],
  through: string | undefined,
): Promise<Surface> {
  const at = part.getAttribute('POSITION');
  if (!at) throw new Error('The model has no surface');
  const count = part.getIndices()?.getCount() ?? at.getCount();
  const corner = (c: number) => part.getIndices()?.getScalar(c) ?? c;
  // One vertex a place, so that facets next to each other know it.
  const places = new Map<string, number>();
  const welded: number[] = [];
  const own = Array.from({ length: at.getCount() }, (_, i) => {
    const [x, y, z] = at.getElement(i, [0, 0, 0]) as Rgb;
    const p = [0, 1, 2].map(
      (r) => m[r]! * x + m[4 + r]! * y + m[8 + r]! * z + m[12 + r]!,
    );
    const key = p.map((v) => Math.round(v * 1e7)).join();
    let found = places.get(key);
    if (found === undefined) {
      found = welded.length / 3;
      places.set(key, found);
      welded.push(...p);
    }
    return found;
  });
  const smooth = withNormals(
    Float32Array.from(welded),
    Uint32Array.from({ length: count }, (_, c) => own[corner(c)]!),
  );
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const colours = new Float32Array(count * 3);
  const colourAt = await colouring(part, through);
  for (let c = 0; c < count; c++) {
    const v = smooth.indices[c]!;
    positions.set(smooth.positions.subarray(v * 3, v * 3 + 3), c * 3);
    normals.set(smooth.normals.subarray(v * 3, v * 3 + 3), c * 3);
    colours.set(colourAt(corner(c)), c * 3);
  }
  return { positions, normals, colours };
}

/** A vertex's colour (linear): its material's, by its picture where it has one. */
async function colouring(
  part: Primitive,
  through: string | undefined,
): Promise<(vertex: number) => Rgb> {
  const material = part.getMaterial();
  const [r, g, b] = material?.getBaseColorFactor() ?? [0.3, 0.3, 0.3];
  const image = material?.getBaseColorTexture()?.getImage();
  const uv = part.getAttribute('TEXCOORD_0');
  if (!image || !uv) {
    const plain: Rgb = through ? thinColour([r, g, b], through) : [r, g, b];
    return () => plain;
  }
  const { data, info } = await sharp(image)
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const wrap = (v: number, side: number) =>
    Math.min(side - 1, Math.floor((v - Math.floor(v)) * side));
  return (vertex) => {
    const [u, v] = uv.getElement(vertex, [0, 0]) as [number, number];
    const i = (wrap(v, info.height) * info.width + wrap(u, info.width)) * 3;
    return [
      r * linear(data[i]!),
      g * linear(data[i + 1]!),
      b * linear(data[i + 2]!),
    ];
  };
}

/** Where a view puts a place: across and down in pixels, and how near (larger is nearer). */
type Lens = (x: number, y: number, z: number) => Rgb;

/** What a view sees at each pixel: a corner's number (its triangle's first), and how near. */
interface Seen {
  triangle: Int32Array;
  near: Float32Array;
  /** The shares of the triangle's second and third corner there. */
  shares: Float32Array;
}

function draw(surfaces: readonly Surface[], side: number): Uint8Array {
  const all = joined(surfaces);
  const { min, max } = bounds(all.positions);
  const middle = min.map((v, i) => (v + max[i]!) / 2) as unknown as Vec;
  const size = min.map((v, i) => max[i]! - v) as unknown as Vec;
  const from = framing(
    { size: { x: size[0], y: size[1], z: size[2] } },
    FOV,
    1,
  );
  const eye = plus(middle, cameraAt(from));
  const view = axes(minus(middle, eye));
  const zoom = side / 2 / Math.tan((FOV * Math.PI) / 360);
  const camera: Lens = (x, y, z) => {
    const d: Vec = [x - eye[0], y - eye[1], z - eye[2]];
    const depth = dot(d, view.ahead);
    return [
      side / 2 + (dot(d, view.right) / depth) * zoom,
      side / 2 - (dot(d, view.up) / depth) * zoom,
      1 / depth,
    ];
  };
  const seen = look(all.positions, camera, side);

  // The key light, over the viewer's shoulder, and what it can't reach.
  const reach = Math.max(Math.hypot(...size) / 2, 1e-6);
  const sun = axes([-KEY.towards[0], -KEY.towards[1], -KEY.towards[2]]);
  const k = SHADOW_SIDE / 2 / reach;
  const lamp: Lens = (x, y, z) => {
    const d: Vec = [x - middle[0], y - middle[1], z - middle[2]];
    return [
      SHADOW_SIDE / 2 + dot(d, sun.right) * k,
      SHADOW_SIDE / 2 - dot(d, sun.up) * k,
      -dot(d, sun.ahead),
    ];
  };
  const shaded = look(all.positions, lamp, SHADOW_SIDE).near;
  const slack = (reach * 2 * 3) / SHADOW_SIDE;

  const out = new Uint8Array(side * side * 4);
  const spot = floorShadow(middle, size, reach);
  for (let py = 0; py < side; py++)
    for (let px = 0; px < side; px++) {
      const p = py * side + px;
      const t = seen.triangle[p]!;
      const sx = (px + 0.5 - side / 2) / zoom;
      const sy = (side / 2 - py - 0.5) / zoom;
      const ray: Vec = [0, 1, 2].map(
        (i) => view.ahead[i]! + view.right[i]! * sx + view.up[i]! * sy,
      ) as unknown as Vec;
      if (t < 0) {
        out[p * 4 + 3] = Math.round(spot(eye, ray) * 255);
        continue;
      }
      const b = seen.shares[p * 2]!;
      const c = seen.shares[p * 2 + 1]!;
      const mix = (of: Float32Array) =>
        [0, 1, 2].map(
          (i) =>
            of[t * 3 + i]! * (1 - b - c) +
            of[t * 3 + 3 + i]! * b +
            of[t * 3 + 6 + i]! * c,
        ) as Rgb;
      const place = mix(all.positions);
      const towards = unit([-ray[0], -ray[1], -ray[2]]);
      let normal = unit(mix(all.normals));
      if (dot(normal, towards) < 0)
        normal = [-normal[0], -normal[1], -normal[2]];
      const light = lightOf(
        shaded,
        lamp(...plus(place, scaled(normal, slack))),
        slack,
      );
      const colour = lit(mix(all.colours), normal, towards, light);
      for (let i = 0; i < 3; i++) out[p * 4 + i] = encoded(colour[i]!);
      out[p * 4 + 3] = 255;
    }
  return out;
}

/** Every part's corners in one list. */
function joined(surfaces: readonly Surface[]): Surface {
  const join = (of: (s: Surface) => Float32Array) => {
    const all = new Float32Array(
      surfaces.reduce((n, s) => n + of(s).length, 0),
    );
    let at = 0;
    for (const s of surfaces) {
      all.set(of(s), at);
      at += of(s).length;
    }
    return all;
  };
  return {
    positions: join((s) => s.positions),
    normals: join((s) => s.normals),
    colours: join((s) => s.colours),
  };
}

function bounds(positions: Float32Array): { min: Rgb; max: Rgb } {
  const min: Rgb = [Infinity, Infinity, Infinity];
  const max: Rgb = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i++) {
    min[i % 3] = Math.min(min[i % 3]!, positions[i]!);
    max[i % 3] = Math.max(max[i % 3]!, positions[i]!);
  }
  return { min, max };
}

/** The nearest triangle at each pixel of a square view. */
function look(positions: Float32Array, lens: Lens, side: number): Seen {
  const triangle = new Int32Array(side * side).fill(-1);
  const near = new Float32Array(side * side).fill(-Infinity);
  const shares = new Float32Array(side * side * 2);
  for (let t = 0; t < positions.length / 3; t += 3) {
    const [a, b, c] = [0, 3, 6].map((i) =>
      lens(
        positions[t * 3 + i]!,
        positions[t * 3 + i + 1]!,
        positions[t * 3 + i + 2]!,
      ),
    ) as [Rgb, Rgb, Rgb];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (area === 0) continue;
    const left = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]) - 0.5));
    const right = Math.min(
      side - 1,
      Math.floor(Math.max(a[0], b[0], c[0]) - 0.5),
    );
    const top = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]) - 0.5));
    const bottom = Math.min(
      side - 1,
      Math.floor(Math.max(a[1], b[1], c[1]) - 0.5),
    );
    for (let y = top; y <= bottom; y++)
      for (let x = left; x <= right; x++) {
        const [dx, dy] = [x + 0.5 - a[0], y + 0.5 - a[1]];
        const v = (dx * (c[1] - a[1]) - dy * (c[0] - a[0])) / area;
        const w = (dy * (b[0] - a[0]) - dx * (b[1] - a[1])) / area;
        if (v < 0 || w < 0 || v + w > 1) continue;
        const depth = a[2] * (1 - v - w) + b[2] * v + c[2] * w;
        const p = y * side + x;
        if (depth <= near[p]!) continue;
        near[p] = depth;
        triangle[p] = t;
        shares[p * 2] = v;
        shares[p * 2 + 1] = w;
      }
  }
  return { triangle, near, shares };
}

/** The studio's lights, as the 3D view has them (web: stage.client.ts). */
const KEY = {
  towards: unit([1.5, 2.6, 2.4]),
  colour: [1.9, 1.7, 1.55] as Rgb,
};
const RIM = { towards: unit([-3, 2, -4]), colour: [0.9, 0.9, 0.9] as Rgb };
/** The room's own soft light: from above, from the sides, from below. */
const ROOM = { above: 0.85, beside: 0.64, below: 0.4 };
const ROUGH = 0.5;
/** How much light plastic mirrors looked at straight on. */
const MIRRORED = 0.04;

/** A plastic surface's light towards the viewer; `reached`: how much of the key light it gets. */
function lit(albedo: Rgb, n: Vec, towards: Vec, reached: number): Rgb {
  const facing = Math.max(dot(n, towards), 1e-3);
  const room = roomLight(n[1]);
  const bounce = roomLight(2 * facing * n[1] - towards[1]);
  const sheen = MIRRORED + (1 - MIRRORED) * (1 - facing) ** 5 * (1 - ROUGH);
  const out: Rgb = [0, 0, 0];
  const key = shine(n, towards, KEY.towards);
  const rim = shine(n, towards, RIM.towards);
  for (let i = 0; i < 3; i++) {
    const diffuse = albedo[i]! / Math.PI;
    out[i] =
      albedo[i]! * room +
      sheen * bounce +
      (diffuse + key.gloss) * key.facing * KEY.colour[i]! * reached +
      (diffuse + rim.gloss) * rim.facing * RIM.colour[i]!;
  }
  return toned(out);
}

function roomLight(up: number): number {
  const { above, beside, below } = ROOM;
  return up > 0
    ? beside + (above - beside) * up
    : beside + (below - beside) * -up;
}

/** How a lamp falls on a surface, and its highlight (GGX). */
function shine(n: Vec, towards: Vec, lamp: Vec) {
  const facing = Math.max(dot(n, lamp), 0);
  if (facing === 0) return { facing, gloss: 0 };
  const half = unit(plus(lamp, towards));
  const a2 = ROUGH ** 4;
  const nh = Math.max(dot(n, half), 0);
  const nv = Math.max(dot(n, towards), 1e-3);
  const spread = a2 / (Math.PI * (nh * nh * (a2 - 1) + 1) ** 2);
  const seen =
    0.5 /
    (facing * Math.sqrt(a2 + (1 - a2) * nv * nv) +
      nv * Math.sqrt(a2 + (1 - a2) * facing * facing));
  const fresnel =
    MIRRORED + (1 - MIRRORED) * (1 - Math.max(dot(towards, half), 0)) ** 5;
  return { facing, gloss: spread * seen * fresnel };
}

/** How much of the key light reaches a place (its neighbours in the light's view asked too). */
function lightOf(
  near: Float32Array,
  [x, y, depth]: Rgb,
  slack: number,
): number {
  let reached = 0;
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      const px = Math.floor(x + dx);
      const py = Math.floor(y + dy);
      const inside = px >= 0 && py >= 0 && px < SHADOW_SIDE && py < SHADOW_SIDE;
      if (!inside || near[py * SHADOW_SIDE + px]! <= depth + slack) reached++;
    }
  return reached / 25;
}

/** The soft shadow the piece stands in: how dark it is where a look from `eye` meets the floor. */
function floorShadow(middle: Vec, size: Vec, reach: number) {
  const spread = Math.min(size[0], size[2]) * 0.35 + size[1] * 0.12;
  const [halfX, halfZ] = [size[0] / 2 + spread, size[2] / 2 + spread];
  const floor = middle[1] - size[1] / 2 - reach * 0.004;
  // Dark in the middle, gone at the rim.
  const stops = [
    [0, 1],
    [0.45, 0.62],
    [0.75, 0.16],
    [1, 0],
  ] as const;
  return (eye: Vec, ray: Vec): number => {
    const far = (floor - eye[1]) / ray[1];
    if (!(far > 0)) return 0;
    const r = Math.hypot(
      (eye[0] + ray[0] * far - middle[0]) / halfX,
      (eye[2] + ray[2] * far - middle[2]) / halfZ,
    );
    const next = stops.findIndex(([at]) => at >= r);
    if (next < 0) return 0;
    if (next === 0) return 0.5;
    const [[a, from], [b, to]] = [stops[next - 1]!, stops[next]!];
    return 0.5 * (from + ((to - from) * (r - a)) / (b - a));
  };
}

/** Khronos' neutral tone curve, as the 3D view's: colours stay as picked, highlights soften. */
function toned([r, g, b]: Rgb): Rgb {
  const START = 0.8 - 0.04;
  const low = Math.min(r, g, b);
  const offset = low < 0.08 ? low - 6.25 * low * low : 0.04;
  const c: Rgb = [r - offset, g - offset, b - offset];
  const peak = Math.max(...c);
  if (peak < START) return c;
  const d = 1 - START;
  const now = 1 - (d * d) / (peak + d - START);
  const fade = 1 - 1 / (0.15 * (peak - now) + 1);
  return c.map((v) => ((v * now) / peak) * (1 - fade) + now * fade) as Rgb;
}

const linear = (byte: number) => {
  const c = byte / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const encoded = (v: number) => {
  const c = Math.min(Math.max(v, 0), 1);
  return Math.round(
    (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255,
  );
};

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
// Functions, not values: the lights above are worked out with them as this file loads.
function scaled(a: Vec, k: number): Vec {
  return [a[0] * k, a[1] * k, a[2] * k];
}
function unit(a: Vec): Vec {
  return scaled(a, 1 / (Math.hypot(...a) || 1));
}
/** A view's axes, looking along `towards` with the world's up as its own. */
function axes(towards: Vec): { ahead: Vec; right: Vec; up: Vec } {
  const ahead = unit(towards);
  const right = unit([-ahead[2], 0, ahead[0]]);
  const up: Vec = [
    right[1] * ahead[2] - right[2] * ahead[1],
    right[2] * ahead[0] - right[0] * ahead[2],
    right[0] * ahead[1] - right[1] * ahead[0],
  ];
  return { ahead, right, up };
}
