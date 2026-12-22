/** A colour customers may pick a part in (an option value with a swatch). */
export interface PartChoice {
  label: string;
  swatchHex: string | null;
  /** The filament it is printed from, when the owner linked one. */
  stockItemId?: string | null;
}

/** A product's colour row that customers recolour. */
export interface PartRow {
  /** The choice the owner picked for it to start in (its label); null = automatic. */
  startsAs?: string | null;
  /** The colour as the shop names it. */
  colour: string;
  /** The file's colour, #rrggbb. */
  hex: string;
  /** The filament it is printed from. */
  stockItemId?: string | null;
}

/** A colour a product is first shown and printed in: a recoloured part's starting choice, or a fixed colour. */
export interface ShownColour {
  /** The part customers recolour; null for a colour that is always the same. */
  part: string | null;
  colour: string;
  /** #rrggbb */
  hex: string;
}

/**
 * The colours a product starts in, row by row: each recoloured part in its starting choice (as
 * the shop shows it first), every other colour as the file and its filament have it.
 */
export function shownColours(
  rows: readonly (PartRow & { part: string | null })[],
  choices: readonly PartChoice[] | null | undefined,
): ShownColour[] {
  return rows.map((row) => {
    const start =
      row.part && choices?.length ? startingChoice(choices, row) : undefined;
    return start
      ? { part: row.part, colour: start.label, hex: start.swatchHex ?? row.hex }
      : { part: null, colour: row.colour, hex: row.hex };
  });
}

/** A part as `fitColours` sees it: its colour now, and whether it is a small one. */
export interface ColouredPart {
  id: string;
  /** The chosen colour (a value of the part colours). */
  value: string;
  /** A small part (eyes, lips): it gives its colour up when the print is full. */
  detail: boolean;
}

/** How many different colours a print takes: its parts' and those that never change. */
export const coloursUsed = (
  parts: readonly Pick<ColouredPart, 'value'>[],
  fixed: readonly string[],
): number => new Set([...fixed, ...parts.map((p) => p.value)]).size;

/**
 * A part put in a colour, within the `max` colours one print takes. When the print is full, the
 * small parts let go of colours only they use and take the closest one left (the lips follow the
 * skin). Null when even that is not enough: another part has to change first.
 */
export function fitColours(
  parts: readonly ColouredPart[],
  id: string,
  value: string,
  {
    fixed,
    max,
    hexOf,
  }: {
    fixed: readonly string[];
    max: number | null;
    /** A colour's look (#rrggbb), when it has one. */
    hexOf: (value: string) => string | null | undefined;
  },
): ColouredPart[] | null {
  let next = parts.map((p) => (p.id === id ? { ...p, value } : p));
  while (max !== null && coloursUsed(next, fixed) > max) {
    const kept = new Set([
      ...fixed,
      ...next.filter((p) => !p.detail || p.id === id).map((p) => p.value),
    ]);
    const spare = next.find((p) => !kept.has(p.value))?.value;
    if (spare === undefined) return null;
    const to = closest(hexOf(spare), [...kept], hexOf);
    next = next.map((p) => (p.value === spare ? { ...p, value: to } : p));
  }
  return next;
}

/** The value that looks closest to `hex`; the first when it can't be told. */
function closest(
  hex: string | null | undefined,
  values: readonly string[],
  hexOf: (value: string) => string | null | undefined,
): string {
  const target = hex ? rgb(hex) : null;
  const far = (v: string) => {
    const c = rgb(hexOf(v) ?? '');
    return target && c ? distance(c, target) : Infinity;
  };
  return values.reduce((best, v) => (far(v) < far(best) ? v : best));
}

const distance = (
  a: readonly [number, number, number],
  b: readonly [number, number, number],
) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

const rgb = (hex: string): [number, number, number] | null => {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m
    ? [parseInt(m[1]!, 16), parseInt(m[2]!, 16), parseInt(m[3]!, 16)]
    : null;
};

/**
 * The colour a part starts in on the product page (and prices "from"): the one the owner picked;
 * else the choice printed from the same filament; else the one named like it; else the choice
 * closest to the file's colour; else the first. Never a colour unrelated to the file just
 * because it comes first in the list.
 */
export function startingChoice<T extends PartChoice>(
  choices: readonly T[],
  row: PartRow,
): T | undefined {
  const same = (a: string, b: string) =>
    a.trim().toLowerCase() === b.trim().toLowerCase();
  const picked = row.startsAs
    ? choices.find((c) => same(c.label, row.startsAs!))
    : undefined;
  if (picked) return picked;
  const reel = row.stockItemId
    ? choices.find((c) => c.stockItemId === row.stockItemId)
    : undefined;
  if (reel) return reel;
  const named = choices.find((c) => same(c.label, row.colour));
  if (named) return named;
  const target = rgb(row.hex);
  if (target) {
    let best: T | undefined;
    let bestDistance = Infinity;
    for (const c of choices) {
      const v = c.swatchHex ? rgb(c.swatchHex) : null;
      if (!v) continue;
      const d = distance(v, target);
      if (d < bestDistance) {
        best = c;
        bestDistance = d;
      }
    }
    if (best) return best;
  }
  return choices[0];
}
