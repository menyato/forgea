import { describe, expect, it } from 'vitest';
import { withNormals } from './mesh-normals.js';

/** Two triangles sharing the edge from (0,0,0) to (0,1,0), the second turned by `angle`. */
const fold = (angle: number) =>
  withNormals(
    Float32Array.from([
      0,
      0,
      0,
      0,
      1,
      0,
      -1,
      0,
      0,
      Math.cos(angle),
      0,
      -Math.sin(angle),
    ]),
    Uint32Array.from([0, 1, 2, 0, 3, 1]),
  );

describe('withNormals', () => {
  it('runs light smoothly over a gentle fold: its two shared corners stay one vertex', () => {
    const mesh = fold(0.3);
    expect(mesh.positions.length / 3).toBe(4);
  });

  it('keeps a sharp edge sharp: its shared corners are doubled, each flat on its side', () => {
    const mesh = fold(Math.PI / 2);
    expect(mesh.positions.length / 3).toBe(6);
    const normals = new Set(
      Array.from(
        { length: 6 },
        (_, v) =>
          `${[...mesh.normals.subarray(v * 3, v * 3 + 3)].map((n) => n + 0)}`,
      ),
    );
    expect(normals.size).toBe(2);
  });

  it('keeps every triangle where it was', () => {
    const { positions, indices } = fold(1.2);
    const at = (c: number) => [
      ...positions.subarray(indices[c]! * 3, indices[c]! * 3 + 3),
    ];
    expect([at(0), at(1), at(2)]).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [-1, 0, 0],
    ]);
  });
});
