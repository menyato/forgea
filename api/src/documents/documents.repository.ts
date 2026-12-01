import { Injectable } from '@nestjs/common';
import type { DocumentSettings } from '@forgea/types';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { EntryType } from '../generated/prisma/enums.js';

/** At most one row (id = 1); none means the standard forms. */
const SINGLETON = { id: 1 } as const;

const orderForPrint = {
  user: { select: { email: true } },
  items: { orderBy: { id: 'asc' } },
  // Its own costs the studio wants seen on the invoice.
  costs: { where: { onInvoice: true }, orderBy: { createdAt: 'asc' } },
} as const satisfies Prisma.OrderInclude;
export type PrintOrderRow = Prisma.OrderGetPayload<{
  include: typeof orderForPrint;
}>;

const entryForPrint = {
  customer: { select: { name: true, email: true, phone: true } },
  order: { include: orderForPrint },
  lines: { include: { account: { select: { type: true } }, tax: true } },
  reversedEntry: {
    select: { number: true, invoiceKind: true },
  },
} as const satisfies Prisma.JournalEntryInclude;
export type PrintEntryRow = Prisma.JournalEntryGetPayload<{
  include: typeof entryForPrint;
}>;

@Injectable()
export class DocumentsRepository {
  constructor(private readonly prisma: PrismaService) {}

  async settings(): Promise<unknown> {
    const row = await this.prisma.documentSettings.findUnique({
      where: SINGLETON,
    });
    return row?.settings ?? null;
  }

  async save(settings: DocumentSettings, adminId: string): Promise<void> {
    const data = {
      settings: settings as unknown as Prisma.InputJsonObject,
      updatedByUserId: adminId,
    };
    await this.prisma.documentSettings.upsert({
      where: SINGLETON,
      update: data,
      create: { ...SINGLETON, ...data },
    });
  }

  async clear(): Promise<void> {
    await this.prisma.documentSettings.deleteMany({ where: SINGLETON });
  }

  invoice(id: string): Promise<PrintEntryRow | null> {
    return this.prisma.journalEntry.findFirst({
      where: { id, type: { in: [EntryType.INVOICE, EntryType.CREDIT_NOTE] } },
      include: entryForPrint,
    });
  }

  payment(id: string) {
    return this.prisma.journalEntry.findFirst({
      where: { id, type: EntryType.PAYMENT, state: 'POSTED' },
      include: {
        ...entryForPrint,
        journal: { select: { type: true } },
      },
    });
  }

  order(id: string): Promise<PrintOrderRow | null> {
    return this.prisma.order.findUnique({
      where: { id },
      include: orderForPrint,
    });
  }
}
