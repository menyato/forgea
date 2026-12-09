import type {
  InvoiceListItem,
  MoneyReceived,
  OrderMoney,
  PartDetail,
  PersonDetail,
  PersonView,
  Printable,
  PrintInvoice,
  PrintReceipt,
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
import { inbox } from './mail-helpers.js';
import {
  createStudio,
  moveOrder,
  placeOrder,
  type Studio,
  useRoundPricing,
} from './studio-helpers.js';

/** Money received on an order, what it cost, who got what; parts and what products are made of. */
describe('Order money, people and parts (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let staff: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  const tag = randomUUID().slice(0, 8);
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set(CSRF).set('Cookie', cookie),
  });
  const me = () => as(admin.cookie);
  const money = async (id: string) =>
    (await me().get(`/orders/${id}/money`).expect(200)).body as OrderMoney;
  const day = studioDay();
  const DELIVER = [
    'CONFIRMED',
    'IN_PRODUCTION',
    'READY',
    'OUT_FOR_DELIVERY',
    'DELIVERED',
  ];
  const place = async (delivered = true) => {
    const customer = await signedInCustomer(app);
    const o = await placeOrder(
      app,
      customer.cookie,
      studio,
      { size: 'standard', colour: 'red', quantity: 1 },
      { paymentMethod: 'TRANSFER', delivery: true },
    );
    if (delivered) await moveOrder(app, staff.cookie, o.id, DELIVER);
    return o;
  };
  const balance = async (code: string) => {
    const [row] = await prisma.$queryRaw<{ n: string }[]>`
      SELECT coalesce(sum(l.debit - l.credit), 0)::text AS n FROM journal_lines l
      JOIN journal_entries e ON e.id = l."entryId" AND e.state = 'POSTED'
      JOIN accounts a ON a.id = l."accountId" WHERE a.code = ${code}`;
    return Number(row!.n);
  };

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    staff = await signedInAs(app, Role.STAFF);
    restorePricing = await useRoundPricing(app, admin.cookie);
    studio = await createStudio(app);
  });
  afterAll(async () => {
    await restorePricing();
    await app.close();
  });

  it('more than they owe is charged on top, a share paid, a cost booked, the rest is left', async () => {
    const o = await place();
    const total = Number(o.total);
    const shares0 = await balance('5400');
    // $10 more than they owe needs a reason; a refused form changes nothing.
    const give = {
      requestKey: randomUUID(),
      amount: (total + 10).toFixed(2),
      method: 'CASH',
      date: day,
    };
    await me().post(`/orders/${o.id}/receive`, give).expect(400);
    expect((await money(o.id)).received).toBe('0.00');
    // The same form sent twice counts once: the first says what to print, the second nothing.
    const answers: MoneyReceived[] = [];
    for (let i = 0; i < 2; i++)
      answers.push(
        (
          await me()
            .post(`/orders/${o.id}/receive`, {
              ...give,
              extraFor: 'DELIVERY',
              extraLabel: 'Delivered by us',
              emailInvoice: true,
            })
            .expect(200)
        ).body as MoneyReceived,
      );
    // A receipt for the invoice's payment and one for the extra's.
    expect(answers[0]!.receipts).toHaveLength(2);
    expect(answers[0]!.invoiceId).toBeTruthy();
    expect(answers[1]!.receipts).toEqual([]);
    expect(answers[1]!.emailedTo).toBeNull();
    const receipt = (
      await me()
        .get(`/documents/receipts/${answers[0]!.receipts[0]}`)
        .expect(200)
    ).body as Printable<PrintReceipt>;
    expect(receipt.document.method).toBe('CASH');
    let m = await money(o.id);
    expect(answers[0]!.emailedTo).toBe(m.customerEmail);
    expect(m).toMatchObject({
      received: (total + 10).toFixed(2),
      owed: '0.00',
      openInvoices: '0.00',
    });
    expect(m.extras).toMatchObject([
      { label: 'Delivered by us', amount: '10.00' },
    ]);
    expect(Number(m.bases.DELIVERY)).toBe(Number(o.deliveryFee) + 10);
    // The customer got their invoice once (the second send recorded nothing), paid in full.
    expect(m.customerEmail).toBeTruthy();
    expect(m.paymentMethod).toBe('TRANSFER');
    const sent = (await inbox(app, m.customerEmail!)).filter((e) =>
      e.subject.startsWith('Paid in full: Invoice'),
    );
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain(`we received $${give.amount} in cash`);
    expect(sent[0]!.text).toContain(`for order ${o.orderNumber}`);

    // Mira brought the customer: 6, paid in cash; someone else a percentage, owed.
    await me()
      .post(`/orders/${o.id}/shares`, {
        newPerson: `Mira ${tag}`,
        reason: 'SALE',
        amount: '6.00',
        paidFrom: 'CASH',
        date: day,
        requestKey: randomUUID(),
      })
      .expect(204);
    expect((await balance('5400')) - shares0).toBeCloseTo(6);
    await me()
      .post(`/orders/${o.id}/shares`, {
        newPerson: `Karim ${tag}`,
        reason: 'DELIVERY',
        percent: '50',
        base: 'DELIVERY',
        requestKey: randomUUID(),
      })
      .expect(204);
    m = await money(o.id);
    const half = (Number(o.deliveryFee) + 10) / 2;
    expect(m.shares.map((s) => s.amount)).toEqual(['6.00', half.toFixed(2)]);

    // A cost paid in cash is booked as an expense on the order.
    await me()
      .post(`/orders/${o.id}/costs`, {
        label: 'Fuel',
        amount: '2.00',
        paidFrom: 'CASH',
        date: day,
        onInvoice: false,
        requestKey: randomUUID(),
      })
      .expect(204);
    m = await money(o.id);
    expect(Number(m.left)).toBeCloseTo(total + 10 - 6 - half - 2);
    expect(Number(m.profit)).toBeCloseTo(Number(m.left) - Number(m.making));

    // Their page: what Karim is owed, paid in one go; undone, owed again.
    const people = (await me().get('/people').expect(200)).body as PersonView[];
    const karim = people.find((p) => p.name === `Karim ${tag}`)!;
    expect(karim).toMatchObject({ earned: half.toFixed(2), paid: '0.00' });
    const detail = (await me().get(`/people/${karim.id}`).expect(200))
      .body as PersonDetail;
    const ids = detail.shares.map((s) => s.id);
    const pay = { shareIds: ids, paidFrom: 'BANK', date: day };
    await me().post(`/people/${karim.id}/payments`, pay).expect(204);
    await me().post(`/people/${karim.id}/payments`, pay).expect(409);
    // Paid: it can't just be taken back.
    await me().delete(`/orders/${o.id}/shares/${ids[0]}`).expect(409);
    await me().delete(`/people/shares/${ids[0]}/payment`).expect(204);
    expect((await balance('5400')) - shares0).toBeCloseTo(6);
    await me().delete(`/orders/${o.id}/shares/${ids[0]}`).expect(204);
    // The cost taken off is undone in the books too.
    await me().delete(`/orders/${o.id}/costs/${m.costs[0]!.id}`).expect(204);
    m = await money(o.id);
    expect(Number(m.left)).toBeCloseTo(total + 4);

    // The extra never counts as paying the order itself, and has a paper of its own.
    const order = (await me().get(`/orders/${o.id}`).expect(200))
      .body as StaffOrder;
    expect(order.courier.unpaid).toBe('0.00');
    const extra = (order.invoices as InvoiceListItem[]).find(
      (i) => i.invoiceKind === 'EXTRA',
    )!;
    const printed = (
      await me().get(`/documents/invoices/${extra.id}`).expect(200)
    ).body as Printable<PrintInvoice>;
    expect(printed.document).toMatchObject({ type: 'FINAL', total: '10.00' });
    expect(printed.document.lines[0]!.name).toBe('Delivered by us');
  });

  it('takes a discount off a posted invoice, or forgives the rest; a credit note puts it back', async () => {
    const o = await place();
    const total = Number(o.total);
    const give = (amount: string, requestKey = randomUUID()) =>
      me().post(`/orders/${o.id}/discount`, {
        amount,
        reason: 'Friends',
        date: day,
        requestKey,
      });
    await give((total + 1).toFixed(2)).expect(400);
    const key = randomUUID();
    for (let i = 0; i < 2; i++) await give('5.00', key).expect(204);
    let m = await money(o.id);
    expect(m.discounts).toMatchObject([{ label: 'Friends', amount: '5.00' }]);
    expect(m).toMatchObject({
      received: '0.00',
      owed: (total - 5).toFixed(2),
      openInvoices: (total - 5).toFixed(2),
      left: (total - 5).toFixed(2),
    });
    await me()
      .post(`/orders/${o.id}/receive`, {
        requestKey: randomUUID(),
        amount: '10.00',
        method: 'CASH',
        date: day,
      })
      .expect(200);
    // The rest forgiven: nothing owed, 10 really paid.
    await give((total - 15).toFixed(2)).expect(204);
    m = await money(o.id);
    expect(m).toMatchObject({ received: '10.00', owed: '0.00', left: '10.00' });
    const order = (await me().get(`/orders/${o.id}`).expect(200))
      .body as StaffOrder;
    const invoices = order.invoices as InvoiceListItem[];
    const invoice = invoices.find((i) => i.type === 'INVOICE')!;
    expect(invoice).toMatchObject({ residual: '0.00', paymentState: 'paid' });
    expect(invoices.filter((i) => i.isDiscount)).toHaveLength(2);
    const printed = (
      await me().get(`/documents/invoices/${invoice.id}`).expect(200)
    ).body as Printable<PrintInvoice>;
    expect(printed.document).toMatchObject({
      discount: (total - 10).toFixed(2),
      paid: '10.00',
      balance: '0.00',
    });
    // Credited whole: only the 10 they paid is owed back.
    const note = (
      await me()
        .post(`/accounting/invoices/${invoice.id}/credit-note`)
        .expect(201)
    ).body as InvoiceListItem;
    expect(note).toMatchObject({ isDiscount: false, residual: '10.00' });
    await as(staff.cookie)
      .post(`/orders/${o.id}/discount`, {
        amount: '1.00',
        reason: 'No',
        date: day,
      })
      .expect(403);
  });

  it('is for whoever may: the team by permission, never a customer; nothing on a cancelled order', async () => {
    const o = await place(false);
    const customer = await signedInCustomer(app);
    for (const cookie of [customer.cookie, staff.cookie]) {
      await as(cookie).get(`/orders/${o.id}/money`).expect(403);
      await as(cookie).get('/people').expect(403);
      await as(cookie)
        .post(`/orders/${o.id}/shares`, {
          newPerson: 'X Y',
          reason: 'SALE',
          amount: '1',
        })
        .expect(403);
    }
    // Before the invoice, nothing is received on it.
    await me()
      .post(`/orders/${o.id}/receive`, {
        amount: '5.00',
        method: 'CASH',
        date: day,
      })
      .expect(409);
    await moveOrder(app, staff.cookie, o.id, ['CANCELLED']);
    await me()
      .post(`/orders/${o.id}/costs`, { label: 'Screws', amount: '1.00' })
      .expect(409);
  });

  it('a product made of parts and another product: cost, stock, invoice and filament follow', async () => {
    const part = (
      await me()
        .post('/parts', {
          name: `M3 screw ${tag}`,
          unit: 'piece',
          unitCost: '0',
          active: true,
        })
        .expect(201)
    ).body as PartDetail;
    await me()
      .post(`/parts/${part.id}/deliveries`, {
        quantity: '100',
        total: '5.00',
        paidFrom: 'CASH',
        date: day,
        requestKey: randomUUID(),
      })
      .expect(204);
    const read = async () =>
      (await me().get(`/parts/${part.id}`).expect(200)).body as PartDetail;
    expect(await read()).toMatchObject({ onHand: '100', unitCost: '0.05' });

    const source = await prisma.product.findFirstOrThrow({
      where: { printed: true, textStyle: null, grams: { gt: 0 } },
      orderBy: { createdAt: 'desc' },
    });
    const screws = (
      await me().post('/products/price-preview', {
        materialId: source.materialId,
        printed: false,
        components: [{ partId: part.id, quantity: '4' }],
      })
    ).body as { breakdown: { extras: string } };
    expect(screws.breakdown.extras).toBe('0.20');

    const kit = (
      await me()
        .post('/products', {
          slug: `kit-${tag}`,
          name: `Kit ${tag}`,
          description: 'A printed piece with its screws, put together.',
          materialId: source.materialId,
          printed: false,
          isCustom: false,
          active: true,
          components: [
            { partId: part.id, quantity: '4' },
            { componentId: source.id, quantity: '2' },
          ],
        })
        .expect(201)
    ).body as { id: string; price: string; components: { name: string }[] };
    expect(kit.components).toHaveLength(2);
    expect(Number(kit.price)).toBeGreaterThan(0);
    // Never made of something made of products.
    await me()
      .post('/products', {
        slug: `kit-of-kits-${tag}`,
        name: `Kit of kits ${tag}`,
        description: 'A kit made of a kit, which is refused.',
        materialId: source.materialId,
        printed: false,
        isCustom: false,
        active: false,
        components: [{ componentId: kit.id, quantity: '1' }],
      })
      .expect(400);

    // Sold: the order keeps what it is made of, takes the screws, prints the pieces.
    const customer = await signedInCustomer(app);
    const order = await placeOrder(
      app,
      customer.cookie,
      studio,
      {
        size: 'standard',
        colour: 'red',
        quantity: 3,
        options: [],
        productId: kit.id,
      },
      { paymentMethod: 'COD', delivery: false },
    );
    await moveOrder(app, staff.cookie, order.id, [
      'CONFIRMED',
      'IN_PRODUCTION',
    ]);
    expect((await read()).onHand).toBe('88');
    const runs = await prisma.printJob.findMany({
      where: { orderId: order.id },
    });
    expect(runs).toHaveLength(1);
    expect(Number(runs[0]!.grams)).toBeGreaterThan(0);
    await moveOrder(app, staff.cookie, order.id, [
      'READY',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ]);
    const detail = (await me().get(`/orders/${order.id}`).expect(200))
      .body as StaffOrder;
    const invoice = detail.invoices!.find((i) => i.invoiceKind === 'FINAL')!;
    const paper = (
      await me().get(`/documents/invoices/${invoice.id}`).expect(200)
    ).body as Printable<PrintInvoice>;
    expect(paper.document.lines[0]!.includes).toEqual([
      `4 × M3 screw ${tag}`,
      `2 × ${source.name}`,
    ]);

    // Parts on an order's costs come off the shelf, and go back when removed.
    await me()
      .post(`/orders/${order.id}/costs`, {
        partId: part.id,
        quantity: '10',
        onInvoice: true,
      })
      .expect(204);
    expect((await read()).onHand).toBe('78');
    const m = await money(order.id);
    expect(m.costs[0]).toMatchObject({ amount: '0.50', onInvoice: true });
    await me()
      .delete(`/orders/${order.id}/costs/${m.costs[0]!.id}`)
      .expect(204);
    expect((await read()).onHand).toBe('88');
    // Counted: what is there replaces what was shown.
    await me()
      .post(`/parts/${part.id}/movements`, { kind: 'COUNTED', quantity: '80' })
      .expect(204);
    expect((await read()).onHand).toBe('80');
    // Its movements never change.
    await expect(
      prisma.partMovement.deleteMany({ where: { partId: part.id } }),
    ).rejects.toThrow(/append-only/);
  });

  it('a cancelled order gives its parts back', async () => {
    const part = (
      await me()
        .post('/parts', {
          name: `Box ${tag}`,
          unit: 'piece',
          unitCost: '0.30',
          active: true,
        })
        .expect(201)
    ).body as PartDetail;
    await me()
      .post(`/parts/${part.id}/movements`, { kind: 'COUNTED', quantity: '5' })
      .expect(204);
    const component = await prisma.productComponent.create({
      data: { productId: studio.product.id, partId: part.id, quantity: '1' },
    });
    const o = await place(false);
    await moveOrder(app, staff.cookie, o.id, ['CONFIRMED', 'IN_PRODUCTION']);
    const onHand = async () =>
      ((await me().get(`/parts/${part.id}`).expect(200)).body as PartDetail)
        .onHand;
    expect(await onHand()).toBe('4');
    await moveOrder(app, admin.cookie, o.id, ['CANCELLED']);
    expect(await onHand()).toBe('5');
    await prisma.productComponent.delete({ where: { id: component.id } });
  });
});
