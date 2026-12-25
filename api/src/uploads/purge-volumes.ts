import { purgeBetween } from '@forgea/types';

/**
 * The purge from each filament (row) to each other (column), mm³: going lighter takes the most.
 * Two of one colour still purge (different spools); only a filament to itself takes none.
 */
export const purgeTable = (colours: readonly string[]): number[][] =>
  colours.map((from, i) =>
    colours.map((to, j) => (i === j ? 0 : purgeBetween(from, to))),
  );
