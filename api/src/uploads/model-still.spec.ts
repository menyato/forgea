import { Document } from '@gltf-transform/core';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { stillOf } from './model-still.js';

/** A red square plate facing the viewer, as one named part. */
function plate(colour: [number, number, number]): Document {
  const document = new Document();
  const buffer = document.createBuffer();
  const primitive = document
    .createPrimitive()
    .setAttribute(
      'POSITION',
      document
        .createAccessor()
        .setType('VEC3')
        .setArray(Float32Array.from([-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0]))
        .setBuffer(buffer),
    )
    .setIndices(
      document
        .createAccessor()
        .setType('SCALAR')
        .setArray(Uint16Array.from([0, 1, 2, 0, 2, 3]))
        .setBuffer(buffer),
    )
    .setMaterial(document.createMaterial().setBaseColorFactor([...colour, 1]));
  document
    .createScene()
    .addChild(
      document
        .createNode('bar')
        .setMesh(document.createMesh().addPrimitive(primitive)),
    );
  return document;
}

async function pixels(webp: Uint8Array) {
  const { data, info } = await sharp(webp)
    .raw()
    .toBuffer({ resolveWithObject: true });
  return {
    info,
    at: (x: number, y: number) => {
      const i = (Math.round(y * info.height) * info.width + x * info.width) * 4;
      return [...data.subarray(i, i + 4)];
    },
  };
}

describe('stillOf', () => {
  it('draws the model in its own colour, the piece in the middle on a clear background', async () => {
    const webp = await stillOf(plate([0.8, 0.02, 0.02]));
    const { info, at } = await pixels(webp);
    expect([info.width, info.height, info.channels]).toEqual([720, 720, 4]);
    const [r, g, b, a] = at(0.5, 0.5);
    expect(a).toBe(255);
    expect(r!).toBeGreaterThan(150);
    expect(Math.max(g!, b!)).toBeLessThan(r! / 2);
    expect(at(0, 0)[3]).toBe(0);
    // What a card costs a phone.
    expect(webp.byteLength).toBeLessThan(40_000);
  });

  it('shows a dark part that light comes through lighter than its filament', async () => {
    const dark = plate([0.01, 0.01, 0.01]);
    const plain = (await pixels(await stillOf(dark))).at(0.5, 0.5);
    const lit = await stillOf(dark, [{ part: 'bar', colour: '#ffffff' }]);
    expect((await pixels(lit)).at(0.5, 0.5)[0]!).toBeGreaterThan(
      plain[0]! + 30,
    );
  });

  it('refuses a model with nothing to draw', async () => {
    await expect(stillOf(new Document())).rejects.toThrow(/no surface/);
  });
});
