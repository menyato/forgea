import {
  type ColouredPart,
  fitColours,
  PRODUCT_SIZE_GROUP_ID,
  type ProductDetail,
  type ProductOption,
} from '@forgea/types';
import type { Choices } from './option-picker';

/** Choices by their names, so they mean the same on another style of the family. */
export type NamedChoices = Readonly<Record<string, string>>;

const initialChoices = (product: ProductDetail): Choices =>
  Object.fromEntries(
    product.options.flatMap((o) =>
      o.defaultValueId ? [[o.groupId, o.defaultValueId]] : [],
    ),
  );

/** The one colour (a part colour's value) everything is printed in, by the finish chosen. */
const oneColour = (product: ProductDetail, choices: Choices): string | null =>
  product.options
    .find((o) => o.groupId === PRODUCT_SIZE_GROUP_ID)
    ?.choices.find((c) => c.id === choices[PRODUCT_SIZE_GROUP_ID])?.allIn ??
  null;

/** What is left to choose: a piece in one colour has no part colours. */
export const optionsFor = (
  product: ProductDetail,
  choices: Choices,
): ProductOption[] =>
  product.options.filter(
    (o) => !o.recolours || (!oneColour(product, choices) && shown(o, choices)),
  );

/** Whether a part is there with these choices (a hat's colour: only with the hat). */
const shown = ({ shownFor }: ProductOption, choices: Choices): boolean =>
  !shownFor || shownFor.valueIds.includes(choices[shownFor.groupId] ?? '');

/** The shapes picked by name (nose, hair style…), for a model in swappable pieces. */
export const pickedPieces = (
  product: ProductDetail,
  choices: Choices,
): Record<string, string> =>
  Object.fromEntries(
    product.options.flatMap((o) => {
      const label =
        o.recolours || o.groupId === PRODUCT_SIZE_GROUP_ID
          ? undefined
          : o.choices.find((c) => c.id === choices[o.groupId])?.label;
      return label ? [[o.name, label]] : [];
    }),
  );

/** A 3MF product's parts in the colours chosen: file colour → swatch; none without parts. */
export function modelColours(
  product: ProductDetail,
  choices: Choices,
): Record<string, string> | undefined {
  const parts = product.options.filter((o) => o.recolours);
  if (parts.length === 0) return undefined;
  const allIn = lookOf(product, oneColour(product, choices));
  if (allIn && product.colouring)
    return Object.fromEntries(product.colouring.file.map((f) => [f, allIn]));
  return Object.fromEntries(
    parts.flatMap((o) => {
      const hex = lookOf(product, choices[o.groupId]);
      return o.recolours && hex ? [[o.recolours, hex]] : [];
    }),
  );
}

/**
 * The choices with one of them made. A part's colour keeps to what one print takes: the small
 * parts may follow (`fitColours`). Null when it doesn't fit: another part has to change first.
 */
export function choose(
  product: ProductDetail,
  choices: Choices,
  option: ProductOption,
  value: string,
): Choices | null {
  if (!option.recolours)
    return withNewParts(product, choices, {
      ...choices,
      [option.groupId]: value,
    });
  const parts: ColouredPart[] = product.options.flatMap((o) =>
    o.recolours && shown(o, choices)
      ? [
          {
            id: o.groupId,
            value: choices[o.groupId] ?? '',
            detail: o.detail ?? false,
            allowed: o.choices.map((c) => c.id),
          },
        ]
      : [],
  );
  const next = fitColours(parts, option.groupId, value, {
    fixed: product.colouring?.fixed ?? [],
    max: product.colouring?.max ?? null,
    hexOf: (v) => lookOf(product, v),
  });
  return (
    next && {
      ...choices,
      ...Object.fromEntries(next.map((p) => [p.id, p.value])),
    }
  );
}

/**
 * The choices after a shape was picked: a part that only now shows (a hat) joins the colours the
 * print already takes when its own would be one too many.
 */
function withNewParts(
  product: ProductDetail,
  before: Choices,
  after: Choices,
): Choices {
  const max = product.colouring?.max;
  if (!max) return after;
  return product.options
    .filter((o) => o.recolours && shown(o, after) && !shown(o, before))
    .reduce((choices, part) => {
      const used = new Set([
        ...product.colouring!.fixed,
        ...product.options
          .filter((o) => o.recolours && o !== part && shown(o, choices))
          .map((o) => choices[o.groupId] ?? ''),
      ]);
      if (used.size < max || used.has(choices[part.groupId] ?? ''))
        return choices;
      const free = part.choices.find((c) => used.has(c.id));
      return free ? { ...choices, [part.groupId]: free.id } : choices;
    }, after);
}

/** A part colour's look; one that never changes and isn't a choice is its own hex. */
function lookOf(
  product: ProductDetail,
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  // Each part has colours of its own: look through them all.
  const choice = product.options
    .filter((o) => o.recolours)
    .flatMap((o) => o.choices)
    .find((c) => c.id === value);
  return choice?.swatchHex ?? (value.startsWith('#') ? value : null);
}

/** A size is named before its measurements ("Colour · 6 × 5 × 8 cm"), which differ by style. */
const nameOf = (label: string) => label.split(' · ')[0]!;

/** The choices by name, to take along to another style. */
export const named = (product: ProductDetail, choices: Choices): NamedChoices =>
  Object.fromEntries(
    product.options.flatMap((o) => {
      const label = o.choices.find((c) => c.id === choices[o.groupId])?.label;
      return label ? [[o.name, nameOf(label)]] : [];
    }),
  );

/** This style's choices, starting with those brought from another one, where it has them. */
export function startingWith(
  product: ProductDetail,
  brought: unknown,
): Choices {
  const start = initialChoices(product);
  if (typeof brought !== 'object' || brought === null) return start;
  const wanted = new Map(Object.entries(brought));
  return product.options.reduce<Choices>((choices, o) => {
    const c = o.choices.find((x) => nameOf(x.label) === wanted.get(o.name));
    return (c && choose(product, choices, o, c.id)) || choices;
  }, start);
}
