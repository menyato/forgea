import { Injectable } from '@nestjs/common';
import { studioDayEnd } from '../common/studio-day.js';
import { setStatusActor } from '../common/status-actor.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { CustomRequestStatus } from '../generated/prisma/enums.js';

interface SentQuotation {
  id: string;
  number: string;
  total: Prisma.Decimal;
  validUntil: Date;
  customRequestId: string | null;
}

/**
 * A custom request answered by a quotation follows it: sent, it is the request's quote (the
 * customer answers it on the quotation); changed, the quote changes; declined, so is the request;
 * withdrawn, the request waits for a quote again. (Accepted: in the order's own transaction.)
 */
@Injectable()
export class RequestQuotations {
  constructor(private readonly prisma: PrismaService) {}

  async sent(q: SentQuotation, actorId: string | null): Promise<void> {
    const expires = studioDayEnd(q.validUntil);
    // Nothing to accept (a past date, nothing to pay): the request stays as it is.
    if (!q.customRequestId || expires <= new Date() || q.total.lte(0)) return;
    const id = q.customRequestId;
    await this.prisma.$transaction(async (tx) => {
      await setStatusActor(tx, actorId, `Quotation ${q.number}`);
      await tx.customRequest.updateMany({
        where: {
          id,
          orderId: null,
          status: {
            in: [
              CustomRequestStatus.SUBMITTED,
              CustomRequestStatus.QUOTED,
              CustomRequestStatus.DECLINED,
            ],
          },
        },
        data: {
          status: CustomRequestStatus.QUOTED,
          quotationId: q.id,
          quotedPrice: q.total,
          quoteNote: null,
          quotedAt: new Date(),
          quoteExpiresAt: expires,
          quotedByUserId: actorId,
        },
      });
    });
  }

  /** The quotation changed while it is a request's quote: the price and date follow. */
  async changed(q: SentQuotation): Promise<void> {
    const expires = studioDayEnd(q.validUntil);
    if (expires <= new Date() || q.total.lte(0)) return;
    await this.prisma.customRequest.updateMany({
      where: { quotationId: q.id, status: CustomRequestStatus.QUOTED },
      data: {
        quotedPrice: q.total,
        quotedAt: new Date(),
        quoteExpiresAt: expires,
      },
    });
  }

  async declined(
    quotationId: string,
    actorId: string | null,
    reason: string | null,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await setStatusActor(tx, actorId, reason);
      await tx.customRequest.updateMany({
        where: { quotationId, status: CustomRequestStatus.QUOTED },
        data: { status: CustomRequestStatus.DECLINED },
      });
    });
  }

  /** Cancelled, or linked to something else: the request waits for a quote again. */
  async withdrawn(quotationId: string, actorId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await setStatusActor(tx, actorId, null);
      await tx.customRequest.updateMany({
        where: { quotationId, status: CustomRequestStatus.QUOTED },
        data: {
          status: CustomRequestStatus.SUBMITTED,
          quotationId: null,
          quotedPrice: null,
          quoteNote: null,
          quotedAt: null,
          quoteExpiresAt: null,
          quotedByUserId: null,
        },
      });
    });
  }
}
