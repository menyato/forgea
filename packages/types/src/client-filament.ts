import type { PrintFile } from './catalog.js';

/** A colour of a 3D file the client sends us themselves, and how much of it. */
export interface ClientFilament {
  colour: string;
  hex: string;
  /** The filament it was sliced for (PETG…), when the file says. */
  type: string | null;
  /** What all the line's pieces use of it, purge included (the file's own figure). */
  grams: string;
  /** What to send: those grams and the owner's margin for a restart, rounded up to 5 g. */
  sendAtLeast: string;
}

/** The owner's margin on what a client sends (`RequestSettings`): a share, and at least so many grams. */
export interface ClientFilamentMargin {
  clientFilamentExtraPercent: number;
  clientFilamentExtraGrams: number;
}

/**
 * The file with exactly these colours (by name) marked as the client's own filament, every
 * other colour the shop's. Names the file doesn't have are left out: check them first
 * (`unknownColours`).
 */
export function withClientColours<F extends Pick<PrintFile, 'colours'>>(
  file: F,
  names: readonly string[],
): F {
  return {
    ...file,
    colours: file.colours.map(({ client: _client, ...c }) =>
      names.includes(c.colour) ? { ...c, client: true as const } : c,
    ),
  };
}

/** The names given that are none of the file's colours. */
export function unknownColours(
  file: Pick<PrintFile, 'colours'>,
  names: readonly string[],
): string[] {
  return names.filter((n) => !file.colours.some((c) => c.colour === n));
}

/** The colours of a file the client sends, by name. */
export function clientColourNames(
  file: Pick<PrintFile, 'colours'> | null | undefined,
): string[] {
  return (file?.colours ?? []).flatMap((c) => (c.client ? [c.colour] : []));
}

/**
 * What the client sends us for `quantity` pieces of a file: each of their colours' grams, and
 * at least how much to send (the grams plus the owner's margin, whichever of its share and its
 * grams is more, rounded up to 5 g). Empty when the shop gives every colour.
 */
export function filamentToSend(
  file: Pick<PrintFile, 'colours'> | null | undefined,
  quantity: number,
  margin: ClientFilamentMargin,
): ClientFilament[] {
  return (file?.colours ?? []).flatMap((c) => {
    if (!c.client) return [];
    const grams = Number(c.grams) * quantity;
    const extra = Math.max(
      (grams * margin.clientFilamentExtraPercent) / 100,
      margin.clientFilamentExtraGrams,
    );
    return [
      {
        colour: c.colour,
        hex: c.hex,
        type: c.type ?? null,
        grams: grams.toFixed(1),
        // A whole 5 g above what it needs: 76.3 g → 80 g.
        sendAtLeast: String(Math.ceil((grams + extra - 1e-9) / 5) * 5),
      },
    ];
  });
}

/** The quotation's words for what the client sends: its page, printed copy and email. */
export const CLIENT_FILAMENT_WORDS = {
  title: 'Filament to send us',
  intro:
    'We print these colours from your own filament. The extra we ask for covers a restart if one is needed.',
} as const;

/**
 * One sentence per colour the client sends, for every line of a quotation: "White (PETG): uses
 * 61.0 g, please send at least 80 g", each named after its line when there are several.
 */
export function clientFilamentList(
  lines: readonly {
    description: string;
    clientFilament: readonly ClientFilament[];
  }[],
): string[] {
  return lines.flatMap((l) =>
    l.clientFilament.map(
      (f) =>
        `${lines.length > 1 ? `${l.description}: ` : ''}${f.colour}${f.type ? ` (${f.type})` : ''}: uses ${f.grams} g, please send at least ${f.sendAtLeast} g`,
    ),
  );
}
