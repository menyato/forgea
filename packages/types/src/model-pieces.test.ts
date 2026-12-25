import { describe, expect, it } from 'vitest';
import { isWorn, type ModelPieces, wornChoices } from './model-pieces.js';

const pieces: ModelPieces = {
  start: { Nose: 'Button', Glasses: 'None' },
  choices: { Nose: ['Button', 'Wide'], Glasses: ['None', 'Round'] },
};

describe('swappable pieces', () => {
  it('starts as the file says and changes only what is picked', () => {
    expect(wornChoices(pieces)).toEqual({ Nose: 'Button', Glasses: 'None' });
    expect(wornChoices(pieces, { Glasses: 'Round', Size: '7 cm' })).toEqual({
      Nose: 'Button',
      Glasses: 'Round',
    });
  });

  it('keeps the starting piece for a value the file does not know', () => {
    expect(wornChoices(pieces, { Nose: 'Renamed' })['Nose']).toBe('Button');
  });

  it('shows a piece only with every choice it names', () => {
    const worn = wornChoices(pieces, { Nose: 'Wide' });
    expect(isWorn({}, worn)).toBe(true);
    expect(isWorn({ Nose: ['Wide'] }, worn)).toBe(true);
    expect(isWorn({ Nose: ['Button'] }, worn)).toBe(false);
    expect(isWorn({ Nose: ['Wide'], Glasses: ['Round'] }, worn)).toBe(false);
  });
});
