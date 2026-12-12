import type { QuoteAdjustments } from '@forgea/pricing';
import type { KeptRequestPrice, RequestPriceAdjustments } from '@forgea/types';
import type { RequestPriceDto } from '@forgea/validation';

/** The owner's changes to a request's price, as kept with it. */
export function adjustmentsOf(dto: RequestPriceDto): RequestPriceAdjustments {
  return {
    off: [...dto.off],
    added: dto.added.map((a) => ({ label: a.label, amount: a.amount })),
    profit:
      dto.profitKind && dto.profitValue !== undefined
        ? { kind: dto.profitKind, value: dto.profitValue }
        : null,
    ownUnitPrice: dto.ownUnitPrice ?? null,
    clientColours: [...dto.clientColours],
  };
}

/** The same changes, as the pricing engine takes them (`quoteWith`). */
export function quoteAdjustments(a: RequestPriceAdjustments): QuoteAdjustments {
  return {
    off: new Set(a.off),
    added: a.added,
    profit: a.profit,
    // Prices kept before the owner could set one have none.
    ownUnitPrice: a.ownUnitPrice ?? null,
  };
}

/** A request's kept price from its JSON column (written only by `keepPrice`). */
export const keptPrice = (json: unknown): KeptRequestPrice | null =>
  json && typeof json === 'object' ? (json as KeptRequestPrice) : null;
