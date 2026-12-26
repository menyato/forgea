import type { ModelForms } from './model-pose.js';

/**
 * A model made of swappable pieces: several noses, hair styles and outfits lie in one file, each
 * piece naming the choices it belongs to, and only the picked ones are shown and printed. The
 * file says so itself (`Metadata/forgea_pieces.json` in the 3MF, written by the studio's
 * Figurine Maker); choices and values go by the names of the shop's option groups.
 */
export interface ModelPieces {
  /** The value each choice starts in. */
  start: Record<string, string>;
  /** Every value of each choice, those without a piece of their own ("None") too. */
  choices: Record<string, string[]>;
  /** What some choices do to the whole head (which way it turns), when the file says. */
  forms?: ModelForms;
}

/** Which values of which choices a piece belongs to; a choice it doesn't name is all the same. */
export type Wear = Record<string, string[]>;

/**
 * What is worn: the picked values, the starting one for every choice not picked or whose value
 * the file doesn't know (renamed in the shop): a face never loses its nose.
 */
export function wornChoices(
  pieces: ModelPieces,
  picked: Readonly<Record<string, string>> = {},
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(pieces.start).map(([choice, start]) => {
      const value = picked[choice];
      return [
        choice,
        value !== undefined && pieces.choices[choice]?.includes(value)
          ? value
          : start,
      ];
    }),
  );
}

/** Whether a piece is part of what is worn (`wornChoices`). */
export const isWorn = (
  wear: Wear,
  worn: Readonly<Record<string, string>>,
): boolean =>
  Object.entries(wear).every(([choice, values]) =>
    values.includes(worn[choice] ?? ''),
  );
