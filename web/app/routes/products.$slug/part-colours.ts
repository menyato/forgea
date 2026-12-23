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
  oneColour(product, choices)
    ? product.options.filter((o) => !o.recolours)
    : product.options;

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
  if (!option.recolours) return { ...choices, [option.groupId]: value };
  const parts: ColouredPart[] = product.options.flatMap((o) =>
    o.recolours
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
