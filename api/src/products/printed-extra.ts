import {
  type ChosenOption,
  type PrintedAs,
  type PrintProfile,
  profileExtra,
} from '@forgea/types';
import type { PrintExtra } from './product-configurator.js';

/** A colour of the product's file: customers choose a named part's, any other stays. */
interface ColourRow {
  colour: string;
  part: string | null;
  hex?: string;
}

/** However it is chosen, a print never takes less than this share of the product's own. */
const LEAST = 0.1;

/**
 * What the shapes and colours chosen (by name, as an order stores them) take more or less than
 * the product's own print, by its print profile; null without one. The one reading of it: the
 * price (`ProductConfigurator`) and the stock (`estimateItem`) both ask here.
 * `swatchOf`: the look of a part colour by its name. `added`: its name or logo.
 */
export function printedExtra(
  profile: unknown,
  rows: readonly ColourRow[],
  swatchOf: (label: string) => string | null | undefined,
  chosen: readonly ChosenOption[],
  own: { grams: string; printHours: string },
  added: PrintedAs['added'] = [],
): PrintExtra | null {
  if (!profile) return null;
  const picked = Object.fromEntries(chosen.map((o) => [o.group, o.value]));
  const colours = (of: (row: ColourRow) => string): PrintedAs['colours'] =>
    Object.fromEntries(
      rows.flatMap((row) => {
        const swatch = swatchOf(of(row));
        return row.hex && swatch ? [[row.hex.toLowerCase(), swatch]] : [];
      }),
    );
  const extra = profileExtra(
    // Checked when it was saved (`IsProfile`).
    profile as PrintProfile,
    {
      picked,
      colours: colours((r) => (r.part && picked[r.part]) || r.colour),
      added,
    },
    colours((r) => r.colour),
  );
  const atLeast = (more: number, whole: string) =>
    Math.max(more, (LEAST - 1) * Number(whole)).toFixed(3);
  return {
    grams: atLeast(extra.grams, own.grams),
    printHours: atLeast(extra.hours, own.printHours),
  };
}
