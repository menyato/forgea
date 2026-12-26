import type { ProductDetail, ProductOption } from '@forgea/types';
import { describe, expect, it } from 'vitest';
import {
  choose,
  designIn,
  designQuery,
  isWearing,
  optionsFor,
  pickedPieces,
  startingWith,
  surprise,
  wearing,
} from './part-colours';

const colours = ['white', 'black', 'blue', 'red'].map((id) => ({
  id,
  label: id,
  swatchHex: '#111111',
}));
const part = (name: string, start: string, extra = {}) => ({
  groupId: name,
  name,
  recolours: `#${name}`,
  defaultValueId: start,
  choices: colours,
  ...extra,
});
/** A figure with a hat to put on; one print takes three colours. */
const figure = {
  options: [
    {
      groupId: 'style',
      name: 'Hair style',
      defaultValueId: 'short',
      choices: [
        { id: 'short', label: 'Short' },
        { id: 'beanie', label: 'Beanie' },
      ],
    },
    part('Skin', 'white'),
    part('Hair', 'black'),
    part('Clothes', 'red'),
    part('Hat', 'blue', {
      shownFor: { groupId: 'style', valueIds: ['beanie'] },
    }),
  ] as unknown as ProductOption[],
  colouring: { file: [], fixed: ['white'], max: 3 },
} as unknown as ProductDetail;
const style = figure.options[0]!;
const clothes = figure.options.find((o) => o.name === 'Clothes')!;
const names = (choices: Parameters<typeof optionsFor>[1]) =>
  optionsFor(figure, choices).map((o) => o.name);

describe('a figure made to one’s own taste', () => {
  const start = startingWith(figure, null);

  it('offers a colour for the hat only with the hat on', () => {
    expect(names(start)).not.toContain('Hat');
    expect(names(choose(figure, start, style, 'beanie')!)).toContain('Hat');
  });

  it('names the shapes picked, never the colours', () => {
    expect(pickedPieces(figure, start)).toEqual({ 'Hair style': 'Short' });
  });

  it('puts the hat on in a colour the print already takes when it is full', () => {
    const on = choose(figure, start, style, 'beanie')!;
    expect(['white', 'black', 'red']).toContain(on['Hat']);
    // Room for one more: the hat keeps its own colour.
    const room = choose(figure, start, clothes, 'black')!;
    expect(choose(figure, room, style, 'beanie')!['Hat']).toBe('blue');
  });

  it('does not count a hat that is off among the colours', () => {
    expect(choose(figure, start, clothes, 'blue')).toMatchObject({
      Clothes: 'blue',
    });
  });

  it('makes room for a part whose own colours the print has none of', () => {
    const cheeks = {
      ...figure,
      options: [
        ...figure.options.slice(0, 3),
        part('Lips', 'blue', { detail: true }),
        part('Cheeks', 'red', {
          detail: true,
          choices: [colours[3]],
          shownFor: { groupId: 'style', valueIds: ['beanie'] },
        }),
      ],
    } as unknown as ProductDetail;
    const on = choose(cheeks, startingWith(cheeks, null), style, 'beanie')!;
    expect(on['Cheeks']).toBe('red');
    expect(['white', 'black', 'red']).toContain(on['Lips']);
  });

  it('makes up designs that a print can take', () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const made = Array.from({ length: 200 }, () =>
      surprise(figure, start, random),
    );
    for (const c of made) {
      const used = optionsFor(figure, c)
        .filter((o) => o.recolours)
        .map((o) => c[o.groupId]!);
      expect(new Set(['white', ...used]).size).toBeLessThanOrEqual(3);
    }
    expect(new Set(made.map((c) => c['style']))).toEqual(
      new Set(['short', 'beanie']),
    );
    expect(new Set(made.map((c) => JSON.stringify(c))).size).toBeGreaterThan(9);
  });

  it('brings the shapes along to another figure of the family', () => {
    const there = startingWith(figure, { 'Hair style': 'Beanie', Skin: 'red' });
    expect(there).toMatchObject({ style: 'beanie', Skin: 'red' });
  });

  it('wears a ready-made look, its colours too when the print is full', () => {
    const picks = { 'Hair style': 'Beanie', Clothes: 'blue', Hat: 'blue' };
    const look = { group: 'Look', name: 'Winter', picks };
    const on = wearing(figure, start, picks);
    expect(on).toMatchObject({ style: 'beanie', Clothes: 'blue', Hat: 'blue' });
    expect(isWearing(figure, on, look)).toBe(true);
    expect(isWearing(figure, start, look)).toBe(false);
    // What it doesn't have is left out.
    expect(wearing(figure, start, { Shoes: 'red', Skin: 'pink' })).toEqual(
      start,
    );
  });

  it('says a design in a link, and reads it back', () => {
    expect(designQuery(figure, start)).toBe('');
    const on = wearing(figure, start, { 'Hair style': 'Beanie', Hat: 'red' });
    const link = designQuery(figure, on);
    expect(startingWith(figure, designIn(link))).toEqual(on);
    expect(startingWith(figure, designIn('?design={nonsense'))).toEqual(start);
    expect(startingWith(figure, designIn('?design=5'))).toEqual(start);
  });
});
