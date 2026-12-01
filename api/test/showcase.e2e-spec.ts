import { randomUUID } from 'node:crypto';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type {
  AdminShowcaseDetail,
  AdminShowcaseView,
  DeletionImpact,
  QuotableProduct,
  ShowcaseProduct,
  ShowcaseView,
} from '@forgea/types';
import { modelVariantKey } from '@forgea/validation';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import {
  CSRF,
  createProduct,
  cubeStl,
  signedInAs,
} from './commerce-helpers.js';
import { createApp } from './create-app.js';

/** The smallest PNG: one pixel. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/**
 * Custom work shown to visitors: what the client gave, our model, the print. The client's name
 * and every file stay private until the owner says otherwise, a model's file always does, and a
 * studio-only product that gives its model is still never sold.
 */
describe('Showcase (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object = {}) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
    delete: (url: string) => http().delete(url).set(CSRF).set('Cookie', cookie),
    upload: (url: string, bytes: Buffer, name: string) =>
      http()
        .post(url)
        .set(CSRF)
        .set('Cookie', cookie)
        .attach('file', bytes, name),
  });
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  const picturesUpload = async () =>
    (
      await as(admin.cookie)
        .upload('/uploads/showcase-image', PNG, 'client.png')
        .expect(201)
    ).body.key as string;
  const model = async () =>
    (
      await as(admin.cookie)
        .upload('/uploads/showcase-model', cubeStl(20), 'cane.stl')
        .expect(201)
    ).body.key as string;
  const dto = (more: object = {}) => ({
    title: 'Smart cane',
    slug: `smart-cane-${randomUUID().slice(0, 8)}`,
    story: 'A client drew it.\n\nWe modelled and printed it.',
    clientName: 'Rana Secret',
    clientNameShown: false,
    beforeImageKeys: [] as string[],
    photoKeys: [] as string[],
    sortOrder: 1,
    published: false,
    ...more,
  });
  const create = async (more: object = {}) =>
    (await as(admin.cookie).post('/showcase', dto(more)).expect(201))
      .body as AdminShowcaseView;
  /** A product the studio keeps to itself, with a model. */
  const studioOnly = async () => {
    const product = await createProduct(app);
    const key = (
      await as(admin.cookie)
        .upload('/uploads/product-model', cubeStl(25), 'secret.stl')
        .expect(201)
    ).body.key as string;
    return prisma.product.update({
      where: { id: product.id },
      data: { active: false, studioOnly: true, modelFileKey: key },
    });
  };

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
  });
  afterAll(() => app.close());

  it('is the owner’s to set up: visitors, customers and staff without the permission may not', async () => {
    await http().get('/showcase').expect(401);
    for (const role of [Role.CUSTOMER, Role.STAFF, Role.DESIGNER]) {
      const other = await signedInAs(app, role);
      await as(other.cookie).get('/showcase').expect(403);
      await as(other.cookie).get('/showcase/products').expect(403);
      await as(other.cookie).post('/showcase', dto()).expect(403);
      await as(other.cookie)
        .upload('/uploads/showcase-image', PNG, 'x.png')
        .expect(403);
      await as(other.cookie)
        .upload('/uploads/showcase-model', cubeStl(5), 'x.stl')
        .expect(403);
    }
  });

  it('a page shows to nobody until it is published, its pictures neither', async () => {
    const before = await picturesUpload();
    const photo = await picturesUpload();
    const key = await model();
    const item = await create({
      beforeImageKeys: [before],
      photoKeys: [photo],
      modelFileKey: key,
    });
    const view = modelVariantKey(key, 'view');
    const hidden = async () => {
      await http().get(`/showcase/published/${item.slug}`).expect(404);
      const list = (await http().get('/showcase/published').expect(200))
        .body as ShowcaseView[];
      expect(list.some((s) => s.slug === item.slug)).toBe(false);
      for (const k of [before, photo, key, view])
        await http().get(`/media/${k}`).expect(404);
    };
    await hidden();
    // The owner sees them while preparing the page.
    await as(admin.cookie).get(`/media/${before}`).expect(200);
    const seller = await signedInAs(app, Role.DESIGNER);
    await as(seller.cookie).get(`/media/${before}`).expect(404);

    const save = (more: object) =>
      as(admin.cookie).put(`/showcase/${item.id}`, {
        ...dto({
          slug: item.slug,
          beforeImageKeys: [before],
          photoKeys: [photo],
          modelFileKey: key,
        }),
        ...more,
      });
    await save({ published: true }).expect(200);
    const shown = (
      await http().get(`/showcase/published/${item.slug}`).expect(200)
    ).body as ShowcaseView;
    // Exactly these: no id, no hidden name.
    expect(shown).toEqual({
      slug: item.slug,
      title: 'Smart cane',
      story: 'A client drew it.\n\nWe modelled and printed it.',
      clientName: null,
      beforeImageKeys: [before],
      photoKeys: [photo],
      modelKey: key,
      product: null,
    });
    expect(
      JSON.stringify((await http().get('/showcase/published')).body),
    ).not.toContain('Rana Secret');
    await http().get(`/media/${before}`).expect(200);
    await http().get(`/media/${photo}`).expect(200);
    await http().get(`/media/${view}`).expect(200);
    // The model's file itself is never a visitor's.
    await http().get(`/media/${key}`).expect(404);

    // Named once the client agreed.
    await save({ published: true, clientNameShown: true }).expect(200);
    expect(
      (await http().get(`/showcase/published/${item.slug}`).expect(200)).body
        .clientName,
    ).toBe('Rana Secret');

    // Taken down: gone at once.
    await save({ published: false }).expect(200);
    await hidden();
  });

  it('a studio-only product gives its model and stays studio only', async () => {
    const product = await studioOnly();
    const choices = (
      await as(admin.cookie).get('/showcase/products').expect(200)
    ).body as ShowcaseProduct[];
    expect(choices.find((p) => p.id === product.id)).toMatchObject({
      studioOnly: true,
      modelKey: product.modelFileKey,
    });

    const item = await create({
      productId: product.id,
      beforeImageKeys: [await picturesUpload()],
      published: true,
    });
    const shown = (
      await http().get(`/showcase/published/${item.slug}`).expect(200)
    ).body as ShowcaseView;
    // Its model, never its name or address.
    expect(shown).toMatchObject({
      modelKey: product.modelFileKey,
      product: null,
    });
    expect(JSON.stringify(shown)).not.toContain(product.slug);
    expect(JSON.stringify(shown)).not.toContain(product.name);
    const view = modelVariantKey(product.modelFileKey!, 'view');
    const lite = modelVariantKey(product.modelFileKey!, 'lite');
    await http().get(`/media/${view}`).expect(200);
    await http().get(`/media/${lite}`).expect(200);
    await http().get(`/media/${product.modelFileKey}`).expect(404);

    // Not in the shop, not quotable, not on a quotation, not in a cart.
    await http().get(`/products/${product.slug}`).expect(404);
    const shop = await http()
      .get(`/products?q=${encodeURIComponent(product.name)}`)
      .expect(200);
    expect(shop.body.items).toEqual([]);
    const quotable = (
      await as(admin.cookie).get('/products/quotable').expect(200)
    ).body as QuotableProduct[];
    expect(quotable.some((p) => p.id === product.id)).toBe(false);
    await as(admin.cookie)
      .post('/quotations', {
        customerEmail: `showcase-${randomUUID().slice(0, 8)}@example.com`,
        validUntil: '2099-12-31',
        customerName: 'Test',
        phone: '70 111 222',
        paymentMethod: 'TRANSFER',
        delivery: false,
        lines: [
          {
            productId: product.id,
            description: 'A piece',
            quantity: 1,
            unitPrice: '5.00',
          },
        ],
      })
      .expect(400);
    const customer = await signedInAs(app, Role.CUSTOMER);
    const cart = await as(customer.cookie).post('/cart/items', {
      productId: product.id,
      quantity: 1,
    });
    expect(cart.status).toBeGreaterThanOrEqual(400);
    expect(cart.status).toBeLessThan(500);
    expect(
      await prisma.product.findUniqueOrThrow({ where: { id: product.id } }),
    ).toMatchObject({ studioOnly: true, active: false });

    // Deleting the product says the page loses its model; the page stays, without it.
    const impact = (
      await as(admin.cookie).get(`/products/${product.id}/deletion`).expect(200)
    ).body as DeletionImpact;
    expect(impact.unlinks).toContainEqual({
      count: 1,
      what: 'showcase pages (they stay, without its model)',
    });
    await as(admin.cookie).delete(`/products/${product.id}`).expect(204);
    expect(
      (await http().get(`/showcase/published/${item.slug}`).expect(200)).body
        .modelKey,
    ).toBeNull();
    await http().get(`/media/${view}`).expect(404);
  });

  it('links to a product that is in the shop, only while it is', async () => {
    const product = await createProduct(app);
    const key = (
      await as(admin.cookie)
        .upload('/uploads/product-model', cubeStl(30), 'shop.stl')
        .expect(201)
    ).body.key as string;
    await prisma.product.update({
      where: { id: product.id },
      data: { modelFileKey: key },
    });
    const item = await create({
      productId: product.id,
      beforeImageKeys: [await picturesUpload()],
      published: true,
    });
    const linked = async () =>
      (
        (await http().get(`/showcase/published/${item.slug}`).expect(200))
          .body as ShowcaseView
      ).product;
    expect(await linked()).toEqual({ slug: product.slug, name: product.name });
    await prisma.product.update({
      where: { id: product.id },
      data: { active: false },
    });
    expect(await linked()).toBeNull();
  });

  it('refuses what cannot be shown, and other uploads’ files', async () => {
    const before = await picturesUpload();
    const key = await model();
    const refused = (more: object) =>
      as(admin.cookie).post('/showcase', dto(more)).expect(400);
    // Published needs what the client gave, and the model or a photo.
    await refused({ published: true, modelFileKey: key });
    await refused({ published: true, beforeImageKeys: [before] });
    // A name to show, one model, real files of the right kind.
    await refused({ clientName: undefined, clientNameShown: true });
    const product = await studioOnly();
    await refused({ modelFileKey: key, productId: product.id });
    await refused({ beforeImageKeys: [key] });
    await refused({ beforeImageKeys: [`clean/${randomUUID()}.png`] });
    await refused({ modelFileKey: product.modelFileKey });
    await refused({ productId: randomUUID() });
    await refused({ productId: (await createProduct(app)).id });
    await refused({ slug: 'Not A Slug' });
    await refused({ sortOrder: -1 });
    await as(admin.cookie)
      .upload('/uploads/showcase-image', Buffer.from('<svg/>'), 'x.svg')
      .expect(400);
    // One address each.
    const item = await create();
    await as(admin.cookie)
      .post('/showcase', dto({ slug: item.slug }))
      .expect(409);
    // The database keeps the rules whoever writes.
    for (const data of [
      { clientName: null, clientNameShown: true },
      { modelFileKey: key, productId: product.id },
      { sortOrder: -1 },
    ])
      await expect(
        prisma.showcaseItem.update({ where: { id: item.id }, data }),
      ).rejects.toThrow();
  });

  it('shows pages in the owner’s order; a deleted one is gone with its pictures', async () => {
    const first = await picturesUpload();
    const photo = await picturesUpload();
    const published = {
      beforeImageKeys: [first],
      photoKeys: [photo],
      published: true,
    };
    const last = await create({ ...published, sortOrder: 9000 });
    const early = await create({ ...published, sortOrder: 8000 });
    const slugs = (
      (await http().get('/showcase/published').expect(200))
        .body as ShowcaseView[]
    ).map((s) => s.slug);
    expect(slugs.indexOf(early.slug)).toBeLessThan(slugs.indexOf(last.slug));

    const customer = await signedInAs(app, Role.CUSTOMER);
    await as(customer.cookie).delete(`/showcase/${early.id}`).expect(403);
    const impact = (
      await as(admin.cookie).get(`/showcase/${early.id}/deletion`).expect(200)
    ).body as DeletionImpact;
    expect(impact).toMatchObject({ name: early.title, deletable: true });
    await as(admin.cookie).delete(`/showcase/${early.id}`).expect(204);
    // The other page still shows the same picture.
    await http().get(`/media/${first}`).expect(200);
    await as(admin.cookie).delete(`/showcase/${last.id}`).expect(204);
    await http().get(`/media/${first}`).expect(404);
    await http().get(`/showcase/published/${last.slug}`).expect(404);
    await as(admin.cookie).get(`/showcase/${last.id}`).expect(404);
  });

  /** An order with its custom request: a customer's picture, our design. */
  const orderWithRequest = async (
    more: { picture?: boolean; design?: boolean } = {},
  ) => {
    const customer = await signedInAs(app, Role.CUSTOMER);
    const file = async (bytes: Buffer, name: string) =>
      (
        await as(customer.cookie)
          .upload('/custom-requests/files', bytes, name)
          .expect(201)
      ).body.key as string;
    const product = await createProduct(app);
    await as(customer.cookie)
      .post('/cart/items', { productId: product.id, quantity: 1 })
      .expect(201);
    const placed = (
      await as(customer.cookie)
        .post('/orders/checkout', {
          idempotencyKey: randomUUID(),
          name: 'Youssof Private',
          phone: '70 123 456',
          paymentMethod: 'COD',
          delivery: false,
        })
        .expect(201)
    ).body as { orderNumber: string };
    const order = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: placed.orderNumber },
    });
    const picture = more.picture ? await file(PNG, 'IMG_1.png') : null;
    const design = more.design ? await file(cubeStl(33), 'design.stl') : null;
    if (picture || design)
      await prisma.customRequest.create({
        data: {
          requestNumber: `CR-${randomUUID()
            .replace(/-/g, '')
            .slice(0, 10)
            .toUpperCase()
            .replace(/[ILOU]/g, '0')}`,
          userId: customer.user.id,
          title: 'Keychain with a truck',
          description: 'As in the picture',
          fileKey: picture,
          designPreviewKey: design,
          status: 'ACCEPTED',
          orderId: order.id,
          quotedPrice: 5,
          quotedAt: new Date(),
          quoteExpiresAt: new Date(Date.now() + 86_400_000),
          quotedByUserId: admin.user.id,
        },
      });
    return { order, customer, picture, design, product };
  };

  it('is started from an order, filled in, private until published', async () => {
    const { order, customer, picture, design } = await orderWithRequest({
      picture: true,
      design: true,
    });
    const staff = await signedInAs(app, Role.STAFF);
    for (const who of [customer, staff]) {
      await as(who.cookie).get(`/showcase/orders/${order.id}`).expect(403);
      await as(who.cookie).post(`/showcase/orders/${order.id}`).expect(403);
    }
    await as(admin.cookie).post(`/showcase/orders/${randomUUID()}`).expect(404);
    expect(
      (await as(admin.cookie).get(`/showcase/orders/${order.id}`).expect(200))
        .body,
    ).toEqual({ item: null });

    // Pressed twice at once: one page.
    const [one, two] = await Promise.all([
      as(admin.cookie).post(`/showcase/orders/${order.id}`),
      as(admin.cookie).post(`/showcase/orders/${order.id}`),
    ]);
    expect([one.status, two.status]).toEqual([201, 201]);
    const page = one.body as AdminShowcaseView;
    expect((two.body as AdminShowcaseView).id).toBe(page.id);
    expect(page).toMatchObject({
      title: 'Keychain with a truck',
      story: '',
      clientName: 'Youssof Private',
      clientNameShown: false,
      beforeImageKeys: [],
      published: false,
      productId: null,
    });
    expect(page.slug).toMatch(/^keychain-with-a-truck(-\d+)?$/);
    // Our design, as a copy of its own: the request's file keeps its own rules.
    expect(page.modelFileKey).not.toBeNull();
    expect(page.modelFileKey).not.toBe(design);
    const detail = (
      await as(admin.cookie).get(`/showcase/${page.id}`).expect(200)
    ).body as AdminShowcaseDetail;
    expect(detail.order).toMatchObject({
      id: order.id,
      number: order.orderNumber,
      pictures: [picture],
      models: [{ label: 'Our design', key: design, productId: null }],
    });

    // It can't be published as it is, nor show the request's own files.
    const save = (body: object) =>
      as(admin.cookie).put(`/showcase/${page.id}`, {
        ...dto({ slug: page.slug, title: page.title }),
        modelFileKey: page.modelFileKey,
        ...body,
      });
    await save({ story: '', published: false }).expect(400);
    await save({ beforeImageKeys: [picture] }).expect(400);
    await save({ modelFileKey: design }).expect(400);
    await http().get(`/showcase/published/${page.slug}`).expect(404);

    // With a clean copy of the picture and a story, it shows; the order never does.
    await save({
      clientName: 'Youssof Private',
      beforeImageKeys: [await picturesUpload()],
      published: true,
    }).expect(200);
    const shown = await http()
      .get(`/showcase/published/${page.slug}`)
      .expect(200);
    expect(JSON.stringify(shown.body)).not.toContain('Youssof');
    expect(JSON.stringify(shown.body)).not.toContain(order.orderNumber);
    expect(JSON.stringify(shown.body)).not.toContain(order.id);
    await http()
      .get(`/media/${modelVariantKey(page.modelFileKey!, 'view')}`)
      .expect(200);
    // The customer's own files stay theirs and the team's.
    await http().get(`/media/${picture}`).expect(404);
    await http().get(`/media/${design}`).expect(404);
    await http()
      .get(`/media/${modelVariantKey(design!, 'view')}`)
      .expect(404);

    // Saved, it is still the order's page.
    expect(
      (await as(admin.cookie).get(`/showcase/orders/${order.id}`).expect(200))
        .body,
    ).toEqual({
      item: { id: page.id, title: page.title, published: true },
    });
    // Copying the model again gives the same file; another file is refused.
    expect(
      (
        await as(admin.cookie)
          .post(`/showcase/${page.id}/model`, { key: design })
          .expect(201)
      ).body,
    ).toEqual({ key: page.modelFileKey });
    await as(admin.cookie)
      .post(`/showcase/${page.id}/model`, { key: await model() })
      .expect(400);
  });

  it('an order of a studio-only product gives the product’s model, followed, not copied', async () => {
    const { order, product } = await orderWithRequest();
    const key = (
      await as(admin.cookie)
        .upload('/uploads/product-model', cubeStl(37), 'cane.stl')
        .expect(201)
    ).body.key as string;
    await prisma.product.update({
      where: { id: product.id },
      data: { active: false, studioOnly: true, modelFileKey: key },
    });
    const page = (
      await as(admin.cookie).post(`/showcase/orders/${order.id}`).expect(201)
    ).body as AdminShowcaseView;
    expect(page).toMatchObject({
      title: product.name,
      productId: product.id,
      modelFileKey: null,
      modelKey: key,
    });
    // Nothing to show at all: a page all the same, for photos.
    const plain = await orderWithRequest();
    const empty = (
      await as(admin.cookie)
        .post(`/showcase/orders/${plain.order.id}`)
        .expect(201)
    ).body as AdminShowcaseView;
    expect(empty.modelKey).toBeNull();
    const detail = (
      await as(admin.cookie).get(`/showcase/${empty.id}`).expect(200)
    ).body as AdminShowcaseDetail;
    expect(detail.order).toMatchObject({ pictures: [], models: [] });
    // Deleted, the order can start another.
    await as(admin.cookie).delete(`/showcase/${empty.id}`).expect(204);
    await as(admin.cookie)
      .post(`/showcase/orders/${plain.order.id}`)
      .expect(201);
  });
});
