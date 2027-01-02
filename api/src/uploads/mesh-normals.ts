/** A mesh's surface: x, y, z per vertex, and a normal for each where there is one. */
export interface SmoothMesh {
  positions: Float32Array;
  normals: Int8Array;
  indices: Uint32Array;
}

/** Facets meeting flatter than this are one curved surface; sharper, an edge (radians). */
const CREASE = Math.cos(0.7);

/**
 * How light falls on a mesh: round where its facets make a curve, sharp at the edges of a letter
 * or a plate. Each vertex gets its surface's normal (signed bytes), and is doubled where
 * surfaces meet at an edge. `positions` must be welded (one vertex a place). Linear in the
 * mesh's corners: each looks only at the facets round its own vertex.
 */
export function withNormals(
  positions: Float32Array,
  indices: Uint32Array,
): SmoothMesh {
  const facets = facetNormals(positions, indices);
  const vertices = positions.length / 3;
  // The corners round each vertex, one list after another.
  const starts = new Uint32Array(vertices + 1);
  for (const v of indices) starts[v + 1]!++;
  for (let v = 0; v < vertices; v++) starts[v + 1]! += starts[v]!;
  const filled = starts.slice();
  const round = new Uint32Array(indices.length);
  for (let c = 0; c < indices.length; c++) round[filled[indices[c]!]!++] = c;

  const outIndices = new Uint32Array(indices.length);
  const from: number[] = [];
  const normals: number[] = [];
  for (let v = 0; v < vertices; v++) {
    // This vertex's copies made so far: one per surface that meets here.
    const first = from.length;
    for (let i = starts[v]!; i < starts[v + 1]!; i++) {
      const corner = round[i]!;
      const n = surfaceNormal(
        facets,
        round,
        starts[v]!,
        starts[v + 1]!,
        corner,
      );
      let at = first;
      while (
        at < from.length &&
        (normals[at * 3] !== n[0] ||
          normals[at * 3 + 1] !== n[1] ||
          normals[at * 3 + 2] !== n[2])
      )
        at++;
      if (at === from.length) {
        from.push(v);
        normals.push(...n);
      }
      outIndices[corner] = at;
    }
  }
  const outPositions = new Float32Array(from.length * 3);
  from.forEach((v, i) =>
    outPositions.set(positions.subarray(v * 3, v * 3 + 3), i * 3),
  );
  return {
    positions: outPositions,
    normals: Int8Array.from(normals),
    indices: outIndices,
  };
}

/** Each facet's normal, as long as its area (twice): large facets count for more. */
function facetNormals(
  positions: Float32Array,
  indices: Uint32Array,
): Float64Array {
  const out = new Float64Array(indices.length);
  for (let t = 0; t < indices.length; t += 3) {
    const a = indices[t]! * 3;
    const b = indices[t + 1]! * 3;
    const c = indices[t + 2]! * 3;
    const ux = positions[b]! - positions[a]!;
    const uy = positions[b + 1]! - positions[a + 1]!;
    const uz = positions[b + 2]! - positions[a + 2]!;
    const vx = positions[c]! - positions[a]!;
    const vy = positions[c + 1]! - positions[a + 1]!;
    const vz = positions[c + 2]! - positions[a + 2]!;
    out[t] = uy * vz - uz * vy;
    out[t + 1] = uz * vx - ux * vz;
    out[t + 2] = ux * vy - uy * vx;
  }
  return out;
}

/** The normal at one corner: of its facet and those round the vertex it runs smoothly into. */
function surfaceNormal(
  facets: Float64Array,
  round: Uint32Array,
  start: number,
  end: number,
  corner: number,
): [number, number, number] {
  const own = corner - (corner % 3);
  const [ox, oy, oz] = [facets[own]!, facets[own + 1]!, facets[own + 2]!];
  const ownLength = Math.hypot(ox, oy, oz);
  let [x, y, z] = [0, 0, 0];
  for (let i = start; i < end; i++) {
    const f = round[i]! - (round[i]! % 3);
    const [fx, fy, fz] = [facets[f]!, facets[f + 1]!, facets[f + 2]!];
    const along = ox * fx + oy * fy + oz * fz;
    if (along < CREASE * ownLength * Math.hypot(fx, fy, fz)) continue;
    x += fx;
    y += fy;
    z += fz;
  }
  const k = 127 / (Math.hypot(x, y, z) || 1);
  return [Math.round(x * k), Math.round(y * k), Math.round(z * k)];
}
