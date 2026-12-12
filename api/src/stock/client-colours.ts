import { BadRequestException } from '@nestjs/common';
import {
  type PrintFile,
  unknownColours,
  withClientColours,
} from '@forgea/types';

/**
 * The file with exactly these colours (by name) the client's own filament: priced at nothing,
 * no reel picked, never taken from stock. Refuses a name that is none of its colours.
 */
export function clientColoursOn<F extends Pick<PrintFile, 'colours'>>(
  file: F,
  names: readonly string[],
): F {
  const unknown = unknownColours(file, names);
  if (unknown.length > 0)
    throw new BadRequestException(
      `The file has no colour ${unknown.join(', ')}: tick the client's colours again`,
    );
  return withClientColours(file, names);
}
