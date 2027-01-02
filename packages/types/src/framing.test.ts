import { describe, expect, it } from 'vitest';
import { cameraAt, framing } from './framing.js';

const keychain = { x: 60, y: 4, z: 20 };
const figure = { x: 43, y: 79, z: 35 };

describe('How a model is looked at', () => {
  it('sees a flat piece from above and a tall one nearly straight on', () => {
    expect(framing({ size: keychain }, 30, 1).tilt).toBeGreaterThan(0.8);
    expect(framing({ size: figure }, 30, 1).tilt).toBeLessThan(0.3);
    expect(framing({ size: figure, eyeLevel: true }, 30, 1).tilt).toBeLessThan(
      0.2,
    );
  });

  it('keeps the whole piece in the picture, whatever its shape', () => {
    for (const size of [keychain, figure])
      for (const aspect of [0.7, 1, 1.8]) {
        const f = framing({ size }, 30, aspect);
        const half = Math.tan((30 * Math.PI) / 360) * f.distance;
        const radius = Math.hypot(size.x, size.z) / 2;
        expect(half * aspect).toBeGreaterThan(radius);
        expect(half).toBeGreaterThan((size.y / 2) * Math.cos(f.tilt));
      }
  });

  it('stands at its distance, however far round it is turned', () => {
    const f = framing({ size: figure }, 30, 1);
    for (const turned of [0, 1, 3])
      expect(Math.hypot(...cameraAt(f, turned))).toBeCloseTo(f.distance, 6);
  });
});
