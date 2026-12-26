import type { ProductSlotsOffer } from '@forgea/types';
import { describe, expect, it } from 'vitest';
import { slotsInPrint } from './slots-in-print';

const offer = {
  slots: [
    { id: 'name', kind: 'TEXT', editable: true, colour: 'black' },
    { id: 'logo', kind: 'LOGO', editable: true, colour: 'black' },
  ],
  logos: [],
  fonts: [],
  colours: [
    { id: 'black', label: 'Black', swatchHex: '#111111' },
    { id: 'white', label: 'White', swatchHex: '#f5f5f5' },
    { id: 'red', label: 'Red', swatchHex: '#cc1111' },
    { id: 'pink', label: 'Pink', swatchHex: '#dd3355' },
  ],
} as unknown as ProductSlotsOffer;

describe('slotsInPrint', () => {
  it('offers only the colours of the piece', () => {
    const { offer: now } = slotsInPrint(offer, {}, new Set(['white', 'red']));
    expect(now.colours.map((c) => c.id)).toEqual(['white', 'red']);
  });

  it('keeps a colour the piece has, and nothing for a slot left empty', () => {
    const choices = { name: { text: 'Sara' } };
    expect(
      slotsInPrint(offer, choices, new Set(['black', 'white'])).choices,
    ).toEqual(choices);
  });

  it('takes the closest one when the piece no longer has it, a logo’s own colours too', () => {
    const { choices } = slotsInPrint(
      offer,
      {
        name: { text: 'Sara', colour: 'pink' },
        logo: { logoId: 'l', logoColours: ['pink', 'white'] },
      },
      new Set(['white', 'red']),
    );
    expect(choices['name']!.colour).toBe('red');
    expect(choices['logo']!.logoColours).toEqual(['red', 'white']);
  });
});
