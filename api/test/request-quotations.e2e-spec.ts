import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  CustomRequestView,
  LeadDetail,
  LinkedQuotations,
  QuotationDetail,
  QuotationLinkChoice,
  RelatedRecord,
  StaffCustomRequest,
} from '@forgea/types';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs } from './commerce-helpers.js';
import { createApp } from './create-app.js';

/**
 * A custom request, its lead and the quotations written for them lead to each other, and move
 * together: a quotation sent is the request's quote, accepted it is its order.
 */
describe('Custom requests and their quotations (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
  });

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
  });
  afterAll(() => app.close());

  /** A customer with a request sent. */
  const asked = async () => {
    const customer = await signedInAs(app, Role.CUSTOMER);
    const r = (
      await as(customer.cookie)
        .post('/custom-requests', {
          title: 'A board with our name',
          description: 'One shop board with our name on it, black and gold.',
          quantity: 2,
        })
        .expect(201)
    ).body as CustomRequestView;
    const row = await prisma.customRequest.findUniqueOrThrow({
      where: { requestNumber: r.requestNumber },
      include: { lead: true },
    });
    return { customer, number: r.requestNumber, id: row.id, lead: row.lead! };
  };
  const body = (email: string, over: object = {}) => ({
    customerEmail: email,
    validUntil: '2099-12-31',
    customerName: 'Nour Saleh',
    phone: '70 555 666',
    paymentMethod: 'TRANSFER',
    delivery: false,
    lines: [{ description: 'Shop board', quantity: 2, unitPrice: '30.00' }],
    ...over,
  });
  const write = async (email: string, over: object = {}) =>
    (await as(admin.cookie).post('/quotations', body(email, over)).expect(201))
      .body as QuotationDetail;
  const send = (id: string) =>
    as(admin.cookie).post(`/quotations/${id}/send`).expect(200);
  const staffView = async (id: string) =>
    (await as(admin.cookie).get(`/custom-requests/${id}`).expect(200))
      .body as StaffCustomRequest;
  const leadView = async (id: string) =>
    (await as(admin.cookie).get(`/leads/${id}`).expect(200)).body as LeadDetail;
  const linked = async (query: string) =>
    (await as(admin.cookie).get(`/quotations/linked?${query}`).expect(200))
      .body as LinkedQuotations;
  const related = async (kind: string, id: string) =>
    (
      (await as(admin.cookie).get(`/related/${kind}/${id}`).expect(200))
        .body as RelatedRecord[]
    ).map((r) => `${r.kind}:${r.id}`);

  it('one written for the request is found from every side; sent, the request and the lead are quoted', async () => {
    const r = await asked();
    const q = await write(r.customer.user.email, { customRequestId: r.id });
    expect(q).toMatchObject({ leadId: r.lead.id, customRequestId: r.id });

    expect(await related('request', r.id)).toEqual(
      expect.arrayContaining([`lead:${r.lead.id}`, `quotation:${q.id}`]),
    );
    expect(await related('lead', r.lead.id)).toEqual(
      expect.arrayContaining([`request:${r.id}`, `quotation:${q.id}`]),
    );
    expect(await related('quotation', q.id)).toEqual(
      expect.arrayContaining([`lead:${r.lead.id}`, `request:${r.id}`]),
    );
    for (const query of [`leadId=${r.lead.id}`, `customRequestId=${r.id}`])
      expect((await linked(query)).linked.map((x) => x.id)).toEqual([q.id]);
    // A draft promises nothing yet.
    expect((await staffView(r.id)).status).toBe('SUBMITTED');

    await send(q.id);
    const quoted = await staffView(r.id);
    expect(quoted).toMatchObject({
      status: 'QUOTED',
      quotationNumber: q.number,
      quote: { price: '60.00' },
    });
    expect(quoted.history.at(-1)).toMatchObject({
      status: 'QUOTED',
      note: `Quotation ${q.number}`,
    });
    expect((await leadView(r.lead.id)).stage.name).toBe('Quoted');
    // The customer sees the quote and is sent to the quotation to answer it.
    const mine = (
      await as(r.customer.cookie)
        .get(`/custom-requests/mine/${r.number}`)
        .expect(200)
    ).body as CustomRequestView;
    expect(mine).toMatchObject({
      quotationNumber: q.number,
      quote: { price: '60.00' },
    });
    for (const path of ['decline'])
      await as(r.customer.cookie)
        .post(`/custom-requests/mine/${r.number}/${path}`)
        .expect(409);
    await as(r.customer.cookie)
      .post(`/custom-requests/mine/${r.number}/accept`, {
        idempotencyKey: '7b0e0a4e-9a55-4b54-8d0a-0d2f0b8f5a11',
        name: 'Nour Saleh',
        phone: '70 555 666',
        paymentMethod: 'TRANSFER',
        delivery: false,
        quotedPrice: '60.00',
      })
      .expect(409);
    // Nor does the studio price or close it beside the quotation.
    const refused = await as(admin.cookie)
      .post(`/custom-requests/${r.id}/quote`, { price: '50.00' })
      .expect(409);
    expect(refused.body.message).toContain(q.number);
    await as(admin.cookie)
      .post(`/custom-requests/${r.id}/cancel`, {})
      .expect(409);

    // Changed: the request shows the new price.
    await as(admin.cookie)
      .put(
        `/quotations/${q.id}`,
        body(r.customer.user.email, {
          leadId: r.lead.id,
          customRequestId: r.id,
          lines: [
            { description: 'Shop board', quantity: 2, unitPrice: '25.00' },
          ],
        }),
      )
      .expect(200);
    expect((await staffView(r.id)).quote?.price).toBe('50.00');

    // Accepted: one order, the request's and the quotation's; the lead is won.
    const placed = await as(r.customer.cookie)
      .post(`/quotations/mine/${q.number}/accept`)
      .expect(200);
    const done = await staffView(r.id);
    expect(done).toMatchObject({
      status: 'ACCEPTED',
      orderNumber: placed.body.orderNumber,
      quote: { price: '50.00' },
    });
    expect((await leadView(r.lead.id)).state).toBe('won');
  });

  it('declined, the request is too; sent again it is quoted; cancelled it waits for a quote', async () => {
    const r = await asked();
    // Written from the lead: the request it came from goes with it.
    const q = await write(r.customer.user.email, { leadId: r.lead.id });
    expect(q.customRequestId).toBe(r.id);
    await send(q.id);
    await as(r.customer.cookie)
      .post(`/quotations/mine/${q.number}/decline`, { reason: 'Too big' })
      .expect(200);
    const declined = await staffView(r.id);
    expect(declined.status).toBe('DECLINED');
    expect(declined.history.at(-1)!.note).toBe('Too big');
    expect((await leadView(r.lead.id)).decisionNeeded).toContain(q.number);

    await send(q.id);
    expect((await staffView(r.id)).status).toBe('QUOTED');
    await as(admin.cookie)
      .post(`/quotations/${q.id}/cancel`, { body: 'Another one is coming' })
      .expect(200);
    expect(await staffView(r.id)).toMatchObject({
      status: 'SUBMITTED',
      quote: null,
      quotationNumber: null,
    });
    // Priced on the request itself again, as before: its lead is told.
    await as(admin.cookie)
      .post(`/custom-requests/${r.id}/quote`, { price: '45.00' })
      .expect(200);
    expect((await leadView(r.lead.id)).notes.at(-1)!.body).toBe(
      `The quote for ${r.number} sent ($45.00).`,
    );
    await as(r.customer.cookie)
      .post(`/custom-requests/mine/${r.number}/decline`, { note: 'No' })
      .expect(200);
    expect((await leadView(r.lead.id)).decisionNeeded).toContain(
      `declined the quote for ${r.number}`,
    );
  });

  it('one written before is linked from either side, and taken off again', async () => {
    const r = await asked();
    const stranger = await asked();
    const q = await write(r.customer.user.email);
    expect(q).toMatchObject({ leadId: null, customRequestId: null });
    expect(
      (await linked(`customRequestId=${r.id}`)).others.map((x) => x.id),
    ).toContain(q.id);
    const choices = (
      await as(admin.cookie).get(`/quotations/${q.id}/link-choices`).expect(200)
    ).body as QuotationLinkChoice[];
    expect(choices).toEqual([
      expect.objectContaining({ leadId: r.lead.id, customRequestId: r.id }),
    ]);
    // Never another customer's request, nor by someone who may not.
    await as(admin.cookie)
      .put(`/quotations/${q.id}/link`, { customRequestId: stranger.id })
      .expect(400);
    const designer = await signedInAs(app, Role.DESIGNER);
    await as(designer.cookie)
      .put(`/quotations/${q.id}/link`, { customRequestId: r.id })
      .expect(403);

    // Already with the customer when it is linked: the request and lead catch up.
    await send(q.id);
    await as(admin.cookie)
      .put(`/quotations/${q.id}/link`, { customRequestId: r.id })
      .expect(200);
    expect(await staffView(r.id)).toMatchObject({
      status: 'QUOTED',
      quotationNumber: q.number,
    });
    expect((await leadView(r.lead.id)).stage.name).toBe('Quoted');
    await as(admin.cookie).put(`/quotations/${q.id}/link`, {}).expect(200);
    expect((await staffView(r.id)).status).toBe('SUBMITTED');
    expect((await linked(`leadId=${r.lead.id}`)).linked).toEqual([]);

    // Confirmed by the studio without being sent: the request becomes that order.
    const other = await asked();
    const direct = await write(other.customer.user.email, {
      customRequestId: other.id,
    });
    const placed = await as(admin.cookie)
      .post(`/quotations/${direct.id}/confirm`)
      .expect(200);
    expect(await staffView(other.id)).toMatchObject({
      status: 'ACCEPTED',
      orderNumber: placed.body.orderNumber,
    });
  });
});
