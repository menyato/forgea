import { describe, expect, it } from 'vitest';
import {
  choicesFor,
  coloursUsed,
  fitColours,
  startingChoice,
} from './parts.js';

const choices = [
  { label: 'Black', swatchHex: '#1c1c1c', stockItemId: 'reel-black' },
  { label: 'White', swatchHex: '#f5f5f5', stockItemId: null },
  { label: 'Pink', swatchHex: '#d6338a', stockItemId: 'reel-magenta' },
  { label: 'Plain', swatchHex: null },
];

describe('startingChoice', () => {
  it("is the owner's pick when there is one", () => {
    expect(
      startingChoice(choices, {
        startsAs: 'white',
        colour: 'Black',
        hex: '#000000',
      })?.label,
    ).toBe('White');
  });

  it('else the choice printed from the same filament', () => {
    expect(
      startingChoice(choices, {
        startsAs: null,
        colour: 'eSUN HS PLA+ (Magenta)',
        hex: '#000000',
        stockItemId: 'reel-magenta',
      })?.label,
    ).toBe('Pink');
  });

  it('else the one named like it, else the closest to the file colour', () => {
    expect(
      startingChoice(choices, { colour: 'black', hex: '#ffffff' })?.label,
    ).toBe('Black');
    expect(
      startingChoice(choices, {
        startsAs: 'Gone',
        colour: 'Elegoo PLA Matte (White)',
        hex: '#ffffff',
        stockItemId: 'reel-white',
      })?.label,
    ).toBe('White');
    expect(
      startingChoice(choices, { colour: 'Rose', hex: '#e0457f' })?.label,
    ).toBe('Pink');
  });

  it('else the first; nothing to choose from gives nothing', () => {
    expect(
      startingChoice([{ label: 'A', swatchHex: null }], {
        colour: 'x',
        hex: 'not a colour',
      })?.label,
    ).toBe('A');
    expect(startingChoice([], { colour: 'x', hex: '#000000' })).toBeUndefined();
  });
});

describe('fitColours', () => {
  const looks: Record<string, string> = {
    white: '#f2f2ee',
    black: '#1c1c1c',
    beige: '#e8dbb7',
    brown: '#7d6556',
    red: '#c12e1f',
    green: '#61c680',
  };
  const rule = {
    fixed: ['white', 'black'],
    max: 4,
    hexOf: (v: string) => looks[v],
  };
  const figure = [
    { id: 'skin', value: 'beige', detail: false },
    { id: 'hijab', value: 'brown', detail: false },
    { id: 'clothes', value: 'white', detail: false },
    { id: 'lips', value: 'brown', detail: true },
  ];
  const values = (parts: ReturnType<typeof fitColours>) =>
    parts && Object.fromEntries(parts.map((p) => [p.id, p.value]));

  it('changes just the part while the print has room', () => {
    expect(values(fitColours(figure, 'clothes', 'black', rule))).toEqual({
      skin: 'beige',
      hijab: 'brown',
      clothes: 'black',
      lips: 'brown',
    });
  });

  it('moves the small parts to the closest colour left when the print is full', () => {
    expect(values(fitColours(figure, 'hijab', 'red', rule))).toEqual({
      skin: 'beige',
      hijab: 'red',
      clothes: 'white',
      lips: 'red',
    });
  });

  it('says no when a large part would have to change', () => {
    expect(fitColours(figure, 'clothes', 'green', rule)).toBeNull();
  });

  it('keeps a small part in the colour just chosen for it, or says no', () => {
    expect(fitColours(figure, 'lips', 'red', rule)).toBeNull();
  });

  it('has no limit without one', () => {
    expect(
      fitColours(figure, 'clothes', 'green', { ...rule, max: null }),
    ).toHaveLength(4);
  });

  it('counts the colours that never change', () => {
    expect(coloursUsed(figure, rule.fixed)).toBe(4);
  });
});

describe('a part with colours of its own', () => {
  const shelf = [
    { label: 'White', swatchHex: '#f5f5f5' },
    { label: 'Beige', swatchHex: '#e8dbb7' },
    { label: 'Light Brown', swatchHex: '#c8a27c' },
    { label: 'Grass Green', swatchHex: '#3fa535' },
  ];
  const skin = {
    colour: 'White',
    hex: '#f5f5f5',
    choices: ['beige', 'Light Brown'],
  };
  const labels = (c: readonly { label: string }[]) => c.map((x) => x.label);

  it('offers those only, and every one without a list', () => {
    expect(labels(choicesFor(shelf, skin))).toEqual(['Beige', 'Light Brown']);
    expect(choicesFor(shelf, { ...skin, choices: [] })).toHaveLength(4);
  });

  it('starts in one of them', () => {
    expect(startingChoice(shelf, skin)?.label).toBe('Beige');
  });

  it('never opens up to every colour when its own are gone', () => {
    const gone = { ...skin, colour: 'Beige', choices: ['Olive'] };
    expect(labels(choicesFor(shelf, gone))).toEqual(['Beige']);
  });

  it('follows a full print only into a colour it comes in', () => {
    const looks: Record<string, string> = {
      beige: '#e8dbb7',
      brown: '#c8a27c',
      green: '#3fa535',
    };
    const rule = { fixed: [], max: 2, hexOf: (v: string) => looks[v] };
    const figure = [
      { id: 'skin', value: 'beige', detail: false },
      { id: 'hijab', value: 'brown', detail: false },
      { id: 'lips', value: 'brown', detail: true, allowed: ['beige', 'brown'] },
    ];
    expect(fitColours(figure, 'hijab', 'green', rule)?.[2]?.value).toBe(
      'beige',
    );
    const only = figure.map((p) =>
      p.id === 'lips' ? { ...p, allowed: ['brown'] } : p,
    );
    expect(fitColours(only, 'hijab', 'green', rule)).toBeNull();
  });
});
