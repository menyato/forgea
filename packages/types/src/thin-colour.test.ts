import { describe, expect, it } from 'vitest';
import { thinColour } from './thin-colour.js';

describe('A thin layer with the light off', () => {
  it('is a grey where it is black, lighter than the letters beside it', () => {
    const [r] = thinColour([0.0116, 0.0116, 0.0116], '#615d54');
    expect(r).toBeGreaterThan(0.05);
    expect(r).toBeLessThan(0.12);
  });

  it('leaves white and gold as their filament is', () => {
    const white = [0.89, 0.89, 0.85] as const;
    const gold = [0.66, 0.36, 0.07] as const;
    expect(thinColour(white, '#fff4df')).toEqual([...white]);
    expect(thinColour(gold, '#dd8917')).toEqual([...gold]);
  });
});
