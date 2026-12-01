import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type PersonDetail,
  type PersonView,
  SHARE_REASONS,
  type ShareView,
} from '@forgea/types';
import type { PaySharesDto, SavePersonDto } from '@forgea/validation';
import { Payouts } from '../accounting/payouts.js';
import { lock } from '../common/advisory-lock.js';
import { claimRequestKey } from '../common/request-key.js';
import { studioToday } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);

export const withShare = {
  person: { select: { id: true, name: true } },
  order: { select: { id: true, orderNumber: true, customerName: true } },
  paidEntry: { select: { id: true, number: true, date: true } },
} as const satisfies Prisma.OrderShareInclude;
export type ShareRow = Prisma.OrderShareGetPayload<{
  include: typeof withShare;
}>;

export const toShare = (s: ShareRow): ShareView => ({
  id: s.id,
  person: s.person,
  order: {
    id: s.order.id,
    orderNumber: s.order.orderNumber,
    customer: s.order.customerName,
  },
  reason: s.reason,
  amount: s.amount.toFixed(2),
  percent: s.percent?.toString() ?? null,
  base: s.base,
  note: s.note,
  createdAt: s.createdAt.toISOString(),
  paid: s.paidEntry
    ? {
        entryId: s.paidEntry.id,
        number: s.paidEntry.number ?? '',
        date: s.paidEntry.date.toISOString().slice(0, 10),
      }
    : null,
});

/** The day money moved, never in the future. */
export function paidDay(date: string | undefined): Date {
  const day = date ? new Date(date) : studioToday();
  if (Number.isNaN(day.getTime()) || day > studioToday())
    throw new BadRequestException('A payment cannot be dated in the future');
  return day;
}

type PersonRow = Prisma.PersonGetPayload<{
  include: { shares: { include: typeof withShare } };
}>;

/** The people who work with the studio: what each got of orders, paid and still owed. */
@Injectable()
export class PeopleService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payouts: Payouts,
  ) {}

  async list(): Promise<PersonView[]> {
    const rows = await this.prisma.person.findMany({
      orderBy: { name: 'asc' },
      include: { shares: { include: withShare } },
    });
    return rows.map(toPerson);
  }

  async get(id: string): Promise<PersonDetail> {
    const row = await this.prisma.person.findUnique({
      where: { id },
      include: {
        shares: { include: withShare, orderBy: { createdAt: 'desc' } },
      },
    });
    if (!row) throw new NotFoundException('No such person');
    return { ...toPerson(row), shares: row.shares.map(toShare) };
  }

  async create(dto: SavePersonDto): Promise<PersonDetail> {
    const { id } = await this.unique(() =>
      this.prisma.person.create({ data: values(dto), select: { id: true } }),
    );
    return this.get(id);
  }

  async update(id: string, dto: SavePersonDto): Promise<PersonDetail> {
    await this.unique(() =>
      this.prisma.person.update({ where: { id }, data: values(dto) }),
    );
    return this.get(id);
  }

  /** Pays the shares ticked: all of them, or none. */
  async pay(id: string, dto: PaySharesDto, actorId: string): Promise<void> {
    const date = paidDay(dto.date);
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `person:${id}`);
      if (!(await claimRequestKey(tx, dto.requestKey, 'shares'))) return;
      const ids = [...new Set(dto.shareIds)];
      const shares = await tx.orderShare.findMany({
        where: { id: { in: ids }, personId: id, paidEntryId: null },
        include: withShare,
      });
      if (shares.length !== ids.length)
        throw new ConflictException(
          'Some of it is already paid: reload the page',
        );
      for (const s of shares)
        await payShare(tx, this.payouts, s, dto.paidFrom, date, actorId);
    });
  }

  async unpay(shareId: string, actorId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const share = await tx.orderShare.findUnique({ where: { id: shareId } });
      if (!share) throw new NotFoundException('No such share');
      await lock(tx, `person:${share.personId}`);
      const now = await tx.orderShare.findUniqueOrThrow({
        where: { id: shareId },
      });
      if (!now.paidEntryId)
        throw new ConflictException('This share is not paid');
      await this.payouts.undo(tx, now.paidEntryId, studioToday(), actorId);
      await tx.orderShare.update({
        where: { id: shareId },
        data: { paidEntryId: null },
      });
    });
  }

  private async unique<T>(run: () => Promise<T>): Promise<T> {
    try {
      return await run();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002')
          throw new ConflictException('Someone has this name already');
        if (error.code === 'P2025')
          throw new NotFoundException('No such person');
      }
      throw error;
    }
  }
}

/** One share paid, in the books (the caller holds the person's lock). */
export async function payShare(
  tx: Prisma.TransactionClient,
  payouts: Payouts,
  s: ShareRow,
  paidFrom: 'CASH' | 'BANK',
  date: Date,
  actorId: string,
): Promise<void> {
  const entry = await payouts.pay(tx, {
    paidFrom,
    date,
    amount: s.amount,
    label: `${s.person.name}: ${SHARE_REASONS[s.reason].toLowerCase()}, ${s.order.orderNumber}`,
    orderId: s.order.id,
    actorId,
  });
  await tx.orderShare.update({
    where: { id: s.id },
    data: { paidEntryId: entry.id },
  });
}

const values = (dto: SavePersonDto) => ({
  name: dto.name,
  role: dto.role,
  phone: dto.phone || null,
  note: dto.note,
  percent: dto.percent ?? null,
  base: dto.percent ? (dto.base ?? null) : null,
  active: dto.active,
});

function toPerson(p: PersonRow): PersonView {
  const sum = (rows: ShareRow[]) =>
    rows.reduce((n, s) => n.plus(s.amount), D(0)).toFixed(2);
  return {
    id: p.id,
    name: p.name,
    role: p.role,
    phone: p.phone,
    note: p.note,
    percent: p.percent?.toString() ?? null,
    base: p.base,
    active: p.active,
    orders: new Set(p.shares.map((s) => s.orderId)).size,
    earned: sum(p.shares),
    paid: sum(p.shares.filter((s) => s.paidEntryId)),
    owed: sum(p.shares.filter((s) => !s.paidEntryId)),
  };
}
