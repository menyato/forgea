import type {
  BusinessInsights,
  OrderListItem,
  Page,
  Printable,
  PrintDelivery,
  PrintJobListItem,
  StaffOrder,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { studioDay } from '../src/common/studio-day.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs, signedInCustomer } from './commerce-helpers.js';
import { createApp } from './create-app.js';
import {
  createStudio,
  moveOrder,
  placeOrder,
  type Studio,
  useRoundPricing,
} from './studio-helpers.js';

/** Orders follow their print runs; the studio decides what the courier collects and keeps. */
describe('Orders, their prints and the courier (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let staff: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  let printerId: string;
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).set(CSRF).set('Cookie', cookie).send(body),
  });
  const rules = (over: object = {}) =>
    as(admin.cookie)
      .put('/store-settings/orders', {
        ordersFollowPrints: true,
        courierKeepsFee: false,
        ...over,
      })
      .expect(200);
  const order = async (id: string) =>
    (await as(staff.cookie).get(`/orders/${id}`).expect(200))
      .body as StaffOrder;
  const jobsOf = async (orderId: string) =>
    (
      (await as(staff.cookie).get(`/print-jobs?orderId=${orderId}`).expect(200))
        .body as Page<PrintJobListItem>
    ).items;
  const step = (id: string, body: object) =>
    as(staff.cookie).patch(`/print-jobs/${id}`, body).expect(200);
  const done = (id: string, more: object = {}) =>
    step(id, {
      status: 'DONE',
      actualGrams: '100',
      actualHours: '1',
      ...more,
    });
  const place = async (
    quantity: number,
    delivery = false,
    paymentMethod: 'COD' | 'TRANSFER' = 'COD',
  ) => {
    const customer = await signedInCustomer(app);
    return placeOrder(
      app,
      customer.cookie,
      studio,
      { size: 'standard', colour: 'red', quantity },
      { paymentMethod, delivery },
    );
  };

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    staff = await signedInAs(app, Role.STAFF);
    restorePricing = await useRoundPricing(app, admin.cookie);
    studio = await createStudio(app);
    printerId = (
      await as(staff.cookie)
        .post('/printers', {
          name: `Follow ${randomUUID().slice(0, 8)}`,
          watts: 200,
          active: true,
        })
        .expect(201)
    ).body.id;
    await rules();
  });
  afterAll(async () => {
    await rules();
    await restorePricing();
    await app.close();
  });

  it('in production when a run starts, ready when everything is printed, back when something is printed again', async () => {
    const o = await place(3);
    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED']);
    // Planned before production: starting it starts the order.
    const reel = await prisma.stockItem.findFirstOrThrow({
      where: { active: true },
    });
    const line = (await order(o.id)).items[0]!;
    const first = (
      await as(staff.cookie)
        .post('/print-jobs', {
          orderId: o.id,
          orderItemId: line.id,
          printerId,
          stockItemId: reel.id,
          quantity: 3,
          grams: '300',
          hours: '3',
          requestKey: randomUUID(),
        })
        .expect(201)
    ).body as PrintJobListItem;
    expect(first.orderStatus).toBe('CONFIRMED');
    await step(first.id, { status: 'PRINTING' });
    expect(await order(o.id)).toMatchObject({
      status: 'IN_PRODUCTION',
      prints: { runs: 1, done: 0, complete: false },
    });

    // Two good of three: the missing one is printed again, so it is not ready.
    await done(first.id, { goodPieces: 2 });
    expect((await order(o.id)).status).toBe('IN_PRODUCTION');
    const listed = (
      (await as(staff.cookie).get(`/orders?q=${o.orderNumber}`).expect(200))
        .body as Page<OrderListItem>
    ).items[0]!;
    expect(listed.prints).toMatchObject({ runs: 2, done: 1, complete: false });

    const again = (await jobsOf(o.id)).find((j) => j.id !== first.id)!;
    await step(again.id, { status: 'PRINTING' });
    await done(again.id);
    const ready = await order(o.id);
    expect(ready).toMatchObject({
      status: 'READY',
      prints: { runs: 2, done: 2, complete: true },
    });
    expect(ready.history.at(-1)!.changedBy).toBe(staff.user.email);
    expect(ready.nextStatuses).toContain('IN_PRODUCTION');

    // Back to production: its filament isn't taken again, and no run is added.
    const takes = () =>
      prisma.stockMovement.count({ where: { orderItemId: line.id } });
    const before = await takes();
    await moveOrder(app, staff.cookie, o.id, ['IN_PRODUCTION']);
    expect(await takes()).toBe(before);
    expect(await jobsOf(o.id)).toHaveLength(2);
    expect((await order(o.id)).status).toBe('IN_PRODUCTION');
  });

  it('a failed run nobody reprints, a run still waiting, or the setting off leave it to the team', async () => {
    const o = await place(1);
    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED', 'IN_PRODUCTION']);
    const [job] = await jobsOf(o.id);
    await step(job!.id, { printerId });
    await step(job!.id, { status: 'PRINTING' });
    await step(job!.id, { status: 'FAILED', reprint: false });
    expect(await order(o.id)).toMatchObject({
      status: 'IN_PRODUCTION',
      prints: { complete: false },
    });

    await rules({ ordersFollowPrints: false });
    const own = await place(1);
    await moveOrder(app, staff.cookie, own.id, ['CONFIRMED', 'IN_PRODUCTION']);
    const [run] = await jobsOf(own.id);
    await step(run!.id, { printerId });
    await step(run!.id, { status: 'PRINTING' });
    await done(run!.id);
    expect(await order(own.id)).toMatchObject({
      status: 'IN_PRODUCTION',
      prints: { complete: true },
    });
    await rules();
  });

  const note = async (id: string) =>
    (
      (await as(staff.cookie).get(`/documents/deliveries/${id}`).expect(200))
        .body as Printable<PrintDelivery>
    ).document;
  const courier = (id: string, body: object) =>
    as(staff.cookie).put(`/orders/${id}/courier`, body);
  const payments = async (id: string) =>
    (
      (
        await as(staff.cookie)
          .get(`/accounting/orders/${id}/payments`)
          .expect(200)
      ).body as { method: string; amount: string }[]
    ).map((p) => [p.method, p.amount]);
  const feeEntries = (id: string) =>
    prisma.journalEntry.findMany({
      where: { orderId: id, type: 'ENTRY' },
      include: { lines: { include: { account: true } } },
    });
  const DELIVER = ['IN_PRODUCTION', 'READY', 'OUT_FOR_DELIVERY', 'DELIVERED'];

  it('the studio decides what is collected and who keeps the fee: paper, payment and books follow', async () => {
    const o = await place(1, true);
    const total = o.total.toFixed(2);
    const fee = o.deliveryFee.toFixed(2);
    expect(Number(fee)).toBeGreaterThan(0);
    // Automatic, cash on delivery: all of it, the fee the studio's.
    expect((await order(o.id)).courier).toMatchObject({
      choice: 'AUTO',
      collect: total,
      keeps: '0.00',
      toStudio: total,
    });
    // Too much, nothing, no amount: refused.
    for (const body of [
      { collect: 'AMOUNT', amount: '99999.00' },
      { collect: 'AMOUNT', amount: '0.00' },
      { collect: 'AMOUNT' },
      { collect: 'SOMETIMES' },
    ])
      await courier(o.id, body).expect(400);
    const customer = await signedInCustomer(app);
    await as(customer.cookie)
      .put(`/orders/${o.id}/courier`, { collect: 'PAID' })
      .expect(403);

    for (const [collect, collectState] of [
      ['PAID', 'PAID'],
      ['NOTHING', 'LATER'],
    ] as const) {
      await courier(o.id, { collect }).expect(200);
      expect(await note(o.id)).toMatchObject({ collect: '0.00', collectState });
    }
    const part = o.total.minus(1).toFixed(2);
    await courier(o.id, {
      collect: 'AMOUNT',
      amount: part,
      keepsFee: true,
    }).expect(200);
    expect(await note(o.id)).toMatchObject({
      collect: part,
      collectState: 'COLLECT',
      keeps: fee,
      toStudio: o.total.minus(1).minus(o.deliveryFee).toFixed(2),
    });

    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED', ...DELIVER]);
    expect(await payments(o.id)).toEqual([['CASH', part]]);
    const [entry, ...more] = await feeEntries(o.id);
    expect(more).toEqual([]);
    expect(
      entry!.lines.map((l) => [
        l.account.type,
        l.debit.toFixed(2),
        l.credit.toFixed(2),
      ]),
    ).toEqual(
      expect.arrayContaining([
        ['EXPENSE', fee, '0.00'],
        ['CASH', '0.00', fee],
      ]),
    );
    // Closed: it no longer changes.
    await courier(o.id, { collect: 'PAID' }).expect(409);

    // The Business page says what its revenue is, and that a dollar is still owed.
    const day = studioDay();
    const business = (
      await as(admin.cookie).get(`/insights?from=${day}&to=${day}`).expect(200)
    ).body as BusinessInsights;
    expect(business.sales.find((s) => s.order?.id === o.id)).toMatchObject({
      invoice: true,
      owed: '1.00',
      amount: total,
      customer: 'Test Customer',
    });
  });

  it('a transfer collects nothing unless asked; the fee follows the settings unless the order says', async () => {
    await rules({ courierKeepsFee: true });
    const o = await place(1, true, 'TRANSFER');
    expect(await note(o.id)).toMatchObject({
      collect: '0.00',
      collectState: 'LATER',
      keeps: o.deliveryFee.toFixed(2),
    });
    await courier(o.id, { collect: 'AUTO', keepsFee: false }).expect(200);
    expect((await order(o.id)).courier).toMatchObject({
      keepsFee: false,
      keepsByDefault: true,
      keeps: '0.00',
    });
    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED', ...DELIVER]);
    expect(await payments(o.id)).toEqual([]);
    expect(await feeEntries(o.id)).toEqual([]);
    await rules();
  });
});
