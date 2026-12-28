import { BoxGeometry, Mesh, SphereGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { smoothed } from './smoothed';

const normals = (o: Mesh) => {
  const mesh = smoothed(o).children[0] as Mesh;
  const [p, n] = ['position', 'normal'].map((k) =>
    mesh.geometry.getAttribute(k),
  );
  return Array.from({ length: p!.count }, (_, i) => ({
    at: new Vector3().fromBufferAttribute(p!, i),
    n: new Vector3().fromBufferAttribute(n!, i),
  }));
};

describe('A light copy, smoothed', () => {
  it('shades a ball round, as large as it is', () => {
    const ball = new Mesh(new SphereGeometry(1, 16, 12));
    ball.scale.set(0.02, 0.02, 0.02);
    for (const { at, n } of normals(ball))
      expect(n.dot(at.clone().normalize())).toBeGreaterThan(0.97);
  });

  it('keeps the edges of a box, in millimetres', () => {
    const box = normals(new Mesh(new BoxGeometry(0.01, 0.01, 0.01)));
    for (const { at, n } of box) {
      expect(Math.max(...n.toArray().map(Math.abs))).toBeCloseTo(1, 5);
      expect(Math.abs(at.x)).toBeCloseTo(5, 4);
    }
  });
});
