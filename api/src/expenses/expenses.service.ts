import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  EXPENSE_EVERY,
  EXPENSE_SOON_DAYS,
  type ExpenseAccount,
  type ExpenseDetail,
  type ExpenseList,
  type ExpenseView,
} from '@forgea/types';
import type { PayExpenseDto, SaveExpenseDto } from '@forgea/validation';
import { Payouts } from '../accounting/payouts.js';
import { Purchases } from '../accounting/purchases.js';
import { lock } from '../common/advisory-lock.js';
import { claimRequestKey } from '../common/request-key.js';
import { studioToday } from '../common/studio-day.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { AccountType } from '../generated/prisma/enums.js';
import { nextDue } from './due.js';

const withPayments = {
  account: { select: { id: true, code: true, name: true } },
  payments: {
    orderBy: [{ paidOn: 'desc' }, { createdAt: 'desc' }],
    include: {
      entry: { select: { id: true, number: true } },
      createdBy: { select: { name: true, email: true } },
    },
  },
} as const satisfies Prisma.ExpenseInclude;
type Row = Prisma.ExpenseGetPayload<{ include: typeof withPayments }>;

const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * What the studio pays to run, by the week, month or year, or once: what it comes to, what is
 * due, and each payment booked as an expense from the cash box or the bank. Posted entries
 * never change: a payment undone is reversed by the opposite entry.
 */
@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly purchases: Purchases,
    private readonly payouts: Payouts,
  ) {}

  async list(): Promise<ExpenseList> {
    const rows = await this.prisma.expense.findMany({
      orderBy: { name: 'asc' },
      include: withPayments,
    });
    const items = rows.map(toView);
    const sum = (of: (e: ExpenseView) => string) =>
      items.reduce((n, e) => n.plus(of(e)), D(0)).toFixed(2);
    const today = iso(studioToday());
    const due = items.filter(
      (e) => e.active && e.dueOn !== null && e.dueOn <= today,
    );
    return {
      items,
      perMonth: sum((e) => e.perMonth),
      perYear: sum((e) => e.perYear),
      paidThisYear: sum((e) => e.paidThisYear),
      due: {
        count: due.length,
        amount: due.reduce((n, e) => n.plus(e.amount), D(0)).toFixed(2),
      },
    };
  }

  accounts(): Promise<ExpenseAccount[]> {
    return this.prisma.account.findMany({
      where: { type: AccountType.EXPENSE, active: true },
      orderBy: { code: 'asc' },
      select: { id: true, code: true, name: true },
    });
  }

  async one(id: string): Promise<ExpenseDetail> {
    const row = await this.prisma.expense.findUnique({
      where: { id },
      include: withPayments,
    });
    if (!row) throw new NotFoundException('No such expense');
    return {
      ...toView(row),
      payments: row.payments.map((p) => ({
        id: p.id,
        amount: p.amount.toFixed(2),
        paidOn: iso(p.paidOn),
        entry: { id: p.entry.id, number: p.entry.number ?? '' },
        by: p.createdBy ? (p.createdBy.name ?? p.createdBy.email) : null,
      })),
    };
  }

  async create(dto: SaveExpenseDto): Promise<ExpenseDetail> {
    const due = dueOf(dto);
    const { id } = await this.saved(dto, () =>
      this.prisma.expense.create({
        data: { ...values(dto), dueOn: due, anchorOn: due ?? studioToday() },
        select: { id: true },
      }),
    );
    return this.one(id);
  }

  async update(id: string, dto: SaveExpenseDto): Promise<ExpenseDetail> {
    const row = await this.prisma.expense.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('No such expense');
    const due = dueOf(dto);
    // Another day, or another period, counts from it.
    const moved =
      due !== null &&
      (due.getTime() !== row.dueOn?.getTime() || dto.every !== row.every);
    await this.saved(dto, () =>
      this.prisma.expense.update({
        where: { id },
        data: {
          ...values(dto),
          dueOn: due,
          ...(moved ? { anchorOn: due } : {}),
        },
      }),
    );
    return this.one(id);
  }

  async pay(id: string, dto: PayExpenseDto, actorId: string): Promise<void> {
    const date = new Date(dto.date);
    if (Number.isNaN(date.getTime()) || date > studioToday())
      throw new BadRequestException('A payment cannot be dated in the future');
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `expense:${id}`);
      const row = await tx.expense.findUnique({ where: { id } });
      if (!row) throw new NotFoundException('No such expense');
      if (!(await claimRequestKey(tx, dto.requestKey, 'expense'))) return;
      const entry = await this.purchases.book(tx, {
        paidFrom: dto.paidFrom,
        amount: D(dto.amount),
        label: row.name,
        accountId: row.accountId,
        actorId,
        date,
      });
      await tx.expensePayment.create({
        data: {
          expenseId: id,
          amount: dto.amount,
          paidOn: date,
          dueOn: row.dueOn,
          entryId: entry.id,
          createdById: actorId,
        },
      });
      await tx.expense.update({
        where: { id },
        data: { dueOn: nextDue(row.anchorOn, row.every, row.dueOn ?? date) },
      });
    });
  }

  async unpay(id: string, paymentId: string, actorId: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await lock(tx, `expense:${id}`);
      const payment = await tx.expensePayment.findFirst({
        where: { id: paymentId, expenseId: id },
      });
      if (!payment) throw new NotFoundException('No such payment');
      await this.payouts.undo(tx, payment.entryId, studioToday(), actorId);
      await tx.expensePayment.delete({ where: { id: paymentId } });
      // The last one undone: what it paid is due again.
      const later = await tx.expensePayment.count({
        where: { expenseId: id, createdAt: { gt: payment.createdAt } },
      });
      if (later === 0)
        await tx.expense.update({
          where: { id },
          data: { dueOn: payment.dueOn },
        });
    });
  }

  private async saved<T>(
    dto: SaveExpenseDto,
    write: () => Promise<T>,
  ): Promise<T> {
    const account = await this.prisma.account.findFirst({
      where: { id: dto.accountId, type: AccountType.EXPENSE },
      select: { id: true },
    });
    if (!account)
      throw new BadRequestException('Choose what kind of expense it is');
    try {
      return await write();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      )
        throw new ConflictException('There is already an expense of that name');
      throw error;
    }
  }
}

const dueOf = (dto: SaveExpenseDto): Date | null => {
  if (!dto.dueOn) return null;
  const day = new Date(dto.dueOn);
  if (Number.isNaN(day.getTime()))
    throw new BadRequestException('Choose the day');
  return day;
};

const values = (dto: SaveExpenseDto) => ({
  name: dto.name,
  every: dto.every,
  amount: dto.amount,
  accountId: dto.accountId,
  paidFrom: dto.paidFrom,
  note: dto.note,
  active: dto.active,
});

function toView(e: Row): ExpenseView {
  const today = studioToday();
  const perYear = e.active
    ? e.amount.times(EXPENSE_EVERY[e.every].perYear)
    : D(0);
  const days = e.dueOn
    ? (e.dueOn.getTime() - today.getTime()) / DAY_MS
    : Infinity;
  return {
    id: e.id,
    name: e.name,
    every: e.every,
    amount: e.amount.toFixed(2),
    account: e.account,
    paidFrom: e.paidFrom,
    dueOn: e.dueOn ? iso(e.dueOn) : null,
    state: !e.active
      ? null
      : days < 0
        ? 'LATE'
        : days <= EXPENSE_SOON_DAYS
          ? 'SOON'
          : null,
    note: e.note,
    active: e.active,
    perYear: perYear.toFixed(2),
    perMonth: perYear.div(12).toFixed(2),
    lastPaidOn: e.payments[0] ? iso(e.payments[0].paidOn) : null,
    paidThisYear: e.payments
      .filter((p) => p.paidOn.getUTCFullYear() === today.getUTCFullYear())
      .reduce((n, p) => n.plus(p.amount), D(0))
      .toFixed(2),
  };
}
