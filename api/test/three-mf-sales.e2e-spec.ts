import type {
  Page,
  PieceView,
  PrintJobListItem,
  CustomRequestView,
  OrderFilaments,
  OrderProduction,
  PrintFile,
  RequestPrice,
  StaffCustomRequest,
  QuotationDetail,
  QuotationPrintFileView,
  RequestEstimate,
  StaffOrder,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { modelVariantKey } from '@forgea/validation';
import { Role } from '../src/generated/prisma/enums.js';
import {
  CSRF,
  cubeStl,
  signedInAs,
  signedInCustomer,
} from './commerce-helpers.js';
import { createApp } from './create-app.js';
import { createStudio, moveOrder, pickReels } from './studio-helpers.js';
import { bambuThreeMf } from './three-mf-file.js';

const checkoutForm = () => ({
  idempotencyKey: randomUUID(),
  name: 'Rana Khoury',
  phone: '70 123 456',
  paymentMethod: 'TRANSFER',
  delivery: false,
});

/** Reads a response's bytes as they are (supertest parses only text and JSON). */
const binary = (
  res: request.Response,
  done: (error: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

/**
 * Sales made from a 3MF: a quotation line the team prices from a file, and a customer's custom
 * request with a sliced file quoted at once. Their orders take each colour's grams from stock
 * and the studio downloads the file from the order.
 */
describe('3MF quotations and custom requests (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
    patch: (url: string, body: object) =>
      http().patch(url).set(CSRF).set('Cookie', cookie).send(body),
    upload: (url: string, bytes: Buffer, name: string) =>
      http()
        .post(url)
        .set(CSRF)
        .set('Cookie', cookie)
        .attach('file', bytes, name),
  });
  /** Stock taken by an order line, by colour. */
  const taken = async (orderItemId: string) =>
    Object.fromEntries(
      (
        await prisma.stockMovement.findMany({
          where: { orderItemId, kind: 'ORDER' },
          include: { stockItem: true },
        })
      ).map((m) => [m.stockItem.colour, m.grams]),
    );

  let studio: Awaited<ReturnType<typeof createStudio>>;

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    // Its colours (#aa2222 Red, #b87333 Copper silk) are the file's.
    studio = await createStudio(app);
  });
  afterAll(async () => {
    await prisma.storeSettings.update({
      where: { id: 1 },
      data: { autoQuoteSlicedFiles: true },
    });
    await app.close();
  });

  it('a quotation line priced from a 3MF: confirmed, its order takes each colour and downloads the file', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const designer = await signedInAs(app, Role.DESIGNER);
    const customer = await signedInCustomer(app);
    const s = as(staff.cookie);

    const bytes = bambuThreeMf({ sliced: true });
    // Whoever writes quotations uploads it; nobody else.
    await as(designer.cookie)
      .upload('/uploads/quotation-file', bytes, 'piece.gcode.3mf')
      .expect(403);
    const key = (
      await s
        .upload('/uploads/quotation-file', bytes, 'piece.gcode.3mf')
        .expect(201)
    ).body.key as string;
    // The file stays the team's.
    await as(customer.cookie).get(`/media/${key}`).expect(404);
    await s.get(`/media/${key}`).expect(200);

    const read = (await s.post('/quotations/print-file', { key }).expect(200))
      .body as QuotationPrintFileView;
    expect(read.printFile).toMatchObject({
      fileKey: key,
      sliced: true,
      grams: '12.50',
      printHours: '1.50',
    });
    expect(read.printFile.colours.map((c) => [c.hex, c.grams])).toEqual([
      ['#aa2222', '10.25'],
      ['#b87333', '2.25'],
    ]);
    expect(read.size).toEqual({ x: '3.0', y: '2.0', z: '2.0' });
    expect(Number(read.unitPrice)).toBeGreaterThan(0);
    expect(read.materials[0]!.id).toBe(read.printFile.materialId);
    // Only quotation files, only for whoever writes quotations.
    const product = (
      await as((await signedInAs(app, Role.ADMIN)).cookie)
        .upload('/uploads/product-model', bytes, 'p.3mf')
        .expect(201)
    ).body.key as string;
    await s.post('/quotations/print-file', { key: product }).expect(400);
    await as(designer.cookie)
      .post('/quotations/print-file', { key })
      .expect(403);

    const form = {
      customerEmail: customer.user.email,
      validUntil: '2099-12-31',
      customerName: 'Karim Haddad',
      phone: '70 111 222',
      paymentMethod: 'TRANSFER',
      delivery: false,
      lines: [
        {
          description: 'Two-colour piece',
          quantity: 3,
          unitPrice: read.unitPrice,
          isCustom: true,
          sizeXcm: read.size.x,
          sizeYcm: read.size.y,
          sizeZcm: read.size.z,
          printFileKey: key,
          printMaterialId: read.printFile.materialId,
        },
      ],
    };
    // A file the team never uploaded for a quotation is refused.
    await s
      .post('/quotations', {
        ...form,
        lines: [{ ...form.lines[0], printFileKey: product }],
      })
      .expect(400);
    // The line's numbers come from the file, whatever the browser says.
    const created = (await s.post('/quotations', form).expect(201))
      .body as QuotationDetail;
    const line = created.lines[0]!.printFile as PrintFile;
    expect(line).toEqual(read.printFile);

    // A draft's piece is the team's alone; once sent, anyone with its link sees it in 3D (its
    // compressed copy), never the file.
    const look = modelVariantKey(key, 'view');
    await http().get(`/media/${look}`).expect(404);
    // The customer's view never carries the file.
    await s.post(`/quotations/${created.id}/send`).expect(200);
    const mine = (
      await as(customer.cookie)
        .get(`/quotations/mine/${created.number}`)
        .expect(200)
    ).body as QuotationDetail;
    expect(mine.lines[0]!.printFile).toBeNull();
    expect(mine.lines[0]!.model).toBe(key);
    await http()
      .get(`/media/${look}`)
      .expect(200)
      .expect('Content-Type', 'model/gltf-binary');
    await http().get(`/media/${key}`).expect(404);

    // Confirmed: the order line keeps the file, production takes each colour × 3.
    await s.post(`/quotations/${created.id}/confirm`).expect(200);
    const order = await prisma.order.findFirstOrThrow({
      where: { quotation: { id: created.id } },
      include: { items: true },
    });
    const item = order.items[0]!;
    expect(item.printFile).toEqual(read.printFile);
    await moveOrder(app, staff.cookie, order.id, ['CONFIRMED']);
    // Not into production before each colour of the file has its reel.
    const refused = await http()
      .patch(`/orders/${order.id}/status`)
      .set(CSRF)
      .set('Cookie', staff.cookie)
      .send({ status: 'IN_PRODUCTION' })
      .expect(400);
    expect(refused.body.message).toMatch(/Pick the reel for .+ first/);
    await pickReels(app, staff.cookie, order.id);
    await moveOrder(app, staff.cookie, order.id, ['IN_PRODUCTION']);
    expect(await taken(item.id)).toEqual({
      [line.colours[0]!.colour]: -31,
      [line.colours[1]!.colour]: -7,
    });

    // Printed from other reels after all: each colour's take moves to its new reel (the same
    // two movements, re-pointed), and no filament is ever added by the site.
    const reels = await prisma.stockItem.count();
    const picks = (
      await as(staff.cookie).get(`/orders/${order.id}/filaments`).expect(200)
    ).body as OrderFilaments;
    const [first, second] = picks.lines[0]!.colours;
    await as(staff.cookie)
      .put(`/orders/${order.id}/filaments`, {
        lines: [
          {
            orderItemId: item.id,
            colours: [
              { colour: first!.colour, stockItemId: second!.stockItemId },
              { colour: second!.colour, stockItemId: first!.stockItemId },
            ],
          },
        ],
      })
      .expect(200);
    expect(await taken(item.id)).toEqual({
      [line.colours[0]!.colour]: -7,
      [line.colours[1]!.colour]: -31,
    });
    expect(
      await prisma.stockMovement.count({ where: { orderItemId: item.id } }),
    ).toBe(2);
    expect(await prisma.stockItem.count()).toBe(reels);

    // Its one run prints from both picked reels: it says so, and what it used beyond the
    // 38 g taken moves on each reel as the file shares the colours (11 g: 9 + 2).
    const run = await prisma.printJob.findFirstOrThrow({
      where: { orderItemId: item.id },
    });
    const listed = (await s.get(`/print-jobs?orderId=${order.id}`).expect(200))
      .body as Page<PrintJobListItem>;
    expect(listed.items[0]!.picked.map((r) => r.colour).sort()).toEqual(
      [line.colours[0]!.colour, line.colours[1]!.colour].sort(),
    );
    const printerId = (
      await s
        .post('/printers', {
          name: `3MF ${randomUUID().slice(0, 8)}`,
          watts: 200,
          active: true,
        })
        .expect(201)
    ).body.id as string;
    const patchRun = (body: object) =>
      http()
        .patch(`/print-jobs/${run.id}`)
        .set(CSRF)
        .set('Cookie', staff.cookie)
        .send(body)
        .expect(200);
    await patchRun({ printerId, status: 'PRINTING' });
    await patchRun({ status: 'DONE', actualGrams: '49', actualHours: '4.5' });
    const printed = await prisma.stockMovement.findMany({
      where: { printJobId: run.id, kind: 'PRINTED' },
      include: { stockItem: true },
    });
    expect(
      Object.fromEntries(printed.map((m) => [m.stockItem.id, m.grams])),
    ).toEqual({ [second!.stockItemId!]: -9, [first!.stockItemId!]: -2 });
    expect(await prisma.stockItem.count()).toBe(reels);
    // On the board, the piece shows the model that was sold (it has no product of its own).
    const board = (await s.get(`/pieces?orderId=${order.id}`).expect(200))
      .body as Page<PieceView>;
    expect(board.items.map((p) => p.modelKey)).toEqual([key]);

    const view = (await s.get(`/orders/${order.id}`).expect(200))
      .body as StaffOrder;
    expect(view.items[0]!.printProject).toBe(true);
    const file = await s
      .get(`/orders/${order.id}/items/${item.id}/project`)
      .buffer(true)
      .parse(binary)
      .expect(200)
      .expect('Content-Type', 'model/3mf');
    expect(Buffer.compare(file.body as Buffer, bytes)).toBe(0);
  });

  it('a colour the client sends is not charged, needs no reel, comes off no shelf, and the quotation asks them for it', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const customer = await signedInCustomer(app);
    const s = as(staff.cookie);
    const key = (
      await s
        .upload(
          '/uploads/quotation-file',
          bambuThreeMf({ sliced: true }),
          'theirs.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const ours = (await s.post('/quotations/print-file', { key }).expect(200))
      .body as QuotationPrintFileView;
    const [red, copper] = ours.printFile.colours;
    // They send the red (10.25 g a piece): marked on the file, and not paid for.
    const read = (
      await s
        .post('/quotations/print-file', { key, clientColours: [red!.colour] })
        .expect(200)
    ).body as QuotationPrintFileView;
    expect(read.printFile.colours.map((c) => c.client === true)).toEqual([
      true,
      false,
    ]);
    expect(Number(read.unitPrice)).toBeLessThan(Number(ours.unitPrice));
    await s
      .post('/quotations/print-file', { key, clientColours: ['Teal'] })
      .expect(400);

    const created = (
      await s
        .post('/quotations', {
          customerEmail: customer.user.email,
          validUntil: '2099-12-31',
          customerName: 'Jinan Rayan',
          phone: '70 111 333',
          paymentMethod: 'TRANSFER',
          delivery: false,
          lines: [
            {
              description: 'Puzzle heart',
              quantity: 2,
              unitPrice: read.unitPrice,
              isCustom: true,
              printFileKey: key,
              printMaterialId: read.printFile.materialId,
              clientColours: [red!.colour],
            },
          ],
        })
        .expect(201)
    ).body as QuotationDetail;
    expect(created.lines[0]!.printFile).toEqual(read.printFile);
    // They read how much to send: 2 × 10.25 g, and 25 % more (at least 10 g), in whole 5 g.
    await s.post(`/quotations/${created.id}/send`).expect(200);
    const mine = (
      await as(customer.cookie)
        .get(`/quotations/mine/${created.number}`)
        .expect(200)
    ).body as QuotationDetail;
    expect(mine.lines[0]!.printFile).toBeNull();
    expect(mine.lines[0]!.clientFilament).toEqual([
      {
        colour: red!.colour,
        hex: red!.hex,
        type: red!.type ?? null,
        grams: '20.5',
        sendAtLeast: '35',
      },
    ]);

    await s.post(`/quotations/${created.id}/confirm`).expect(200);
    const order = await prisma.order.findFirstOrThrow({
      where: { quotation: { id: created.id } },
      include: { items: true },
    });
    const item = order.items[0]!;
    // Their colour has no reel to pick, and none may be picked for it.
    const picks = (await s.get(`/orders/${order.id}/filaments`).expect(200))
      .body as OrderFilaments;
    expect(
      picks.lines[0]!.colours.map((c) => [c.colour, c.client === true]),
    ).toEqual([
      [red!.colour, true],
      [copper!.colour, false],
    ]);
    const copperReel = picks.lines[0]!.colours[1]!.suggestedId!;
    await s
      .put(`/orders/${order.id}/filaments`, {
        lines: [
          {
            orderItemId: item.id,
            colours: [{ colour: red!.colour, stockItemId: copperReel }],
          },
        ],
      })
      .expect(400);
    await moveOrder(app, staff.cookie, order.id, ['CONFIRMED']);
    await pickReels(app, staff.cookie, order.id);
    expect(
      (
        (await s.get(`/orders/${order.id}/filaments`).expect(200))
          .body as OrderFilaments
      ).complete,
    ).toBe(true);
    await moveOrder(app, staff.cookie, order.id, ['IN_PRODUCTION']);
    // Production takes only ours: 2 × 2.25 g of copper, none of their red.
    expect(await taken(item.id)).toEqual({ [copper!.colour]: -5 });

    // The run prints from our reel. It weighs 36 g with their filament: our share is
    // 36 × 4.5 / 25 = 6.48 → 7 g, 2 g more than taken (not 31).
    const run = await prisma.printJob.findFirstOrThrow({
      where: { orderItemId: item.id },
    });
    expect(run.stockItemId).toBe(copperReel);
    const printerId = (
      await s
        .post('/printers', {
          name: `Client ${randomUUID().slice(0, 8)}`,
          watts: 200,
          active: true,
        })
        .expect(201)
    ).body.id as string;
    const patchRun = (body: object) =>
      http()
        .patch(`/print-jobs/${run.id}`)
        .set(CSRF)
        .set('Cookie', staff.cookie)
        .send(body)
        .expect(200);
    await patchRun({ printerId, status: 'PRINTING' });
    await patchRun({ status: 'DONE', actualGrams: '36', actualHours: '3' });
    const printed = await prisma.stockMovement.findMany({
      where: { printJobId: run.id, kind: 'PRINTED' },
      include: { stockItem: true },
    });
    expect(printed.map((m) => [m.stockItem.colour, m.grams])).toEqual([
      [copper!.colour, -2],
    ]);
  });

  it('an order placed before is told which colours the client sends: stock gives theirs back, and its cost and profit follow', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const owner = await signedInAs(app, Role.ADMIN);
    const customer = await signedInCustomer(app);
    const s = as(staff.cookie);
    const key = (
      await s
        .upload(
          '/uploads/quotation-file',
          bambuThreeMf({ sliced: true }),
          'placed.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const read = (await s.post('/quotations/print-file', { key }).expect(200))
      .body as QuotationPrintFileView;
    const [red, copper] = read.printFile.colours;
    const created = (
      await s
        .post('/quotations', {
          customerEmail: customer.user.email,
          validUntil: '2099-12-31',
          customerName: 'Youssof Placed',
          phone: '70 111 444',
          paymentMethod: 'TRANSFER',
          delivery: false,
          lines: [
            {
              description: 'Name plate',
              quantity: 1,
              unitPrice: '8.00',
              isCustom: true,
              printFileKey: key,
              printMaterialId: read.printFile.materialId,
            },
          ],
        })
        .expect(201)
    ).body as QuotationDetail;
    await s.post(`/quotations/${created.id}/send`).expect(200);
    await s.post(`/quotations/${created.id}/confirm`).expect(200);
    const order = await prisma.order.findFirstOrThrow({
      where: { quotation: { id: created.id } },
      include: { items: true },
    });
    const item = order.items[0]!;
    await moveOrder(app, staff.cookie, order.id, ['CONFIRMED']);
    await pickReels(app, staff.cookie, order.id);
    await moveOrder(app, staff.cookie, order.id, ['IN_PRODUCTION']);
    // Placed before anyone knew: both colours came off our shelf.
    expect(await taken(item.id)).toEqual({
      [red!.colour]: -11,
      [copper!.colour]: -3,
    });
    const figures = async () =>
      (await as(owner.cookie).get(`/orders/${order.id}/production`).expect(200))
        .body as OrderProduction;
    const before = await figures();

    // The client sends the red: marked on the order, its grams go back on our reel.
    const picks = (await s.get(`/orders/${order.id}/filaments`).expect(200))
      .body as OrderFilaments;
    const reelOf = (colour: string) =>
      picks.lines[0]!.colours.find((c) => c.colour === colour)!.stockItemId!;
    const copperReel = reelOf(copper!.colour);
    const redReel = reelOf(red!.colour);
    await s
      .put(`/orders/${order.id}/filaments`, {
        lines: [{ orderItemId: item.id, colours: [], clientColours: ['Teal'] }],
      })
      .expect(400);
    const marked = (
      await s
        .put(`/orders/${order.id}/filaments`, {
          lines: [
            {
              orderItemId: item.id,
              colours: [{ colour: copper!.colour, stockItemId: copperReel }],
              clientColours: [red!.colour],
            },
          ],
        })
        .expect(200)
    ).body as OrderFilaments;
    expect(marked.complete).toBe(true);
    expect(
      marked.lines[0]!.colours.map((c) => [c.colour, c.client === true]),
    ).toEqual([
      [red!.colour, true],
      [copper!.colour, false],
    ]);
    expect(await taken(item.id)).toEqual({ [copper!.colour]: -3 });
    const after = await figures();
    expect(Number(after.lines[0]!.cost)).toBeLessThan(
      Number(before.lines[0]!.cost),
    );
    expect(Number(after.money!.profit)).toBeGreaterThan(
      Number(before.money!.profit),
    );
    expect(after.lines[0]!.colours).toContainEqual(
      expect.objectContaining({
        colour: `${red!.colour} (sent by the client)`,
        client: true,
      }),
    );
    // Its print run prints from our reel.
    const run = await prisma.printJob.findFirstOrThrow({
      where: { orderItemId: item.id },
    });
    expect(run.stockItemId).toBe(copperReel);
    // The database backs it up: a run with some of our filament never prints without a reel.
    const printer = await prisma.printer.create({
      data: { name: `Reel check ${randomUUID().slice(0, 8)}`, watts: 100 },
    });
    await expect(
      prisma.printJob.update({
        where: { id: run.id },
        data: { printerId: printer.id, stockItemId: null, status: 'SCHEDULED' },
      }),
    ).rejects.toThrow(/needs a reel/);

    // Not theirs after all: the red comes off our shelf again.
    await s
      .put(`/orders/${order.id}/filaments`, {
        lines: [
          {
            orderItemId: item.id,
            colours: [
              { colour: red!.colour, stockItemId: redReel },
              { colour: copper!.colour, stockItemId: copperReel },
            ],
            clientColours: [],
          },
        ],
      })
      .expect(200);
    expect(await taken(item.id)).toEqual({
      [red!.colour]: -11,
      [copper!.colour]: -3,
    });
    expect((await figures()).lines[0]!.cost).toBe(before.lines[0]!.cost);
  });

  it('an order printed all from the client’s own filament: its run needs no reel, prints, finishes and takes nothing', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const customer = await signedInCustomer(app);
    const s = as(staff.cookie);
    const key = (
      await s
        .upload(
          '/uploads/quotation-file',
          bambuThreeMf({ sliced: true }),
          'theirs.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const read = (await s.post('/quotations/print-file', { key }).expect(200))
      .body as QuotationPrintFileView;
    const created = (
      await s
        .post('/quotations', {
          customerEmail: customer.user.email,
          validUntil: '2099-12-31',
          customerName: 'Youssof All Theirs',
          phone: '70 111 445',
          paymentMethod: 'TRANSFER',
          delivery: false,
          lines: [
            {
              description: 'Pen holder',
              quantity: 1,
              unitPrice: '8.00',
              isCustom: true,
              printFileKey: key,
              printMaterialId: read.printFile.materialId,
            },
          ],
        })
        .expect(201)
    ).body as QuotationDetail;
    await s.post(`/quotations/${created.id}/send`).expect(200);
    await s.post(`/quotations/${created.id}/confirm`).expect(200);
    const order = await prisma.order.findFirstOrThrow({
      where: { quotation: { id: created.id } },
      include: { items: true },
    });
    const item = order.items[0]!;
    await moveOrder(app, staff.cookie, order.id, ['CONFIRMED']);
    // Every colour is theirs: no reel to pick, and the order may go into production.
    const marked = (
      await s
        .put(`/orders/${order.id}/filaments`, {
          lines: [
            {
              orderItemId: item.id,
              colours: [],
              clientColours: read.printFile.colours.map((c) => c.colour),
            },
          ],
        })
        .expect(200)
    ).body as OrderFilaments;
    expect(marked.complete).toBe(true);
    await moveOrder(app, staff.cookie, order.id, ['IN_PRODUCTION']);

    // Its run prints from none of our reels, and still prints and finishes.
    const [run] = (
      (await s.get(`/print-jobs?orderId=${order.id}`).expect(200))
        .body as Page<PrintJobListItem>
    ).items;
    expect(run).toMatchObject({ reel: null, picked: [], clientsOwn: true });
    const moved = () =>
      prisma.stockMovement.count({
        where: { OR: [{ orderItemId: item.id }, { printJobId: run!.id }] },
      });
    expect(await moved()).toBe(0);
    const printerId = (
      await s
        .post('/printers', {
          name: `Theirs ${randomUUID().slice(0, 8)}`,
          watts: 200,
          active: true,
        })
        .expect(201)
    ).body.id as string;
    await s.patch(`/print-jobs/${run!.id}`, { status: 'PRINTING' }).expect(400);
    await s
      .patch(`/print-jobs/${run!.id}`, { printerId, status: 'PRINTING' })
      .expect(200);
    const done = (
      await s
        .patch(`/print-jobs/${run!.id}`, {
          status: 'DONE',
          actualGrams: '14',
          actualHours: '1.5',
        })
        .expect(200)
    ).body as PrintJobListItem;
    // Their filament costs us nothing; the printer's time still does.
    expect(done.cost).toMatchObject({ material: '0.00' });
    expect(Number(done.cost!.electricity)).toBeGreaterThanOrEqual(0);
    expect(await moved()).toBe(0);
    // And the order follows its print.
    expect(
      ((await s.get(`/orders/${order.id}`).expect(200)).body as StaffOrder)
        .status,
    ).toBe('READY');
    // Its figures mark every colour the client's: stock gave it nothing, and never will.
    const figures = (await s.get(`/orders/${order.id}/production`).expect(200))
      .body as OrderProduction;
    expect(figures.taken).toEqual([]);
    expect(figures.lines[0]!.colours).not.toHaveLength(0);
    expect(figures.lines[0]!.colours.every((c) => c.client === true)).toBe(
      true,
    );
  });

  it('a request priced with the client’s own colours keeps them for its quotation line', async () => {
    const customer = await signedInCustomer(app);
    const me = as(customer.cookie);
    const theirs = (
      await me
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: false }),
          'mine.3mf',
        )
        .expect(201)
    ).body.key as string;
    const created = (
      await me
        .post('/custom-requests', {
          title: 'Puzzle heart',
          description: 'Two halves that lock, in my own colours.',
          quantity: 1,
          fileKey: theirs,
        })
        .expect(201)
    ).body as CustomRequestView;
    const row = await prisma.customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
    });
    const owner = as((await signedInAs(app, Role.ADMIN)).cookie);
    const design = (
      await owner
        .upload(
          `/custom-requests/${row.id}/design`,
          bambuThreeMf({ sliced: true }),
          'ours.gcode.3mf',
        )
        .expect(201)
    ).body as StaffCustomRequest;
    const red = design.printFigures!.colours[0]!;
    const line = (p: RequestPrice, key: string) =>
      Number(p.lines.find((l) => l.key === key)!.amount);
    const shop = (
      await owner.post(`/custom-requests/${row.id}/price`, {}).expect(200)
    ).body as RequestPrice;
    const sent = (
      await owner
        .post(`/custom-requests/${row.id}/price`, {
          clientColours: [red.colour],
        })
        .expect(200)
    ).body as RequestPrice;
    // Their filament is not charged; the printer's time still is.
    expect(line(sent, 'material')).toBeLessThan(line(shop, 'material'));
    expect(line(sent, 'machine')).toBe(line(shop, 'machine'));
    await owner
      .post(`/custom-requests/${row.id}/price`, { clientColours: ['Teal'] })
      .expect(400);
    await owner
      .put(`/custom-requests/${row.id}/pricing`, {
        clientColours: [red.colour],
      })
      .expect(200);
    // Write a quotation: its line starts from the design with their colour ticked, at that price.
    const read = (
      await owner
        .post('/quotations/print-file', {
          key: design.design!.key,
          customRequestId: row.id,
        })
        .expect(200)
    ).body as QuotationPrintFileView;
    expect(read.printFile.colours.map((c) => c.client === true)).toEqual([
      true,
      false,
    ]);
    expect(read.unitPrice).toBe(sent.unitPrice);
  });

  it('a custom request costs what the shop charges for the same file printed from the same reels', async () => {
    const admin = await signedInAs(app, Role.ADMIN);
    const staff = as(admin.cookie);
    // Two reels of the studio's material at their own prices, coloured as the file is.
    for (const [colour, hex, price] of [
      ['Red', '#aa2222', '30.00'],
      ['Copper silk', '#b87333', '45.00'],
    ] as const)
      await staff
        .post('/stock/receipts', {
          materialId: studio.material.id,
          colour,
          hex,
          spools: 1,
          spoolGrams: 1000,
          pricePerSpool: price,
          updateCost: false,
        })
        .expect(204);
    const reels = await prisma.stockItem.findMany({
      where: {
        materialId: studio.material.id,
        colour: { in: ['Red', 'Copper silk'] },
      },
    });
    const reel = (c: string) => reels.find((r) => r.colour === c)!.id;

    const customer = await signedInCustomer(app);
    const key = (
      await as(customer.cookie)
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: true }),
          'same.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const estimate = (
      await as(customer.cookie)
        .post('/custom-requests/estimate', {
          fileKey: key,
          quantity: 1,
          materialId: studio.material.id,
        })
        .expect(200)
    ).body.estimate as { price: string; low: string; high: string };

    // The same piece as a product: the file's grams and time, each colour from its reel.
    const shop = (
      await staff
        .post('/products/price-preview', {
          materialId: studio.material.id,
          grams: '12.5',
          printHours: '1.5',
          modelFileKey: key,
          colours: [
            { grams: '10.25', stockItemId: reel('Red') },
            { grams: '2.25', stockItemId: reel('Copper silk') },
          ],
        })
        .expect(200)
    ).body as { calculatedPrice: string };
    expect(estimate.price).toBe(shop.calculatedPrice);
    expect(Number(estimate.low)).toBeLessThan(Number(shop.calculatedPrice));
    expect(Number(estimate.high)).toBeGreaterThan(Number(shop.calculatedPrice));
  });

  it('a customer’s sliced 3MF is quoted at once at its exact price, and their order takes it from stock', async () => {
    const customer = await signedInCustomer(app);
    const me = as(customer.cookie);
    const key = (
      await me
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: true }),
          'mine.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const estimate = (
      await me
        .post('/custom-requests/estimate', { fileKey: key, quantity: 2 })
        .expect(200)
    ).body.estimate as {
      low: string;
      high: string;
      price: string;
      exact: boolean;
    };
    // The slicer's own numbers, shown as a range around the price itself.
    expect(estimate.exact).toBe(true);
    expect(Number(estimate.low)).toBeLessThan(Number(estimate.price));
    expect(Number(estimate.high)).toBeGreaterThan(Number(estimate.price));

    const created = (
      await me
        .post('/custom-requests', {
          title: 'Two-colour piece',
          description: 'Printed as my sliced file says, two of them.',
          quantity: 2,
          fileKey: key,
        })
        .expect(201)
    ).body as CustomRequestView;
    expect(created.status).toBe('QUOTED');
    expect(created.quote).toMatchObject({ price: estimate.price });
    expect(created.file).toEqual({ key, kind: 'model' });
    const row = await prisma.customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
      include: { statusHistory: { orderBy: { changedAt: 'asc' } } },
    });
    expect(row.quotedByUserId).toBeNull();
    expect(row.statusHistory.map((h) => h.status)).toEqual([
      'SUBMITTED',
      'QUOTED',
    ]);

    await me
      .post(`/custom-requests/mine/${created.requestNumber}/accept`, {
        ...checkoutForm(),
        quotedPrice: estimate.price,
      })
      .expect(201);
    const order = await prisma.order.findFirstOrThrow({
      where: { customRequest: { id: row.id } },
      include: { items: true },
    });
    const item = order.items[0]!;
    // One line for the whole request: the file's grams for both pieces.
    expect(item.printFile).toMatchObject({ fileKey: key, grams: '25.00' });
    const staff = await signedInAs(app, Role.STAFF);
    await moveOrder(app, staff.cookie, order.id, ['CONFIRMED']);
    await pickReels(app, staff.cookie, order.id);
    await moveOrder(app, staff.cookie, order.id, ['IN_PRODUCTION']);
    expect(Object.values(await taken(item.id)).sort()).toEqual([-21, -5]);
  });

  it('a customer who sends their own filament: the range leaves it out, the studio checks before quoting, and the quotation starts ticked', async () => {
    const customer = await signedInCustomer(app);
    const me = as(customer.cookie);
    const key = (
      await me
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: true }),
          'mine.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const estimate = async (clientColours?: string[]) =>
      (
        await me
          .post('/custom-requests/estimate', {
            fileKey: key,
            quantity: 2,
            ...(clientColours ? { clientColours } : {}),
          })
          .expect(200)
      ).body.estimate as RequestEstimate;
    const full = await estimate();
    expect(full.size).toMatchObject({
      x: expect.stringMatching(/^\d+\.\d$/),
    });
    const red = full.colours[0]!.colour;
    const theirs = await estimate([red]);
    // Their filament costs them nothing: only the printing is charged.
    expect(Number(theirs.price)).toBeLessThan(Number(full.price));
    expect(theirs.colours.map((c) => c.client === true)).toEqual([true, false]);
    await me
      .post('/custom-requests/estimate', {
        fileKey: key,
        quantity: 2,
        clientColours: ['Teal'],
      })
      .expect(400);

    const created = (
      await me
        .post('/custom-requests', {
          title: 'Two-colour piece, my red',
          description: 'I bring the red reel myself.',
          quantity: 2,
          fileKey: key,
          clientColours: [red],
        })
        .expect(201)
    ).body as CustomRequestView;
    // Not quoted at once: the studio checks what they send first.
    expect(created.status).toBe('SUBMITTED');
    expect(created.quote).toBeNull();
    expect(created.clientFilament).toHaveLength(1);
    const ask = created.clientFilament[0]!;
    expect(ask.colour).toBe(red);
    expect(Number(ask.grams)).toBe(Number(full.colours[0]!.grams) * 2);
    expect(Number(ask.sendAtLeast)).toBeGreaterThan(Number(ask.grams));
    expect(
      (
        (
          await me
            .get(`/custom-requests/mine/${created.requestNumber}`)
            .expect(200)
        ).body as CustomRequestView
      ).clientFilament,
    ).toEqual(created.clientFilament);

    const row = await prisma.customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
    });
    const owner = as((await signedInAs(app, Role.ADMIN)).cookie);
    const staff = (await owner.get(`/custom-requests/${row.id}`).expect(200))
      .body as StaffCustomRequest;
    expect(staff.printFigures!.colours.map((c) => c.client === true)).toEqual([
      true,
      false,
    ]);
    // Write a quotation: its line starts with their colour ticked; the owner may untick it.
    const line = async (clientColours?: string[]) =>
      (
        await owner
          .post('/quotations/print-file', {
            key,
            customRequestId: row.id,
            ...(clientColours ? { clientColours } : {}),
          })
          .expect(200)
      ).body as QuotationPrintFileView;
    const ticked = await line();
    expect(ticked.printFile.colours.map((c) => c.client === true)).toEqual([
      true,
      false,
    ]);
    const charged = await line([]);
    expect(charged.printFile.colours.some((c) => c.client)).toBe(false);
    expect(Number(ticked.unitPrice)).toBeLessThan(Number(charged.unitPrice));
  });

  it('the studio’s own 3MF prices the quote by the shop’s rules (lines off, costs added) and the order prints it', async () => {
    const customer = await signedInCustomer(app);
    const me = as(customer.cookie);
    // The customer's project, never sliced (another printer's): it waits for the studio.
    const theirs = (
      await me
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: false }),
          'mine.3mf',
        )
        .expect(201)
    ).body.key as string;
    const created = (
      await me
        .post('/custom-requests', {
          title: 'Name tag',
          description: 'White base, pink letters, two of them.',
          quantity: 2,
          fileKey: theirs,
        })
        .expect(201)
    ).body as CustomRequestView;
    expect(created.status).toBe('SUBMITTED');
    const row = await prisma.customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
    });

    // The owner attaches the file they will print, sliced for their printer.
    const admin = await signedInAs(app, Role.ADMIN);
    const owner = as(admin.cookie);
    const design = (
      await owner
        .upload(
          `/custom-requests/${row.id}/design`,
          bambuThreeMf({ sliced: true }),
          'ours.gcode.3mf',
        )
        .expect(201)
    ).body as StaffCustomRequest;
    expect(design.printFigures).toMatchObject({
      source: 'design',
      sliced: true,
      grams: '12.50',
    });
    const designKey = design.design!.key;

    // By the shop's rules: the same price as the customer's own sliced file would get.
    const shop = (
      await owner.post(`/custom-requests/${row.id}/price`, {}).expect(200)
    ).body as RequestPrice;
    expect(shop.pieces).toBe(2);
    expect(shop.lines.every((l) => l.on)).toBe(true);
    expect(shop.price).toBe((Number(shop.unitPrice) * 2).toFixed(2));

    // Packaging off and a key ring added: the cost is the lines left on plus the key ring.
    const adjusted = (
      await owner
        .post(`/custom-requests/${row.id}/price`, {
          off: ['packaging'],
          added: [{ label: 'Key rings', amount: '1.00' }],
        })
        .expect(200)
    ).body as RequestPrice;
    const on = adjusted.lines
      .filter((l) => l.on && l.key !== 'profit')
      .reduce((n, l) => n + Number(l.amount), 0);
    expect(Number(adjusted.subtotal)).toBeCloseTo(on + 1, 2);
    expect(adjusted.lines.find((l) => l.key === 'packaging')!.on).toBe(false);
    expect(adjusted.added).toEqual([{ label: 'Key rings', amount: '1.00' }]);
    await owner
      .post(`/custom-requests/${row.id}/price`, { off: ['tax'] })
      .expect(400);
    // The cost structure is for whoever manages pricing.
    const staff = await signedInAs(app, Role.STAFF);
    await as(staff.cookie)
      .post(`/custom-requests/${row.id}/price`, {})
      .expect(403);

    await owner
      .post(`/custom-requests/${row.id}/quote`, { price: adjusted.price })
      .expect(200);
    await me
      .post(`/custom-requests/mine/${created.requestNumber}/accept`, {
        ...checkoutForm(),
        quotedPrice: adjusted.price,
      })
      .expect(201);
    const order = await prisma.order.findFirstOrThrow({
      where: { customRequest: { id: row.id } },
      include: { items: true },
    });
    // The order prints the studio's file, both pieces.
    expect(order.items[0]!.printFile).toMatchObject({
      fileKey: designKey,
      grams: '25.00',
    });
  });

  it('a file never sliced gets a range and waits for the studio; so does a sliced one when the owner says so', async () => {
    const customer = await signedInCustomer(app);
    const me = as(customer.cookie);
    const send = async (sliced: boolean) => {
      const key = (
        await me
          .upload(
            '/custom-requests/files',
            bambuThreeMf({ sliced }),
            'mine.3mf',
          )
          .expect(201)
      ).body.key as string;
      return (
        await me
          .post('/custom-requests', {
            title: 'Two-colour piece',
            description: 'Printed from my project file, please.',
            quantity: 1,
            fileKey: key,
          })
          .expect(201)
      ).body as CustomRequestView;
    };
    const project = await send(false);
    expect(project.status).toBe('SUBMITTED');
    expect(Number(project.estimate!.high)).toBeGreaterThan(
      Number(project.estimate!.low),
    );

    await prisma.storeSettings.update({
      where: { id: 1 },
      data: { autoQuoteSlicedFiles: false },
    });
    const waiting = await send(true);
    expect(waiting.status).toBe('SUBMITTED');
    expect(Number(waiting.estimate!.high)).toBeGreaterThan(
      Number(waiting.estimate!.low),
    );

    // An STL still gets its range, as before.
    const stl = (
      await me
        .upload('/custom-requests/files', cubeStl(30), 'c.stl')
        .expect(201)
    ).body.key as string;
    const range = (
      await me
        .post('/custom-requests/estimate', { fileKey: stl, quantity: 1 })
        .expect(200)
    ).body.estimate as { exact: boolean };
    expect(range.exact).toBe(false);
  });

  it('a sliced file whose numbers were edited down is not quoted at once: the studio prices it', async () => {
    await prisma.storeSettings.update({
      where: { id: 1 },
      data: { autoQuoteSlicedFiles: true },
    });
    const me = as((await signedInCustomer(app)).cookie);
    const key = (
      await me
        .upload(
          '/custom-requests/files',
          bambuThreeMf({ sliced: true, doctored: true }),
          'cheap.gcode.3mf',
        )
        .expect(201)
    ).body.key as string;
    const request = (
      await me
        .post('/custom-requests', {
          title: 'Two-colour piece',
          description: 'Printed as my sliced file says.',
          quantity: 1,
          fileKey: key,
        })
        .expect(201)
    ).body as CustomRequestView;
    expect(request.status).toBe('SUBMITTED');
  });
});
