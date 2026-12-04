import { describe, expect, it } from 'vitest';
import { reelForColour, sameFilament } from './filaments.js';

const reel = (material: string, colour: string, swatchHex: string | null) => ({
  material,
  colour,
  swatchHex,
});
const shelf = [
  reel('PLA', 'eSUN HS PLA+ (Grass Green)', '#61c680'),
  reel('PLA', 'eSUN PLA+ (Fire Engine Red)', '#c8102e'),
  reel('PLA', 'Black', '#1c1c1c'),
  reel('PETG', 'Matte Silver', '#878787'),
  reel('PETG', 'Creat3D PETG (Gold)', '#c9a227'),
  reel('PETG', 'Black', '#1c1c1c'),
  reel('PLA', '', null),
];

describe('sameFilament', () => {
  it('matches the family, never another', () => {
    expect(sameFilament('PLA', { code: 'PLA' })).toBe(true);
    expect(sameFilament('PLA Matte', { code: 'PLA' })).toBe(true);
    expect(sameFilament('PETG', { code: 'PLA' })).toBe(false);
    expect(sameFilament(null, { code: 'PETG' })).toBe(true);
  });
});

describe('reelForColour', () => {
  it('takes each colour from the filament it was sliced for, whatever the material asked', () => {
    // The elbow goniometer, asked for in PETG: green and red PLA+, a silver PETG box.
    const pick = (hex: string, type: string) =>
      reelForColour({ colour: '', hex, type }, shelf, 'PETG')?.colour;
    expect(pick('#61c680', 'PLA')).toBe('eSUN HS PLA+ (Grass Green)');
    expect(pick('#c8102e', 'PLA')).toBe('eSUN PLA+ (Fire Engine Red)');
    expect(pick('#b4b6b8', 'PETG')).toBe('Matte Silver');
  });

  it("a colour that doesn't say its filament prints from the chosen material", () => {
    const r = reelForColour({ colour: 'Black', hex: '#1c1c1c' }, shelf, 'PETG');
    expect(r?.material).toBe('PETG');
  });

  it('picks the same reel whatever material was chosen', () => {
    const c = { colour: '', hex: '#b4b6b8', type: 'PETG' };
    expect(reelForColour(c, shelf, 'PLA')).toBe(
      reelForColour(c, shelf, 'PETG'),
    );
  });

  it('takes the chosen material when it fits, else the one named after the filament', () => {
    const more = [
      reel('PLA-MATTE', 'Red', '#aa2222'),
      reel('PLA', 'Red', '#aa2222'),
    ];
    const c = { colour: 'Red', hex: '#aa2222', type: 'PLA' };
    expect(reelForColour(c, more, 'PLA-MATTE')).toBe(more[0]);
    expect(reelForColour(c, more, 'PETG')).toBe(more[1]);
    expect(reelForColour(c, more, 'PLA')).toBe(more[1]);
  });

  it('finds none when no reel is of that filament', () => {
    expect(
      reelForColour(
        { colour: 'Black', hex: '#000000', type: 'ASA' },
        shelf,
        'PLA',
      ),
    ).toBeUndefined();
  });
});
