import type { ChosenOption, PrintLine } from '@forgea/types';
import type { OrderedSlot } from '../text-studio/design-slots.js';
import type { Measurement } from '../text-studio/text-studio.service.js';

interface Item {
  name: string;
  quantity: number;
  unitPrice: { toFixed(digits: number): string };
  lineTotal: { toFixed(digits: number): string };
  options: unknown;
  design: unknown;
  slots: unknown;
}

/** An order's line as it prints: its name, its choices in words, its numbers. */
export function printLine(i: Item): PrintLine {
  const design = (i.design as Measurement | null)?.summary ?? null;
  const slots = ((i.slots as OrderedSlot[] | null) ?? []).map((s) => s.summary);
  const details: string[] = [];
  for (const o of i.options as ChosenOption[])
    details.push(`${o.group}: ${o.value}`);
  if (design) {
    if (design.text)
      details.push(
        `“${design.text}” in ${design.textColour}${design.baseColour ? ` on ${design.baseColour}` : ''}`,
      );
    else details.push(design.textColour);
    if (design.subtitle) details.push(`“${design.subtitle}”`);
    if (design.logo) details.push(`Logo: ${design.logo}`);
    for (const thing of design.items ?? [])
      details.push(`${thing.label} in ${thing.colour}`);
  }
  for (const s of slots)
    details.push(
      s.kind === 'TEXT'
        ? `${s.label}: “${s.text}” in ${s.colour}`
        : `${s.label}: ${s.logo ?? 'logo'} in ${s.colour}`,
    );
  return {
    name: i.name,
    details,
    quantity: i.quantity,
    unitPrice: i.unitPrice.toFixed(2),
    total: i.lineTotal.toFixed(2),
  };
}
