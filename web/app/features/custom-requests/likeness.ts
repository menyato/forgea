import type { Translator } from '~/features/language/translator';

/** A piece made like someone: how its product page hands the style, shapes and colours to the request form. */

/** At most this many parts are read from an address, each this long: it is typed by anyone. */
const MAX_PARTS = 32;
const MAX_LENGTH = 90;

/** The request form for a piece (`/custom?like=<slug>&in=Hijab: Blue&in=…`). */
export function likenessPath(
  slug: string,
  colours: readonly (readonly [part: string, colour: string])[],
): string {
  const query = new URLSearchParams({ like: slug });
  for (const [part, colour] of colours)
    if (colour) query.append('in', `${part}: ${colour}`);
  return `/custom?${query}`;
}

/** What such an address asks for; null for any other. */
export function likenessOf(
  url: URL,
): { slug: string; colours: string[] } | null {
  const slug = url.searchParams.get('like');
  if (!slug || !/^[a-z0-9-]{1,120}$/.test(slug)) return null;
  const colours = url.searchParams
    .getAll('in')
    .filter((c) => c.length <= MAX_LENGTH)
    .slice(0, MAX_PARTS);
  return { slug, colours };
}

/** The request's words to start from; the customer adds to them. */
export const likenessText = (
  name: string,
  colours: readonly string[],
  t: Translator,
) =>
  [
    t('The style: {0}.', t(name)),
    ...(colours.length > 0 ? [t('As chosen: {0}.', colours.join(', '))] : []),
    '',
    `${t('About them (glasses, a beard, a uniform, anything to get right):')} `,
  ].join('\n');
