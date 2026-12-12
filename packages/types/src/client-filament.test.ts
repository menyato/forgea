import { describe, expect, it } from 'vitest';
import {
  clientColourNames,
  clientFilamentList,
  filamentToSend,
  unknownColours,
  withClientColours,
} from './client-filament.js';

// The puzzle heart of 2026-12-12: the client's three PETG colours, the studio's gold.
const heart = {
  colours: [
    { colour: 'White', hex: '#faf7f2', grams: '61', type: 'PETG' },
    { colour: 'Magenta', hex: '#a810b3', grams: '32', type: 'PETG' },
    { colour: 'Violet', hex: '#7c0fbf', grams: '30', type: 'PETG' },
    { colour: 'Gold', hex: '#d4af37', grams: '5', type: 'PETG' },
  ],
};
const margin = { clientFilamentExtraPercent: 25, clientFilamentExtraGrams: 10 };

describe('client filament', () => {
  it('marks exactly the colours named, and unmarks the rest', () => {
    const marked = withClientColours(heart, ['White', 'Magenta', 'Violet']);
    expect(clientColourNames(marked)).toEqual(['White', 'Magenta', 'Violet']);
    expect(clientColourNames(withClientColours(marked, ['Gold']))).toEqual([
      'Gold',
    ]);
    expect(clientColourNames(withClientColours(marked, []))).toEqual([]);
    expect(unknownColours(heart, ['White', 'Teal'])).toEqual(['Teal']);
  });

  it('asks for the grams and a restart margin, in whole 5 g', () => {
    const send = filamentToSend(
      withClientColours(heart, ['White', 'Magenta', 'Violet']),
      1,
      margin,
    );
    expect(send.map((s) => [s.colour, s.grams, s.sendAtLeast])).toEqual([
      ['White', '61.0', '80'], // 61 + 25 % = 76.3
      ['Magenta', '32.0', '45'], // 32 + 10 g (more than 25 %)
      ['Violet', '30.0', '40'],
    ]);
    expect(send[0]).toMatchObject({ hex: '#faf7f2', type: 'PETG' });
  });

  it('counts every piece, and nothing when the shop gives every colour', () => {
    const two = filamentToSend(withClientColours(heart, ['Gold']), 2, margin);
    expect(two).toEqual([
      expect.objectContaining({ grams: '10.0', sendAtLeast: '20' }),
    ]);
    expect(filamentToSend(heart, 3, margin)).toEqual([]);
    expect(filamentToSend(null, 1, margin)).toEqual([]);
    // Exactly on a step stays there.
    expect(
      filamentToSend(withClientColours(heart, ['White']), 1, {
        clientFilamentExtraPercent: 0,
        clientFilamentExtraGrams: 4,
      })[0]?.sendAtLeast,
    ).toBe('65');
  });

  it('says what to send, naming the line when there are several', () => {
    const clientFilament = filamentToSend(
      withClientColours(heart, ['White']),
      1,
      margin,
    );
    const one = [{ description: 'Puzzle heart', clientFilament }];
    expect(clientFilamentList(one)).toEqual([
      'White (PETG): uses 61.0 g, please send at least 80 g',
    ]);
    expect(
      clientFilamentList([
        ...one,
        { description: 'Pen holder', clientFilament: [] },
      ]),
    ).toEqual([
      'Puzzle heart: White (PETG): uses 61.0 g, please send at least 80 g',
    ]);
  });
});
