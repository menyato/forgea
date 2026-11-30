import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import {
  DOCUMENT_DEFAULTS,
  type DocumentSettings,
  type OrderPayment,
  type Printable,
  type PrintDelivery,
  type PrintInvoice,
  type PrintReceipt,
} from '@forgea/types';
import request from 'supertest';
import { studioDay } from '../src/common/studio-day.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import {
  CSRF,
  createProduct,
  signedInAs,
  signedInCustomer,
} from './commerce-helpers.js';
import { createApp } from './create-app.js';

/** The printed forms: what an order's papers say at each step, and the owner's own words. */
describe('Printed forms (e2e)', () => {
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
    delete: (url: string) => http().delete(url).set(CSRF).set('Cookie', cookie),
  });

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    await prisma.documentSettings.deleteMany();
  });
  afterAll(async () => {
    await prisma.documentSettings.deleteMany();
    await app.close();
  });

  /** An order of two made-to-order pieces, delivered, paid in cash. */
  const placed = async (over: object = {}, isCustom = true) => {
    const customer = await signedInCustomer(app);
    const product = await createProduct(app, { isCustom });
    await as(customer.cookie)
      .post('/cart/items', { productId: product.id, quantity: 2 })
      .expect(201);
    const areas = (await http().get('/store-settings').expect(200)).body
      .deliveryAreas as string[];
    const r = await as(customer.cookie)
      .post('/orders/checkout', {
        idempotencyKey: randomUUID(),
        name: 'Rana Khoury',
        phone: '70 123 456',
        paymentMethod: 'COD',
        delivery: true,
        city: areas[0],
        addressLine: 'Cedar street 4',
        deliveryNotes: 'Second floor',
        ...over,
      })
      .expect(201);
    const order = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: r.body.orderNumber as string },
    });
    return { order, product, area: areas[0]! };
  };
  const printed = async <T>(cookie: string, path: string) =>
    (await as(cookie).get(`/documents/${path}`).expect(200))
      .body as Printable<T>;

  it('an order is followed on paper: proforma, delivery note, invoices, receipts, credit note', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const admin = await signedInAs(app, Role.ADMIN);
    const s = as(staff.cookie);
    const { order, product, area } = await placed();
    const total = order.total.toFixed(2);
    const deposit = order.depositRequired.toFixed(2);
    expect(Number(deposit)).toBeGreaterThan(0);

    const proforma = (
      await printed<PrintInvoice>(staff.cookie, `proforma/${order.id}`)
    ).document;
    expect(proforma).toMatchObject({
      type: 'PROFORMA',
      number: null,
      orderNumber: order.orderNumber,
      total,
      paid: '0.00',
      balance: total,
      customer: {
        name: 'Rana Khoury',
        phone: order.phone,
        address: `Cedar street 4, ${area}`,
      },
    });
    expect(proforma.lines).toEqual([
      expect.objectContaining({ name: product.name, quantity: 2 }),
    ]);
    // The items and what is added to them make the total.
    const sum = (d: PrintInvoice) =>
      [...d.lines, ...d.charges.map((c) => ({ total: c.amount }))].reduce(
        (n, l) => n + Math.round(Number(l.total) * 100),
        0,
      );
    expect(sum(proforma)).toBe(Math.round(Number(total) * 100));

    // Out with the courier before anything was paid: all of it is theirs to collect.
    const parcel = (
      await printed<PrintDelivery>(staff.cookie, `deliveries/${order.id}`)
    ).document;
    expect(parcel).toMatchObject({
      orderNumber: order.orderNumber,
      pieces: 2,
      notes: 'Second floor',
      collect: total,
      date: studioDay(),
    });

    const step = (status: string) =>
      s.patch(`/orders/${order.id}/status`, { status }).expect(200);
    await step('CONFIRMED');
    type Listed = { id: string; invoiceKind: string; residual: string };
    const invoices = async () =>
      (await s.get(`/accounting/orders/${order.id}/invoices`).expect(200))
        .body as Listed[];
    const depositInvoice = (await invoices())[0]!;
    const onDeposit = (
      await printed<PrintInvoice>(staff.cookie, `invoices/${depositInvoice.id}`)
    ).document;
    expect(onDeposit).toMatchObject({
      type: 'DEPOSIT',
      number: expect.stringMatching(/^INV\//),
      total: deposit,
      balance: '0.00',
      lines: [expect.objectContaining({ total: deposit, quantity: 1 })],
    });
    const payments = async () =>
      (await s.get(`/accounting/orders/${order.id}/payments`).expect(200))
        .body as OrderPayment[];
    const [first] = await payments();
    expect(first).toMatchObject({
      type: 'PAYMENT',
      method: 'BANK',
      amount: deposit,
      documents: [onDeposit.number],
      invoiceIds: [depositInvoice.id],
    });
    const receipt = await printed<PrintReceipt>(
      staff.cookie,
      `receipts/${first!.id}`,
    );
    expect(receipt.document).toMatchObject({
      type: 'PAYMENT',
      number: first!.number,
      amount: deposit,
      balance: '0.00',
      orderNumber: order.orderNumber,
      customer: { name: 'Rana Khoury' },
    });

    // The courier collects what is left.
    const left = order.total.minus(order.depositRequired).toFixed(2);
    expect(
      (await printed<PrintDelivery>(staff.cookie, `deliveries/${order.id}`))
        .document.collect,
    ).toBe(left);

    for (const status of [
      'IN_PRODUCTION',
      'READY',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
    ])
      await step(status);
    const final = (await invoices()).find((i) => i.invoiceKind === 'FINAL')!;
    const onFinal = (
      await printed<PrintInvoice>(staff.cookie, `invoices/${final.id}`)
    ).document;
    expect(onFinal).toMatchObject({
      type: 'FINAL',
      total: left,
      paid: left,
      balance: '0.00',
      deposit: { number: onDeposit.number, amount: deposit },
    });
    expect(sum(onFinal)).toBe(Math.round(Number(total) * 100));
    // Delivered and paid in cash: nothing more to collect.
    expect(
      (await printed<PrintDelivery>(staff.cookie, `deliveries/${order.id}`))
        .document.collect,
    ).toBe('0.00');
    expect((await payments()).map((p) => [p.method, p.amount])).toEqual([
      ['BANK', deposit],
      ['CASH', left],
    ]);

    // Credited and refunded: the credit note says what it reverses, the refund has its receipt.
    const note = (
      await as(admin.cookie)
        .post(`/accounting/invoices/${final.id}/credit-note`)
        .expect(201)
    ).body as { id: string; number: string };
    const onNote = (
      await printed<PrintInvoice>(staff.cookie, `invoices/${note.id}`)
    ).document;
    expect(onNote).toMatchObject({
      type: 'CREDIT_NOTE',
      number: note.number,
      credits: onFinal.number,
      total: left,
      balance: left,
    });
    await s
      .post('/accounting/payments', {
        invoiceId: note.id,
        amount: left,
        method: 'CASH',
        date: studioDay(),
      })
      .expect(201);
    const refund = (await payments()).find((p) => p.type === 'REFUND')!;
    expect(refund).toMatchObject({ amount: left, documents: [note.number] });
    expect(
      (await printed<PrintReceipt>(staff.cookie, `receipts/${refund.id}`))
        .document.type,
    ).toBe('REFUND');
  });

  it('a draft prints as a draft; a transfer is never collected; a pickup has no address', async () => {
    const staff = await signedInAs(app, Role.STAFF);
    const { order } = await placed(
      {
        paymentMethod: 'TRANSFER',
        delivery: false,
        city: undefined,
        addressLine: undefined,
      },
      false,
    );
    const draft = await as(staff.cookie)
      .post(`/accounting/orders/${order.id}/final-invoice`, { draft: true })
      .expect(201);
    const paper = (
      await printed<PrintInvoice>(staff.cookie, `invoices/${draft.body.id}`)
    ).document;
    expect(paper).toMatchObject({
      type: 'FINAL',
      number: null,
      total: order.total.toFixed(2),
      customer: { address: null },
    });
    const parcel = (
      await printed<PrintDelivery>(staff.cookie, `deliveries/${order.id}`)
    ).document;
    expect(parcel).toMatchObject({ delivery: false, collect: '0.00' });
    // An order no one has, a payment that isn't one.
    await as(staff.cookie)
      .get(`/documents/deliveries/${randomUUID()}`)
      .expect(404);
    await as(staff.cookie)
      .get(`/documents/receipts/${draft.body.id}`)
      .expect(404);
    await as(staff.cookie)
      .get(`/documents/invoices/${randomUUID()}`)
      .expect(404);
  });

  it('the owner changes every form; staff print them but cannot change them', async () => {
    const admin = await signedInAs(app, Role.ADMIN);
    const staff = await signedInAs(app, Role.STAFF);
    const customer = await signedInCustomer(app);
    const standard = (
      await as(admin.cookie).get('/documents/settings').expect(200)
    ).body as DocumentSettings;
    expect(standard).toEqual(DOCUMENT_DEFAULTS);
    const mine = structuredClone(standard);
    mine.business.name = 'Forgea Lab SARL';
    mine.look.accent = '#123456';
    mine.forms.INVOICE.words = { title: 'Facture' };
    mine.forms.INVOICE.parts = { payTo: false };
    mine.forms.DELIVERY.footer = '';
    await as(staff.cookie).put('/documents/settings', mine).expect(403);
    await as(customer.cookie).get('/documents/settings').expect(403);
    const saved = (
      await as(admin.cookie).put('/documents/settings', mine).expect(200)
    ).body as DocumentSettings;
    expect(saved).toEqual(mine);

    const { order } = await placed({}, false);
    const { settings } = await printed<PrintInvoice>(
      staff.cookie,
      `proforma/${order.id}`,
    );
    expect(settings).toEqual(mine);
    await as(customer.cookie)
      .get(`/documents/deliveries/${order.id}`)
      .expect(403);

    // Refused: a paper, a colour or a word that can't be printed.
    const wrong = (change: (s: DocumentSettings) => void) => {
      const w = structuredClone(mine);
      change(w);
      return as(admin.cookie).put('/documents/settings', w).expect(400);
    };
    await wrong((w) => (w.forms.LABEL.paper = 'A0' as never));
    await wrong((w) => (w.look.accent = 'red'));
    await wrong((w) => (w.business.name = ' '));
    await wrong((w) => (w.forms.RECEIPT.words = { title: 'x'.repeat(200) }));
    await wrong((w) => (w.look.logoWidthMm = 500));
    await as(admin.cookie).put('/documents/settings', {}).expect(400);

    expect(
      (await as(admin.cookie).delete('/documents/settings').expect(200)).body,
    ).toEqual(DOCUMENT_DEFAULTS);
  });
});
