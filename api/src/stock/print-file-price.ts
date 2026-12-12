import { Injectable } from '@nestjs/common';
import { averagePricePerGram } from '@forgea/pricing';
import { type PrintFile, reelForColour } from '@forgea/types';
import { studioDay } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { StockService } from './stock.service.js';

/**
 * What a gram of a 3MF costs, exactly as the shop prices a product made from it: each colour
 * printed from the reel the product editor links it to (`reelForColour` over the same list,
 * `StockService.filaments`), at that reel's price as a product reads it (its spools' price, else
 * its material's: `ProductsRepository.filaments`), averaged by grams (`averagePricePerGram`); a
 * colour no reel fits at the chosen material's price. A colour the client sends themselves
 * (`client`, `clientColoursOn`) costs nothing: only the machine's time and the rest are charged.
 *
 * Used by a custom request's instant estimate and its design's quote and by a quotation line made
 * from a 3MF, so one file gives one price on every screen.
 */
@Injectable()
export class PrintFilePricing {
  constructor(
    private readonly stock: StockService,
    private readonly prisma: PrismaService,
  ) {}

  async pricePerGram(
    file: Pick<PrintFile, 'colours'>,
    material: { code: string; pricePerGram: { toString(): string } },
  ): Promise<string> {
    const shelf = await this.stock.filaments(studioDay());
    const picked = file.colours.map((c) =>
      c.client ? undefined : reelForColour(c, shelf, material.code),
    );
    const ids = [...new Set(picked.flatMap((r) => (r ? [r.id] : [])))];
    const rows = ids.length
      ? await this.prisma.stockItem.findMany({
          where: { id: { in: ids } },
          select: {
            id: true,
            pricePerGram: true,
            material: { select: { pricePerGram: true } },
          },
        })
      : [];
    const price = new Map(
      rows.map((r) => [
        r.id,
        (r.pricePerGram ?? r.material.pricePerGram).toString(),
      ]),
    );
    return averagePricePerGram(
      material.pricePerGram.toString(),
      file.colours.map((c, i) => {
        const reel = picked[i];
        return {
          grams: c.grams,
          pricePerGram: c.client
            ? '0'
            : reel
              ? (price.get(reel.id) ?? null)
              : null,
        };
      }),
    );
  }
}
