// A binary STL writer with no 3D library, shared by the text and light-panel print files.

/** A binary STL from triangle corners (x, y, z each, mm), as slicers read it. */
export function stlFromPositions(
  positions: ArrayLike<number>,
  name: string,
): Uint8Array {
  const p = {
    getX: (i: number) => positions[i * 3]!,
    getY: (i: number) => positions[i * 3 + 1]!,
    getZ: (i: number) => positions[i * 3 + 2]!,
  };
  const triangles = Math.floor(positions.length / 9);
  const out = new DataView(new ArrayBuffer(84 + triangles * 50));
  const header = new TextEncoder().encode(`Forgea ${name}`.slice(0, 80));
  new Uint8Array(out.buffer).set(header, 0);
  out.setUint32(80, triangles, true);
  let o = 84;
  for (let t = 0; t < triangles; t++) {
    const i = t * 3;
    const a = [p.getX(i), p.getY(i), p.getZ(i)];
    const b = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)];
    const c = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)];
    const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
    const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const n = [
      u[1]! * w[2]! - u[2]! * w[1]!,
      u[2]! * w[0]! - u[0]! * w[2]!,
      u[0]! * w[1]! - u[1]! * w[0]!,
    ];
    const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    for (const value of [...n.map((x) => x / len), ...a, ...b, ...c]) {
      out.setFloat32(o, value, true);
      o += 4;
    }
    out.setUint16(o, 0, true);
    o += 2;
  }
  return new Uint8Array(out.buffer);
}
