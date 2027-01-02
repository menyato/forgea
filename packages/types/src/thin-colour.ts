/** Darker than this (linear), a filament hides what is under it. */
const DARK = 0.05;

/**
 * How a dark layer printed thin enough to let light through (a light box's grey bar) looks with
 * the light off: the white behind it shows too, so it is a grey, never the solid black of its
 * filament, which would run into the letters it passes behind. Halfway to the colour it gives
 * off when lit. Any other colour stays as it is. Colours are linear, 0 to 1; `glow` is #rrggbb.
 */
export function thinColour(
  own: readonly [number, number, number],
  glow: string,
): [number, number, number] {
  if (Math.max(...own) > DARK) return [...own];
  const lit = [1, 3, 5].map((at) => {
    const c = parseInt(glow.slice(at, at + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return own.map((v, i) => (v + lit[i]!) / 2) as [number, number, number];
}
