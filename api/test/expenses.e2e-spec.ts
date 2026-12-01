import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ExpenseAccount, ExpenseDetail, ExpenseList } from '@forgea/types';
import request from 'supertest';
import { studioDay } from '../src/common/studio-day.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs } from './commerce-helpers.js';
import { createApp } from './create-app.js';

/** What the studio pays to run: due days, payments in the books, undone, deleted. */
describe('Expenses (e2e)', () => {
  let app: NestExpressApplication;
  let cookie: string;
  const tag = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const get = (url: string) => http().get(url).set('Cookie', cookie);
  const post = (url: string, body: object) =>
    http().post(url).set(CSRF).set('Cookie', cookie).send(body);
  const del = (url: string) =>
    http().delete(url).set(CSRF).set('Cookie', cookie);
  const one = async (id: string) =>
    (await get(`/expenses/${id}`).expect(200)).body as ExpenseDetail;

  beforeAll(async () => {
    app = await createApp();
    cookie = (await signedInAs(app, Role.ADMIN)).cookie;
  });
  afterAll(() => app.close());

  it('comes due, is paid into the books, moves on; undone it is due again', async () => {
    const accounts = (await get('/expenses/accounts').expect(200))
      .body as ExpenseAccount[];
    const software = accounts.find((a) => a.code === '6100')!;
    expect(software.name).toBe('Software and subscriptions');
    const before = (await get('/expenses').expect(200)).body as ExpenseList;
    const day = studioDay();
    const body = {
      name: `Hosting ${tag}`,
      every: 'YEAR',
      amount: '120.00',
      accountId: software.id,
      paidFrom: 'BANK',
      dueOn: day,
      note: 'Business plan',
      active: true,
    };
    const { id } = (await post('/expenses', body).expect(201))
      .body as ExpenseDetail;
    await post('/expenses', body).expect(409);
    await post('/expenses', { ...body, name: `No ${tag}`, amount: '0' }).expect(
      400,
    );
    let e = await one(id);
    expect(e).toMatchObject({
      perYear: '120.00',
      perMonth: '10.00',
      state: 'SOON',
      payments: [],
    });
    const list = (await get('/expenses').expect(200)).body as ExpenseList;
    expect(Number(list.perYear) - Number(before.perYear)).toBeCloseTo(120);
    expect(list.due.count).toBe(before.due.count + 1);

    // The same form twice is one payment; the price may have changed.
    const pay = {
      requestKey: randomUUID(),
      amount: '125.00',
      paidFrom: 'BANK',
      date: day,
    };
    for (let i = 0; i < 2; i++)
      await post(`/expenses/${id}/payments`, pay).expect(204);
    e = await one(id);
    const nextYear = `${Number(day.slice(0, 4)) + 1}${day.slice(4)}`;
    expect(e).toMatchObject({
      paidThisYear: '125.00',
      state: null,
      lastPaidOn: day,
    });
    // (29 February comes to the 28th.)
    expect(e.dueOn!.slice(0, 7)).toBe(nextYear.slice(0, 7));
    expect(e.payments).toHaveLength(1);
    const entry = (
      await get(`/accounting/entries/${e.payments[0]!.entry.id}`).expect(200)
    ).body as { lines: { accountCode?: string; debit: string }[] };
    expect(entry.lines.some((l) => Number(l.debit) === 125)).toBe(true);
    await post(`/expenses/${id}/payments`, {
      ...pay,
      requestKey: randomUUID(),
      date: '2099-01-01',
    }).expect(400);

    // Paid, it stays; undone, it is due again and may go.
    await del(`/expenses/${id}`).expect(409);
    await del(`/expenses/${id}/payments/${e.payments[0]!.id}`).expect(204);
    e = await one(id);
    expect(e).toMatchObject({ dueOn: day, payments: [] });
    await del(`/expenses/${id}`).expect(204);

    const staff = await signedInAs(app, Role.STAFF);
    await http().get('/expenses').set('Cookie', staff.cookie).expect(403);
  });
});
