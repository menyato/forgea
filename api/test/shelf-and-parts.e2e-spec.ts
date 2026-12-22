import type {
  MakingView,
  Page,
  PieceDetail,
  PieceView,
  PrintJobListItem,
  ReadyPieceView,
  StaffOrder,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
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

/** The shelf is the board's "On the shelf"; products made in several prints know each one. */
describe('The shelf, and prints in parts (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let staff: Awaited<ReturnType<typeof signedInAs>>;
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  let printerId: string;
  const tag = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const me = {
    get: (url: string) => http().get(url).set('Cookie', staff.cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', staff.cookie).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).set(CSRF).set('Cookie', staff.cookie).send(body),
  };
  const shelf = async (name: string) =>
    (
      (await me.get('/ready-pieces?all=true').expect(200))
        .body as ReadyPieceView[]
    ).find((p) => p.name === name);
  const board = async (name: string) =>
    (
      (
        await me
          .get(`/pieces?limit=50&q=${encodeURIComponent(name)}`)
          .expect(200)
      ).body as Page<PieceView>
    ).items;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    staff = await signedInAs(app, Role.STAFF);
    restorePricing = await useRoundPricing(app, admin.cookie);
    studio = await createStudio(app);
    printerId = (
      await me
        .post('/printers', { name: `Shelf ${tag}`, watts: 200, active: true })
        .expect(201)
    ).body.id as string;
  });
  afterAll(async () => {
    await restorePricing();
    await app.close();
  });

  it('a piece moved on the board moves the shelf, and one taken from the shelf moves the board', async () => {
    const name = `Vase ${tag}`;
    await me
      .post('/ready-pieces', {
        name,
        quantity: 3,
        unitCost: '2.00',
        requestKey: randomUUID(),
      })
      .expect((r) => expect([200, 201, 204]).toContain(r.status));
    // On the board at once.
    const [piece] = await board(name);
    expect(piece).toMatchObject({ stage: 'IN_SHOP', quantity: 3 });
    expect(await shelf(name)).toMatchObject({ onHand: 3 });

    // Off the shelf on the board, and back.
    await me.patch(`/pieces/${piece!.id}`, { stage: 'IN_LAB' }).expect(200);
    expect(await shelf(name)).toMatchObject({ onHand: 0 });
    await me.patch(`/pieces/${piece!.id}`, { stage: 'IN_SHOP' }).expect(200);
    expect(await shelf(name)).toMatchObject({ onHand: 3, unitCost: '2.00' });

    // One sold from the shelf: it is split off and sold on the board.
    const ready = (await shelf(name))!;
    await me
      .post(`/ready-pieces/${ready.id}/take`, { kind: 'SOLD', quantity: 1 })
      .expect((r) => expect([200, 201]).toContain(r.status));
    expect(await shelf(name)).toMatchObject({ onHand: 2 });
    expect(
      (await board(name)).map((p) => [p.stage, p.quantity]).sort(),
    ).toEqual([
      ['IN_SHOP', 2],
      ['SOLD', 1],
    ]);

    // How many, corrected on the board; counted on the shelf.
    await me.patch(`/pieces/${piece!.id}`, { quantity: 5 }).expect(200);
    expect(await shelf(name)).toMatchObject({ onHand: 5 });
    await me
      .post(`/ready-pieces/${ready.id}/count`, { counted: 4 })
      .expect((r) => expect([200, 201]).toContain(r.status));
    const left = (await board(name)).filter((p) => p.stage === 'IN_SHOP');
    expect(left.reduce((n, p) => n + p.quantity, 0)).toBe(4);
  });

  it('a product made of two prints makes a run for each; it is whole when both are done', async () => {
    await prisma.product.update({
      where: { id: studio.product.id },
      data: {
        printParts: [
          { name: 'Base', grams: '60', printHours: '3', colours: [] },
          { name: 'Shade', grams: '40', printHours: '1.5', colours: [] },
        ],
      },
    });
    const customer = await signedInCustomer(app);
    const o = await placeOrder(
      app,
      customer.cookie,
      studio,
      { size: 'standard', colour: 'red', quantity: 1 },
      { paymentMethod: 'COD', delivery: false },
    );
    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED', 'IN_PRODUCTION']);
    const runs = async () =>
      (
        (await me.get(`/print-jobs?orderId=${o.id}`).expect(200))
          .body as Page<PrintJobListItem>
      ).items;
    const jobs = await runs();
    expect(jobs.map((j) => j.part).sort()).toEqual(['Base', 'Shade']);
    const line = (
      (await me.get(`/orders/${o.id}`).expect(200)).body as StaffOrder
    ).items[0]!;
    const ordered = async () =>
      -(
        (
          await prisma.stockMovement.aggregate({
            where: { orderItemId: line.id, kind: 'ORDER' },
            _sum: { grams: true },
          })
        )._sum.grams ?? 0
      );
    expect(jobs.reduce((n, j) => n + Math.round(Number(j.grams)), 0)).toBe(
      await ordered(),
    );
    const making = async () =>
      (
        (
          await me
            .get(`/pieces/making?productId=${studio.product.id}`)
            .expect(200)
        ).body as MakingView[]
      ).find((l) => l.orderNumber === o.orderNumber);
    expect(await making()).toMatchObject({ done: 0, hoursLeft: '4.50' });

    // The base done at exactly its grams: no correction, and it isn't whole yet.
    const base = jobs.find((j) => j.part === 'Base')!;
    const shade = jobs.find((j) => j.part === 'Shade')!;
    const print = async (j: PrintJobListItem) => {
      await me.patch(`/print-jobs/${j.id}`, { printerId }).expect(200);
      await me.patch(`/print-jobs/${j.id}`, { status: 'PRINTING' }).expect(200);
      await me
        .patch(`/print-jobs/${j.id}`, {
          status: 'DONE',
          actualGrams: String(Math.round(Number(j.grams))),
          actualHours: j.hours,
        })
        .expect(200);
    };
    await print(base);
    expect(
      await prisma.stockMovement.count({ where: { printJobId: base.id } }),
    ).toBe(0);
    expect(await making()).toMatchObject({ done: 1, hoursLeft: '1.50' });
    expect(
      (await me.get(`/orders/${o.id}`).expect(200)).body as StaffOrder,
    ).toMatchObject({ status: 'IN_PRODUCTION' });
    expect(await prisma.piece.count({ where: { orderItemId: line.id } })).toBe(
      0,
    );
    await print(shade);
    expect(await prisma.piece.count({ where: { orderItemId: line.id } })).toBe(
      1,
    );
    expect(await making()).toBeUndefined();
    expect(
      (await me.get(`/orders/${o.id}`).expect(200)).body as StaffOrder,
    ).toMatchObject({ status: 'READY' });

    // Printed for the studio: its two prints are ticked one by one.
    const started = (
      await me
        .post('/stock/studio-prints', {
          productId: studio.product.id,
          quantity: 1,
          colour: 'Red',
          printing: true,
          requestKey: randomUUID(),
        })
        .expect((r) => expect([200, 201]).toContain(r.status))
    ).body as { pieceId: string };
    const piece = async () =>
      (await me.get(`/pieces/${started.pieceId}`).expect(200))
        .body as PieceDetail;
    expect((await piece()).parts.map((p) => [p.name, p.status])).toEqual([
      ['Base', 'TODO'],
      ['Shade', 'TODO'],
    ]);
    const move = (body: object, status = 200) =>
      me.patch(`/pieces/${started.pieceId}/parts`, body).expect(status);
    const taken = async () =>
      -(
        (
          await prisma.stockMovement.aggregate({
            where: { pieceId: started.pieceId },
            _sum: { grams: true },
          })
        )._sum.grams ?? 0
      );
    await move({ part: 7, status: 'DONE' }, 409);
    // The base was printed and recorded before: nothing comes off for it.
    await move({
      part: 0,
      status: 'DONE',
      doneOn: '2026-11-08',
      recorded: true,
    });
    expect(await taken()).toBeCloseTo(0);
    // The shade fails halfway, is done, isn't after all, then is.
    await move({ part: 1, status: 'PRINTING' });
    await move({ part: 1, status: 'FAILED', progressPercent: 50 });
    const lost = await taken();
    expect(lost).toBeGreaterThan(0);
    await move({ part: 1, status: 'DONE' });
    const all = await taken();
    expect(all).toBeGreaterThan(lost);
    // Both done: the piece is whole, in the lab.
    expect(await piece()).toMatchObject({ stage: 'IN_LAB' });
    await move({ part: 1, status: 'TODO' }, 409);
    expect(
      (
        (await me.get(`/pieces/making?productId=${studio.product.id}`))
          .body as MakingView[]
      ).filter((m) => m.pieceId === started.pieceId),
    ).toEqual([]);
    await prisma.product.update({
      where: { id: studio.product.id },
      data: { printParts: [] },
    });
  });
});
