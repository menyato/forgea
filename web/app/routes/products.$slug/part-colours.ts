import {
  type ColouredPart,
  fitColours,
  PRODUCT_SIZE_GROUP_ID,
  type ProductDetail,
  type ProductLook,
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

/** The colours the piece prints in now; null when it takes any number. */
export function coloursIn(
  product: ProductDetail,
  choices: Choices,
): ReadonlySet<string> | null {
  if (!product.colouring?.max) return null;
  const one = oneColour(product, choices);
  if (one) return new Set([one]);
  return new Set([
    ...product.colouring.fixed,
    ...product.options.flatMap((o) =>
      o.recolours && shown(o, choices) ? (choices[o.groupId] ?? []) : [],
    ),
  ]);
}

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
      if (free) return { ...choices, [part.groupId]: free.id };
      // None of its own colours is in the print yet: a small part makes room for one.
      return (
        part.choices
          .map((c) => choose(product, choices, part, c.id))
          .find((made) => made !== null) ?? choices
      );
    }, after);
}

/** What isn't worn: picked more often than the rest by `surprise`, or every figure wears it all. */
const BARE = 'None';

/**
 * A design made up at random, as a start: every shape, then every colour the print still has
 * room for. Its size and finish stay. Only what a customer could pick by hand, one by one.
 */
export function surprise(
  product: ProductDetail,
  choices: Choices,
  random: () => number = Math.random,
): Choices {
  const any = <T>(list: readonly T[]): T | undefined =>
    list[Math.floor(random() * list.length)];
  const shapes = product.options.filter(
    (o) =>
      !o.recolours &&
      o.choices.length > 0 &&
      o.groupId !== PRODUCT_SIZE_GROUP_ID,
  );
  const shaped = shapes.reduce<Choices>((made, o) => {
    const bare = o.choices.find((c) => c.label === BARE);
    const pick = bare && random() < 0.6 ? bare : any(o.choices);
    return pick ? (choose(product, made, o, pick.id) ?? made) : made;
  }, choices);
  // Big parts first: the small ones (eyes, lips) follow when the print is full.
  const colours = product.options
    .filter((o) => o.recolours && shown(o, shaped))
    .sort((a, b) => Number(a.detail ?? false) - Number(b.detail ?? false));
  return colours.reduce<Choices>((made, o) => {
    const pick = any(
      o.choices.filter((c) => choose(product, made, o, c.id) !== null),
    );
    return pick ? choose(product, made, o, pick.id)! : made;
  }, shaped);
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

/**
 * The choices with several made at once, by name: those this product has. Shapes first, then the
 * big parts' colours, then the small ones, which follow while the print fills up; a colour that
 * found no room gets it once the others have changed.
 */
export function wearing(
  product: ProductDetail,
  choices: Choices,
  picks: object,
): Choices {
  const wanted = new Map<string, unknown>(Object.entries(picks));
  const turn = (o: ProductOption) => (o.recolours ? (o.detail ? 2 : 1) : 0);
  const made = [...product.options]
    .sort((a, b) => turn(a) - turn(b))
    .flatMap((o) => {
      const c = o.choices.find((x) => nameOf(x.label) === wanted.get(o.name));
      return c ? [{ option: o, value: c.id }] : [];
    });
  return [...made, ...made].reduce<Choices>(
    (now, { option, value }) =>
      now[option.groupId] === value
        ? now
        : (choose(product, now, option, value) ?? now),
    choices,
  );
}

/** Whether everything a look picks is chosen now. */
export const isWearing = (
  product: ProductDetail,
  choices: Choices,
  { picks }: ProductLook,
): boolean => {
  const now = named(product, choices);
  return Object.entries(picks).every(([name, label]) => now[name] === label);
};

/** A link's part that says a design (`?design=`): only what differs from how the piece starts. */
export function designQuery(product: ProductDetail, choices: Choices): string {
  const start = named(product, initialChoices(product));
  const changed = Object.entries(named(product, choices)).filter(
    ([name, label]) => start[name] !== label,
  );
  if (changed.length === 0) return '';
  return `?${new URLSearchParams({ design: JSON.stringify(Object.fromEntries(changed)) })}`;
}

/** The design a link says; null when it says none (or it doesn't read). */
export function designIn(search: string): unknown {
  const said = new URLSearchParams(search).get('design');
  if (!said) return null;
  try {
    return JSON.parse(said) as unknown;
  } catch {
    return null;
  }
}

/** This style's choices, starting with those brought from another one, where it has them. */
export function startingWith(
  product: ProductDetail,
  brought: unknown,
): Choices {
  const start = initialChoices(product);
  if (typeof brought !== 'object' || brought === null) return start;
  return wearing(product, start, brought);
}
