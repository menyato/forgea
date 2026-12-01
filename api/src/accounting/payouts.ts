import {
  BadRequestException,
  ConflictException,
  Injectable,
} from '@nestjs/common';
import type { Prisma } from '../generated/prisma/client.js';
import { EntryType } from '../generated/prisma/enums.js';
import { Ledger } from './ledger.service.js';

/**
 * What people are paid of orders: an expense ("Shares paid to people") out of the cash box or
 * the bank, posted through the Ledger in the caller's transaction, and undone by the opposite
 * entry (posted entries never change).
 */
@Injectable()
export class Payouts {
  constructor(private readonly ledger: Ledger) {}

  async pay(
    tx: Prisma.TransactionClient,
    p: {
      paidFrom: 'CASH' | 'BANK';
      date: Date;
      amount: Prisma.Decimal;
      label: string;
      orderId: string;
      actorId: string;
    },
  ): Promise<{ id: string; number: string }> {
    const settings = await tx.accountingSettings.findUniqueOrThrow({
      where: { id: 1 },
      select: {
        sharesAccountId: true,
        cashJournal: { select: { id: true, defaultAccountId: true } },
        bankJournal: { select: { id: true, defaultAccountId: true } },
      },
    });
    if (!settings.sharesAccountId)
      throw new BadRequestException(
        'Shares have no expense account yet (Accounting settings)',
      );
    const journal =
      p.paidFrom === 'CASH' ? settings.cashJournal : settings.bankJournal;
    return this.ledger.post(
      {
        type: EntryType.ENTRY,
        journalId: journal.id,
        date: p.date,
        label: p.label,
        orderId: p.orderId,
        lines: [
          {
            accountId: settings.sharesAccountId,
            label: p.label,
            debit: p.amount,
          },
          {
            accountId: journal.defaultAccountId,
            label: p.label,
            credit: p.amount,
          },
        ],
      },
      p.actorId,
      tx,
    );
  }

  /** The opposite of an entry (a payout, an order's cost): the money is back where it was. */
  async undo(
    tx: Prisma.TransactionClient,
    entryId: string,
    date: Date,
    actorId: string,
  ): Promise<void> {
    const entry = await tx.journalEntry.findUniqueOrThrow({
      where: { id: entryId },
      include: { lines: true, reversal: { select: { id: true } } },
    });
    if (entry.reversal)
      throw new ConflictException('This payment was already undone');
    await this.ledger.post(
      {
        type: entry.type,
        journalId: entry.journalId,
        date,
        label: `Undone: ${entry.label}`,
        orderId: entry.orderId,
        reversedEntryId: entry.id,
        lines: entry.lines.map((l) => ({
          accountId: l.accountId,
          label: l.label,
          debit: l.credit,
          credit: l.debit,
        })),
      },
      actorId,
      tx,
    );
  }
}
