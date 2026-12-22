/** How light a colour looks: 0 (black) to 1 (white). */
function luminance(hex: string): number {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}

/**
 * The purge from each filament (row) to each other (column), mm³: going lighter takes the most.
 * Two of one colour still purge (different spools); only a filament to itself takes none.
 */
export const purgeTable = (colours: readonly string[]): number[][] =>
  colours.map((from, i) =>
    colours.map((to, j) =>
      i === j
        ? 0
        : Math.round(
            (140 + 520 * Math.max(0, luminance(to) - luminance(from))) / 10,
          ) * 10,
    ),
  );
