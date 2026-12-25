import type { ProductDetail, ProductOption } from '@forgea/types';
import { describe, expect, it } from 'vitest';
import { choose, optionsFor, pickedPieces, startingWith } from './part-colours';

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

  it('brings the shapes along to another figure of the family', () => {
    const there = startingWith(figure, { 'Hair style': 'Beanie', Skin: 'red' });
    expect(there).toMatchObject({ style: 'beanie', Skin: 'red' });
  });
});
