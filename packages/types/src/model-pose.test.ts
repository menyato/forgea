import { describe, expect, it } from 'vitest';
import {
  formsMoved,
  isModelForms,
  type ModelForms,
  poseOf,
} from './model-pose.js';

// As figtool/pose.py writes them.
const FORMS: ModelForms = {
  axis: [0, 1],
  pivot: 36,
  bend: [29, 41],
  choices: {
    'Head pose': {
      Straight: {},
      'Turned left': { turn: -20 },
      All: { turn: 10, tilt: 8, nod: 9 },
    },
    'Face shape': {
      Oval: {},
      Round: {
        wide: [
          [33, 1],
          [38, 1.045],
          [43, 1.075],
          [48, 1.06],
          [54, 1.02],
          [58, 1],
        ],
      },
    },
  },
};
const CHEEK_AND_NECK = [5, -8, 45, 5, -8, 34];

const moved = (worn: Record<string, string>, forms = FORMS, at = [0, 0, 0]) => {
  const p = Float64Array.from(CHEEK_AND_NECK, (v, i) => v + at[i % 3]!);
  poseOf(forms, worn)?.(p);
  return [...p].map((v, i) => v - at[i % 3]!);
};
const near = (got: number[], want: number[]) =>
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 3));

describe('poseOf', () => {
  it('gives the numbers Figurine Maker slices with (tests/test_pose.py)', () => {
    near(
      moved({ 'Head pose': 'Turned left', 'Face shape': 'Round' }),
      [1.9445, -9.2853, 45.0, 3.8232, -8.5831, 34.0],
    );
    near(
      moved({ 'Head pose': 'All' }),
      [7.5865, -5.259, 45.501, 5.5028, -7.7603, 34.2745],
    );
  });

  it('leaves a straight, oval head alone, and a model without forms', () => {
    expect(
      poseOf(FORMS, { 'Head pose': 'Straight', 'Face shape': 'Oval' }),
    ).toBeNull();
    expect(poseOf(FORMS, { 'Head pose': 'Upside down' })).toBeNull();
    expect(poseOf(undefined, {})).toBeNull();
  });

  it('does the same wherever the model stands', () => {
    const at = [105, 100, 2] as const;
    const worn = { 'Head pose': 'All', 'Face shape': 'Round' };
    near(moved(worn, formsMoved(FORMS, at), [...at]), moved(worn));
  });
});

describe('isModelForms', () => {
  it('takes only whole ones', () => {
    expect(isModelForms(FORMS)).toBe(true);
    expect(isModelForms({ ...FORMS, bend: [41, 29] })).toBe(false);
    expect(isModelForms({ ...FORMS, axis: ['0', 1] })).toBe(false);
    expect(
      isModelForms({ ...FORMS, choices: { a: { b: { wide: [[1, 1]] } } } }),
    ).toBe(false);
  });
});
