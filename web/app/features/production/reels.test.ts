import { describe, expect, it } from 'vitest';
import { reelsOf } from './reels';

describe('reelsOf', () => {
  const reel = { id: 'w', material: 'PLA', colour: 'White' };

  it('names every reel picked for a 3MF line', () => {
    expect(
      reelsOf({
        reel,
        picked: [
          { material: 'PLA', colour: 'White' },
          { material: 'PLA', colour: 'Magenta' },
        ],
        clientsOwn: false,
      }),
    ).toBe('PLA · White + PLA · Magenta');
  });

  it("names the run's own reel otherwise, or none yet", () => {
    expect(reelsOf({ reel, picked: [], clientsOwn: false })).toBe(
      'PLA · White',
    );
    expect(reelsOf({ reel: null, picked: [], clientsOwn: false })).toBeNull();
  });

  it("says when all of it is the client's own filament", () => {
    expect(reelsOf({ reel: null, picked: [], clientsOwn: true })).toBe(
      "the client's own filament",
    );
  });
});
