import { type ChosenOption, startingChoice } from '@forgea/types';
import type { Prisma } from '../generated/prisma/client.js';
import { SizeFinish } from '../generated/prisma/enums.js';
import { sizeLabel } from '../stock/production-estimate.js';
import type { Recolour } from '../uploads/print-ready.js';
import { fixedChoice } from './product-configurator.js';

/** What `orderedColours` reads of an order line's product. */
export const forOrderedColours = {
  maxColours: true,
  colours: {
    select: {
      colour: true,
      hex: true,
      part: true,
      stockItemId: true,
      startsAs: true,
      choices: true,
    },
  },
  partColourGroup: {
    select: {
      values: { select: { label: true, swatchHex: true, stockItemId: true } },
    },
  },
  sizes: {
    select: {
      label: true,
      materialId: true,
      printFile: true,
      finish: true,
      finishColour: true,
      sizeXcm: true,
      sizeYcm: true,
      sizeZcm: true,
    },
  },
} as const satisfies Prisma.ProductSelect;

type ColouredProduct = Prisma.ProductGetPayload<{
  select: typeof forOrderedColours;
}>;

/**
 * The colours an order line is printed in: each colour of its product's file, and what it
 * becomes. A part takes the choice made for it ("Base: White"); a finish in one colour turns
 * every colour into it. `asMade`: exactly what the file already is, nothing to change.
 */
export function orderedColours(
  product: ColouredProduct,
  options: readonly Partial<ChosenOption>[],
): { recolours: Recolour[]; asMade: boolean } {
  const values = product.partColourGroup?.values ?? [];
  const size = product.sizes.find((s) =>
    options.some((o) => o.value === sizeLabel(s)),
  );
  const allIn =
    size?.finish === SizeFinish.ONE_COLOUR
      ? values.find((v) => v.label === size.finishColour)
      : undefined;
  let asMade = !allIn;
  const recolours = product.colours.flatMap((c) => {
    const chosen = c.part
      ? options.find((o) => o.group === c.part)?.value
      : undefined;
    const to = allIn ?? values.find((v) => v.label === chosen);
    if (c.part && to && to !== startingChoice(values, c)) asMade = false;
    // One that never changes prints from the reel of its name, like a part in that colour.
    const reel = to ?? (c.part ? undefined : fixedChoice(values, c));
    return reel?.swatchHex
      ? [{ from: c.hex, to: reel.swatchHex, reel: reel.label }]
      : [];
  });
  return { recolours, asMade };
}
