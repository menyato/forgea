import { describe, expect, it } from 'vitest';
import {
  isPrintProfile,
  layersOf,
  type PrintProfile,
  profileExtra,
  purgeBetween,
} from './print-profile.js';

const RED = '#c02020';
const WHITE = '#f5f5f5';
const BLACK = '#1c1c1c';

/** One gram a change and one a nozzle change, nothing for what is flushed: easy to count. */
const profile = (more: Partial<PrintProfile> = {}): PrintProfile => ({
  version: 1,
  layers: 10,
  right: '#000001',
  start: { Hat: 'None' },
  weights: {
    grams: { flushed: 0, change: 1, nozzle: 0 },
    hours: { flushed: 0, change: 0, nozzle: 1 },
  },
  values: { Hat: { Beanie: { grams: 0.5, hours: 0.25 } } },
  pieces: [
    { hex: '#aa0000', runs: [0, 10] },
    { hex: '#bb0000', runs: [0, 4] },
    { hex: '#cc0000', runs: [6, 10], wear: { Hat: ['Beanie'] } },
  ],
  ...more,
});
const start = { '#aa0000': RED, '#bb0000': RED, '#cc0000': RED };

describe('profileExtra', () => {
  it('adds nothing to the starting shape in its own colours', () => {
    expect(
      profileExtra(
        profile(),
        { picked: { Hat: 'None' }, colours: start },
        start,
      ),
    ).toEqual({ grams: 0, hours: 0 });
  });

  it('counts a change for each layer two colours share', () => {
    // Four layers of red and white: it starts each in the colour the last one ended in, and the
    // rest is red again.
    const { grams } = profileExtra(
      profile(),
      { picked: {}, colours: { ...start, '#bb0000': WHITE } },
      start,
    );
    expect(grams).toBeGreaterThanOrEqual(4);
    expect(grams).toBeLessThanOrEqual(5);
  });

  it("adds a choice's own plastic and time, and the layers it brings", () => {
    const worn = { picked: { Hat: 'Beanie' }, colours: start };
    expect(profileExtra(profile(), worn, start)).toEqual({
      grams: 0.5,
      hours: 0.25,
    });
    const white = { ...worn, colours: { ...start, '#cc0000': WHITE } };
    expect(profileExtra(profile(), white, start).grams).toBeGreaterThan(4);
  });

  it('changes nozzles instead of filament for the colour on the second one', () => {
    const { grams, hours } = profileExtra(
      profile({ right: '#bb0000' }),
      { picked: {}, colours: { ...start, '#bb0000': WHITE } },
      start,
    );
    expect(grams).toBe(0);
    expect(hours).toBeGreaterThan(3);
  });

  it('counts the layers a name is printed in', () => {
    const plain = { picked: {}, colours: start };
    const grams = (hex: string) =>
      profileExtra(
        profile(),
        { ...plain, added: [{ hex, runs: layersOf(0.4, 0.75) }] },
        start,
      ).grams;
    // Layers 2 to 5 (0.32 to 0.80 mm): a change in each, and back.
    expect(layersOf(0.4, 0.75)).toEqual([2, 6]);
    expect(grams(BLACK)).toBeGreaterThanOrEqual(4);
    expect(grams(BLACK)).toBeLessThanOrEqual(5);
    expect(grams(RED)).toBe(0);
  });

  it('leaves out the layers another choice covers', () => {
    const covered = profile({
      pieces: [
        { hex: '#aa0000', runs: [0, 10] },
        {
          hex: '#bb0000',
          runs: [0, 8],
          less: { Hat: { Beanie: [0, 8] } },
        },
      ],
    });
    const colours = { ...start, '#bb0000': WHITE };
    expect(
      profileExtra(covered, { picked: { Hat: 'Beanie' }, colours }, start)
        .grams,
    ).toBe(0.5);
    expect(
      profileExtra(covered, { picked: {}, colours }, start).grams,
    ).toBeGreaterThan(7);
  });
});

describe('purgeBetween', () => {
  it('takes the most into a lighter colour', () => {
    expect(purgeBetween(WHITE, BLACK)).toBe(140);
    expect(purgeBetween(BLACK, WHITE)).toBeGreaterThan(550);
  });
});

describe('isPrintProfile', () => {
  it('accepts a whole one only', () => {
    expect(isPrintProfile(profile())).toBe(true);
    for (const wrong of [
      null,
      [],
      { ...profile(), version: 2 },
      { ...profile(), layers: 1e9 },
      { ...profile(), right: 'red' },
      { ...profile(), weights: { grams: { flushed: 1 }, hours: {} } },
      { ...profile(), values: { Hat: { Beanie: { grams: '1' } } } },
      { ...profile(), pieces: [] },
      { ...profile(), pieces: [{ hex: '#aa0000', runs: [0] }] },
      { ...profile(), pieces: [{ hex: '#aa0000', runs: [0, 2], wear: [] }] },
    ])
      expect(isPrintProfile(wrong)).toBe(false);
  });
});
