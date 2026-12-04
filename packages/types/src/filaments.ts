import { startingChoice } from './parts.js';

/** Comparable names: "PLA Matte" → "PLAMATTE". */
const plain = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Whether a reel of this material may print a colour the file was sliced for `type` in: the
 * same filament family (PLA for PLA or PLA Matte, never PETG). A file that doesn't say fits any.
 */
export function sameFilament(
  type: string | null | undefined,
  material: { code: string; name?: string | undefined },
): boolean {
  if (!type) return true;
  const t = plain(type);
  return [material.code, material.name ?? ''].some((m) => {
    const p = plain(m);
    return p !== '' && (p.startsWith(t) || t.startsWith(p));
  });
}

/**
 * The reel on the shelf a 3MF's colour prints from, and so what it costs: of the filament the
 * file was sliced for (a colour that doesn't say: of `materialCode`), named like the colour, else
 * the closest look (`startingChoice`). Undefined when no reel fits. Between materials of the
 * colour's filament: the chosen one, then the one whose code is that filament (PLA, PETG). A
 * product (in the file's main filament) and a request or quotation in another filament so pick
 * the same reel for every colour: each colour either fits the chosen material or goes to its
 * filament's own material.
 * One rule for the product editor (the reel a colour is linked to), a custom request's estimate
 * and design quote, and a quotation line made from a 3MF: the same file, the same price.
 */
export function reelForColour<
  R extends { material: string; colour: string; swatchHex: string | null },
>(
  colour: { colour: string; hex: string; type?: string | null | undefined },
  reels: readonly R[],
  materialCode: string,
): R | undefined {
  const fits = reels.filter(
    (r) =>
      r.colour !== '' &&
      (colour.type
        ? sameFilament(colour.type, { code: r.material })
        : r.material === materialCode),
  );
  if (fits.length === 0) return undefined;
  // Several materials of one family (PLA and PLA Matte…): the chosen one first when it is the
  // colour's filament, then the material named after the filament itself (code PLA for PLA),
  // then the rest.
  const rank = (r: R) =>
    r.material === materialCode
      ? 0
      : colour.type && plain(r.material) === plain(colour.type)
        ? 1
        : 2;
  const ordered = [...fits].sort((x, y) => rank(x) - rank(y));
  return startingChoice(
    ordered.map((r) => ({ label: r.colour, swatchHex: r.swatchHex, reel: r })),
    { colour: colour.colour, hex: colour.hex },
  )?.reel;
}
