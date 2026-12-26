import {
  nearestColour,
  type SlotChoice,
  slotState,
} from '@forgea/text3d/design';
import type { ProductSlotsOffer } from '@forgea/types';

/**
 * A product's text and logos where one print takes only so many colours: they print in the
 * colours the piece has now (`inPrint`), and one in a colour it no longer has takes the closest.
 */
export function slotsInPrint(
  offer: ProductSlotsOffer,
  choices: Readonly<Record<string, SlotChoice>>,
  inPrint: ReadonlySet<string>,
): { offer: ProductSlotsOffer; choices: Record<string, SlotChoice> } {
  const colours = offer.colours.filter((c) => inPrint.has(c.id));
  const kept = (id: string): string => {
    if (inPrint.has(id)) return id;
    const hex = offer.colours.find((c) => c.id === id)?.swatchHex;
    return ((hex && nearestColour(hex, colours)) || colours[0])?.id ?? id;
  };
  const next: Record<string, SlotChoice> = { ...choices };
  for (const slot of offer.slots) {
    const state = slotState(slot, choices[slot.id]);
    if (!slot.editable || !state.on) continue;
    const colour = kept(state.colour);
    const logoColours = state.logoColours?.map(kept);
    if (colour !== state.colour || logoColours)
      next[slot.id] = {
        ...choices[slot.id],
        colour,
        ...(logoColours ? { logoColours } : {}),
      };
  }
  return { offer: { ...offer, colours }, choices: next };
}
