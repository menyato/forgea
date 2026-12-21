/**
 * A light panel as solids: for the 3D preview (in the face's frame: x right, y up as seen from
 * the front, the face at z = 0 and the relief behind it, z < 0, with texture coordinates) and
 * for printing (face down on the bed, relief up: a half turn about y). Closed meshes with
 * shared vertices, written directly (no 3D library), so the browser and the API's worker make
 * the same ones.
 */
import {
  ellipseInside,
  insetLoop,
  LIGHT_PRINT,
  layerRules,
  layersToMm,
  type LayerMap,
  type LightMode,
  type LightPanelShape,
  type LightRole,
  lightGrid,
} from './light.js';
import { stlFromPositions } from './stl.js';

/** An indexed triangle mesh (mm), with texture coordinates where it is shown. */
export interface PanelMesh {
  positions: Float32Array;
  indices: Uint32Array;
  /** u right, v down from the panel's top (texture row 0 = the top row of cells). */
  uvs?: Float32Array;
  /** The face's triangles come first: this many (the preview shows the panel's look on them). */
  faceTriangles?: number;
}

class Builder {
  readonly positions: number[] = [];
  readonly indices: number[] = [];
  readonly uvs: number[] = [];
  constructor(private readonly shape: LightPanelShape | null) {}
  vertex(x: number, y: number, z: number): number {
    this.positions.push(x, y, z);
    if (this.shape)
      this.uvs.push(
        (x + this.shape.widthMm / 2) / this.shape.widthMm,
        (this.shape.heightMm / 2 - y) / this.shape.heightMm,
      );
    return this.positions.length / 3 - 1;
  }
  triangle(a: number, b: number, c: number): void {
    this.indices.push(a, b, c);
  }
  /** A triangle turned so its normal points along `out`. */
  facing(
    a: number,
    b: number,
    c: number,
    out: readonly [number, number, number],
  ): void {
    const p = this.positions;
    const [ax, ay, az] = [p[a * 3]!, p[a * 3 + 1]!, p[a * 3 + 2]!];
    const u = [p[b * 3]! - ax, p[b * 3 + 1]! - ay, p[b * 3 + 2]! - az];
    const v = [p[c * 3]! - ax, p[c * 3 + 1]! - ay, p[c * 3 + 2]! - az];
    const n = [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    if (n[0]! * out[0] + n[1]! * out[1] + n[2]! * out[2] >= 0)
      this.triangle(a, b, c);
    else this.triangle(a, c, b);
  }
  done(faceTriangles?: number): PanelMesh {
    return {
      positions: new Float32Array(this.positions),
      indices: new Uint32Array(this.indices),
      ...(this.shape ? { uvs: new Float32Array(this.uvs) } : {}),
      ...(faceTriangles === undefined ? {} : { faceTriangles }),
    };
  }
}

/** The panel's edge, going round counter-clockwise (as seen from the front), about 1 mm apart. */
function edgeLoop(shape: LightPanelShape): [number, number][] {
  const loop = insetLoop(shape, 0, 1);
  let area = 0;
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i]!;
    const q = loop[(i + 1) % loop.length]!;
    area += p[0] * q[1] - q[0] * p[1];
  }
  return area < 0 ? loop.reverse() : loop;
}

/** A flat panel of the panel's shape, `thickness` deep behind the face. */
export function plateMesh(
  shape: LightPanelShape,
  thickness = shape.thicknessMm,
): PanelMesh {
  const b = new Builder(shape);
  const loop = edgeLoop(shape);
  const front = loop.map(([x, y]) => b.vertex(x, y, 0));
  const back = loop.map(([x, y]) => b.vertex(x, y, -thickness));
  const cf = b.vertex(0, 0, 0);
  const cb = b.vertex(0, 0, -thickness);
  const n = loop.length;
  for (let i = 0; i < n; i++) b.triangle(cf, front[i]!, front[(i + 1) % n]!);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.triangle(cb, back[j]!, back[i]!);
    b.triangle(front[i]!, back[i]!, back[j]!);
    b.triangle(front[i]!, back[j]!, front[j]!);
  }
  return b.done(n);
}

/** Each cell's whole thickness (mm) from a picture panel's layers; 0 outside the panel. */
export function mapThickness(
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
): Float32Array {
  const { layerMm } = layerRules(mode);
  const t = new Float32Array(map.layers.length);
  for (let i = 0; i < t.length; i++)
    t[i] = map.layers[i] ? layersToMm(map.layers[i]!, layerMm) : 0;
  return t;
}

/** The cells a relief is drawn through: every `step` cells' block as one (their mean thickness). */
function reliefCells(
  shape: LightPanelShape,
  thickness: Float32Array,
  step: number,
): {
  cols: number;
  rows: number;
  cell: number;
  inside: Float32Array;
  thickness: Float32Array;
} {
  const grid = lightGrid(shape);
  if (step <= 1)
    return {
      cols: grid.cols,
      rows: grid.rows,
      cell: LIGHT_PRINT.cellMm,
      inside: grid.inside,
      thickness,
    };
  const cols = Math.floor(grid.cols / step);
  const rows = Math.floor(grid.rows / step);
  const cell = LIGHT_PRINT.cellMm * step;
  const inside = new Float32Array(cols * rows);
  const mean = new Float32Array(cols * rows);
  const a = shape.widthMm / 2;
  const b = shape.heightMm / 2;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = (c + 0.5 - cols / 2) * cell;
      const y = (rows / 2 - r - 0.5) * cell;
      inside[r * cols + c] =
        shape.shape === 'OVAL'
          ? ellipseInside(x, y, a, b)
          : Math.min(a - Math.abs(x), b - Math.abs(y));
      let sum = 0;
      let count = 0;
      const c0 = Math.round(grid.cols / 2 + x / LIGHT_PRINT.cellMm - step / 2);
      const r0 = Math.round(grid.rows / 2 - y / LIGHT_PRINT.cellMm - step / 2);
      for (let dr = 0; dr < step; dr++)
        for (let dc = 0; dc < step; dc++) {
          const cc = c0 + dc;
          const rr = r0 + dr;
          if (cc < 0 || rr < 0 || cc >= grid.cols || rr >= grid.rows) continue;
          const t = thickness[rr * grid.cols + cc]!;
          if (t > 0) {
            sum += t;
            count++;
          }
        }
      mean[r * cols + c] = count ? sum / count : 0;
    }
  return { cols, rows, cell, inside, thickness: mean };
}

/**
 * A picture panel's white body: the relief behind the face as a surface through the cells'
 * centres, a flat ring out to the edge at the ring's thickness, the edge, and the flat face
 * (its triangles first). `step` > 1 draws the relief through blocks of cells (a preview).
 */
export function bodyMesh(
  shape: LightPanelShape,
  thicknessOf: Float32Array,
  step = 1,
): PanelMesh {
  const grid = reliefCells(shape, thicknessOf, step);
  const { cols, rows, cell, thickness } = grid;
  const T = shape.thicknessMm;
  const keep = Math.min(2, Math.max(cell, shape.rimMm / 2));
  // Quads between cell centres kept where all four corners are well inside the edge; each row's
  // run is unbroken (the panel is convex).
  const runs: { lo: number; hi: number }[] = [];
  let first = -1;
  let last = -1;
  for (let r = 0; r + 1 < rows; r++) {
    let lo = -1;
    let hi = -1;
    for (let c = 0; c + 1 < cols; c++) {
      const i = r * cols + c;
      const ok =
        grid.inside[i]! >= keep &&
        grid.inside[i + 1]! >= keep &&
        grid.inside[i + cols]! >= keep &&
        grid.inside[i + cols + 1]! >= keep;
      if (ok) {
        if (lo < 0) lo = c;
        hi = c;
      }
    }
    runs.push({ lo, hi });
    if (lo >= 0) {
      if (first < 0) first = r;
      last = r;
    }
  }
  const b = new Builder(shape);
  const at = (c: number, r: number): [number, number] => [
    (c + 0.5 - cols / 2) * cell,
    (rows / 2 - r - 0.5) * cell,
  ];
  const loop = edgeLoop(shape);
  const n = loop.length;
  const front = loop.map(([x, y]) => b.vertex(x, y, 0));
  const back = loop.map(([x, y]) => b.vertex(x, y, -T));
  const centre = b.vertex(0, 0, 0);
  for (let i = 0; i < n; i++)
    b.triangle(centre, front[i]!, front[(i + 1) % n]!);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    b.triangle(front[i]!, back[i]!, back[j]!);
    b.triangle(front[i]!, back[j]!, front[j]!);
  }
  if (first < 0) {
    // Too small for a relief: a flat panel.
    const cb = b.vertex(0, 0, -T);
    for (let i = 0; i < n; i++) b.triangle(cb, back[(i + 1) % n]!, back[i]!);
    return b.done(n);
  }
  // The staircase round the kept quads, counter-clockwise: down the left, along the bottom, up
  // the right, back along the top, every node on it.
  const nodes: [number, number][] = [];
  const add = (c: number, r: number) => nodes.push([c, r]);
  add(runs[first]!.lo, first);
  for (let r = first; r <= last; r++) {
    const run = runs[r]!;
    add(run.lo, r + 1);
    if (r < last) {
      const to = runs[r + 1]!.lo;
      for (let c = run.lo; c !== to; c += to > run.lo ? 1 : -1)
        add(c + (to > run.lo ? 1 : -1), r + 1);
    }
  }
  for (let c = runs[last]!.lo + 1; c <= runs[last]!.hi + 1; c++)
    add(c, last + 1);
  for (let r = last; r >= first; r--) {
    const run = runs[r]!;
    add(run.hi + 1, r);
    if (r > first) {
      const to = runs[r - 1]!.hi + 1;
      for (let c = run.hi + 1; c !== to; c += to > run.hi + 1 ? 1 : -1)
        add(c + (to > run.hi + 1 ? 1 : -1), r);
    }
  }
  for (let c = runs[first]!.hi; c > runs[first]!.lo; c--) add(c, first);
  // The relief's vertices (z = −thickness), the ring's thickness on the staircase.
  const vertexOf = new Int32Array(cols * rows).fill(-1);
  const onEdge = new Uint8Array(cols * rows);
  for (const [c, r] of nodes) onEdge[r * cols + c] = 1;
  const v = (c: number, r: number): number => {
    const i = r * cols + c;
    if (vertexOf[i]! < 0) {
      const [x, y] = at(c, r);
      const t =
        onEdge[i] || grid.inside[i]! < shape.rimMm
          ? T
          : Math.max(0.05, thickness[i]! || T);
      vertexOf[i] = b.vertex(x, y, -t);
    }
    return vertexOf[i]!;
  };
  for (let r = first; r <= last; r++) {
    const run = runs[r]!;
    if (run.lo < 0) continue;
    for (let c = run.lo; c <= run.hi; c++) {
      const A = v(c, r);
      const B = v(c + 1, r);
      const C = v(c + 1, r + 1);
      const D = v(c, r + 1);
      const z = (k: number) => b.positions[k * 3 + 2]!;
      // Split along the diagonal whose ends are closer in height (the smoother surface).
      if (Math.abs(z(A) - z(C)) <= Math.abs(z(B) - z(D))) {
        b.triangle(A, B, C);
        b.triangle(A, C, D);
      } else {
        b.triangle(A, B, D);
        b.triangle(B, C, D);
      }
    }
  }
  // The flat ring between the edge and the staircase, zipped round by angle.
  const inner = nodes.map(([c, r]) => v(c, r));
  const angle = (k: number) =>
    Math.atan2(b.positions[k * 3 + 1]!, b.positions[k * 3]!);
  const start = angle(back[0]!);
  const rel = (k: number) => {
    let a = angle(k) - start;
    while (a < 0) a += 2 * Math.PI;
    while (a >= 2 * Math.PI) a -= 2 * Math.PI;
    return a;
  };
  let s0 = 0;
  for (let k = 1; k < inner.length; k++)
    if (rel(inner[k]!) < rel(inner[s0]!)) s0 = k;
  const ring = [...inner.slice(s0), ...inner.slice(0, s0)];
  const m = ring.length;
  const aOut = (i: number) =>
    i >= n ? 2 * Math.PI + rel(back[i - n]!) : rel(back[i]!);
  const aIn = (j: number) =>
    j >= m ? 2 * Math.PI + rel(ring[j - m]!) : rel(ring[j]!);
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    const nextOut = i < n ? aOut(i + 1) : Infinity;
    const nextIn = j < m ? aIn(j + 1) : Infinity;
    if (nextOut <= nextIn) {
      b.triangle(back[i % n]!, ring[j % m]!, back[(i + 1) % n]!);
      i++;
    } else {
      b.triangle(ring[j % m]!, ring[(j + 1) % m]!, back[i % n]!);
      j++;
    }
  }
  return b.done(n);
}

/** A panel's place on a product: its face centre, the way the face looks out, and its up. */
export interface PanelPlacement {
  origin: readonly [number, number, number];
  normal: readonly [number, number, number];
  up: readonly [number, number, number];
}

/** A panel's mesh (its face's frame) where it sits on the product, in the model file's frame. */
export function placedMesh<M extends PanelMesh>(
  mesh: M,
  at: PanelPlacement,
): M {
  const norm = (v: readonly number[]) => {
    const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
    return [v[0]! / l, v[1]! / l, v[2]! / l] as const;
  };
  const n = norm(at.normal);
  const d = at.up[0] * n[0] + at.up[1] * n[1] + at.up[2] * n[2];
  const u = norm([
    at.up[0] - d * n[0],
    at.up[1] - d * n[1],
    at.up[2] - d * n[2],
  ]);
  // Right = up × out, as x = y × z.
  const r = [
    u[1] * n[2] - u[2] * n[1],
    u[2] * n[0] - u[0] * n[2],
    u[0] * n[1] - u[1] * n[0],
  ];
  const p = mesh.positions;
  const out = new Float32Array(p.length);
  for (let i = 0; i < p.length; i += 3) {
    const [x, y, z] = [p[i]!, p[i + 1]!, p[i + 2]!];
    for (let k = 0; k < 3; k++)
      out[i + k] = at.origin[k]! + x * r[k]! + y * u[k]! + z * n[k]!;
  }
  return { ...mesh, positions: out };
}

/**
 * Columns of cells, each `levels[cell]` layers of `layerMm` from `z0` towards `direction`
 * (+1: towards the face, −1: away from it): a blended panel's magenta or gold as one solid.
 * Side walls are made a layer at a time, so every edge is shared by exactly two triangles.
 */
export function columnsMesh(
  shape: LightPanelShape,
  levels: Uint8Array,
  z0: number,
  direction: 1 | -1,
  layerMm: number,
): PanelMesh | null {
  const grid = lightGrid(shape);
  const { cols, rows } = grid;
  const cell = LIGHT_PRINT.cellMm;
  const b = new Builder(null);
  const ids = new Map<number, number>();
  const corner = (c: number, r: number, level: number) => {
    const key = (r * (cols + 1) + c) * 16 + level;
    let id = ids.get(key);
    if (id === undefined) {
      id = b.vertex(
        (c - cols / 2) * cell,
        (rows / 2 - r) * cell,
        z0 + direction * level * layerMm,
      );
      ids.set(key, id);
    }
    return id;
  };
  const level = (c: number, r: number) =>
    c < 0 || r < 0 || c >= cols || r >= rows ? 0 : levels[r * cols + c]!;
  let any = false;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const L = level(c, r);
      if (L === 0) continue;
      any = true;
      const far: [number, number, number] = [0, 0, direction];
      const near: [number, number, number] = [0, 0, -direction];
      const quad = (
        a: number,
        p: number,
        q: number,
        d: number,
        out: [number, number, number],
      ) => {
        b.facing(a, p, q, out);
        b.facing(a, q, d, out);
      };
      quad(
        corner(c, r, L),
        corner(c + 1, r, L),
        corner(c + 1, r + 1, L),
        corner(c, r + 1, L),
        far,
      );
      quad(
        corner(c, r, 0),
        corner(c + 1, r, 0),
        corner(c + 1, r + 1, 0),
        corner(c, r + 1, 0),
        near,
      );
      const sides: [
        number,
        number,
        [number, number],
        [number, number],
        [number, number, number],
      ][] = [
        [c + 1, r, [c + 1, r], [c + 1, r + 1], [1, 0, 0]],
        [c - 1, r, [c, r + 1], [c, r], [-1, 0, 0]],
        [c, r - 1, [c, r], [c + 1, r], [0, 1, 0]],
        [c, r + 1, [c + 1, r + 1], [c, r + 1], [0, -1, 0]],
      ];
      for (const [nc, nr, p, q, out] of sides) {
        const N = level(nc, nr);
        for (let k = N; k < L; k++)
          quad(
            corner(p[0], p[1], k),
            corner(q[0], q[1], k),
            corner(q[0], q[1], k + 1),
            corner(p[0], p[1], k + 1),
            out,
          );
      }
    }
  return any ? b.done() : null;
}

/** A mesh in the print's frame: face down on the bed, the relief up (a half turn about y). */
function toPrintFrame(mesh: PanelMesh): PanelMesh {
  const p = mesh.positions.slice();
  for (let i = 0; i < p.length; i += 3) {
    p[i] = -p[i]!;
    p[i + 2] = -p[i + 2]!;
  }
  return { positions: p, indices: mesh.indices };
}

/** A mesh as a binary STL. */
export function meshStl(mesh: PanelMesh, name: string): Uint8Array {
  const flat = new Float32Array(mesh.indices.length * 3);
  for (let k = 0; k < mesh.indices.length; k++) {
    const v = mesh.indices[k]!;
    flat[k * 3] = mesh.positions[v * 3]!;
    flat[k * 3 + 1] = mesh.positions[v * 3 + 1]!;
    flat[k * 3 + 2] = mesh.positions[v * 3 + 2]!;
  }
  return stlFromPositions(flat, name);
}

/** A mesh's volume (mm³). */
export function meshVolume(mesh: PanelMesh): number {
  const p = mesh.positions;
  let v = 0;
  for (let k = 0; k < mesh.indices.length; k += 3) {
    const a = mesh.indices[k]! * 3;
    const b = mesh.indices[k + 1]! * 3;
    const c = mesh.indices[k + 2]! * 3;
    v +=
      p[a]! * (p[b + 1]! * p[c + 2]! - p[b + 2]! * p[c + 1]!) -
      p[a + 1]! * (p[b]! * p[c + 2]! - p[b + 2]! * p[c]!) +
      p[a + 2]! * (p[b]! * p[c + 1]! - p[b + 1]! * p[c]!);
  }
  return v / 6;
}

/**
 * A picture panel's print parts in the print's frame, in the order the slicer should lay them
 * (later parts win where they overlap the white): the white body, then magenta and gold.
 */
export function mapPrintParts(
  map: LayerMap,
  mode: Exclude<LightMode, 'FLAT'>,
  shape: LightPanelShape,
): { role: LightRole; mesh: PanelMesh }[] {
  const { layerMm } = layerRules(mode);
  const parts: { role: LightRole; mesh: PanelMesh }[] = [
    {
      role: 'WHITE',
      mesh: toPrintFrame(bodyMesh(shape, mapThickness(map, mode))),
    },
  ];
  if (mode === 'BLENDED') {
    const magenta = columnsMesh(
      shape,
      map.magenta,
      -LIGHT_PRINT.colourMm,
      1,
      layerMm,
    );
    const gold = columnsMesh(
      shape,
      map.gold,
      -LIGHT_PRINT.colourMm,
      -1,
      layerMm,
    );
    if (magenta) parts.push({ role: 'MAGENTA', mesh: toPrintFrame(magenta) });
    if (gold) parts.push({ role: 'GOLD', mesh: toPrintFrame(gold) });
  }
  return parts;
}
