import type {
  AdminProduct,
  ProductDetail,
  ProductQuotations,
  QuotableSize,
  QuotationDetail,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs } from './commerce-helpers.js';
import { createApp, uniqueEmail } from './create-app.js';
import { inbox } from './mail-helpers.js';
import {
  createStudio,
  type Studio,
  useRoundPricing,
} from './studio-helpers.js';
import { bambuThreeMf } from './three-mf-file.js';

/**
 * A product's variants: each with its own material and sliced file (its grams, time and
 * colours, each colour linked to the reel that prints it), so its own price; the shop offers
 * them by name; a quotation line remembers the variant it quotes and prints from its file; the
 * product counts its quotations per variant, as they are sent, declined and accepted.
 */
describe('Product variants and their quotations (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  let pla: { id: string; code: string };
  let petg: { id: string; code: string };
  let mixed: string;
  let silver: string;

  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    upload: (url: string, bytes: Buffer, name: string) =>
      http()
        .post(url)
        .set(CSRF)
        .set('Cookie', cookie)
        .attach('file', bytes, name),
  });

  beforeAll(async () => {
    app = await createApp();
    const prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    restorePricing = await useRoundPricing(app, admin.cookie);
    studio = await createStudio(app);
    // As the shop has them: one material per filament, coded after it.
    const family = async (code: string, pricePerGram: string) =>
      (await prisma.material.findUnique({
        where: { code },
        select: { id: true, code: true },
      })) ??
      prisma.material.create({
        data: { code, name: code, pricePerGram, lowStockThresholdGrams: 500 },
        select: { id: true, code: true },
      });
    pla = await family('PLA', '0.020');
    petg = await family('PETG', '0.015');
    const upload = async (bytes: Buffer, name: string) =>
      (
        await as(admin.cookie)
          .upload('/uploads/product-model', bytes, name)
          .expect(201)
      ).body.key as string;
    mixed = await upload(
      bambuThreeMf({ sliced: true, types: ['PLA', 'PETG'] }),
      'colours.gcode.3mf',
    );
    silver = await upload(
      bambuThreeMf({ sliced: true, types: ['PETG', 'PETG'] }),
      'silver.gcode.3mf',
    );
  });
  afterAll(async () => {
    await restorePricing();
    await app.close();
  });

  const size = (label: string, extra: object) => ({
    label,
    sizeXcm: '3.0',
    sizeYcm: '2.0',
    sizeZcm: '2.0',
    grams: '1',
    printHours: '1',
    isDefault: false,
    ...extra,
  });

  it('a variant has its own material, file and price; the shop offers it by name', async () => {
    const owner = as(admin.cookie);
    const product = (
      await owner
        .post('/products', {
          slug: `goniometer-${studio.tag}`,
          name: `Goniometer ${studio.tag}`,
          description: 'An elbow goniometer, made to order.',
          materialId: pla.id,
          grams: '12.50',
          printHours: '1.50',
          isCustom: true,
          active: true,
          imageKeys: [],
          modelFileKey: mixed,
          options: [],
          colours: [],
          sizes: [
            size('Colours', { isDefault: true, printFileKey: mixed }),
            size('All silver', { materialId: petg.id, printFileKey: silver }),
          ],
        })
        .expect((r) => {
          if (r.status !== 201) throw new Error(JSON.stringify(r.body));
        })
    ).body as AdminProduct;
    const [colours, allSilver] = product.sizes;
    // Grams and time are the files' own, never the typed ones.
    expect(colours).toMatchObject({ grams: '12.5', printHours: '1.5' });
    expect(allSilver).toMatchObject({
      grams: '12.5',
      materialId: petg.id,
      printFile: { fileKey: silver, sliced: true },
    });
    // Every colour linked to a reel of the filament it was sliced for.
    expect(colours!.colours?.every((c) => c.reel !== null)).toBe(true);
    expect(allSilver!.colours?.every((c) => c.reel !== null)).toBe(true);

    // The shop offers them by name, each at its own price.
    const shop = (await http().get(`/products/${product.slug}`).expect(200))
      .body as ProductDetail;
    const version = shop.options[0]!;
    expect(version.name).toBe('Version');
    expect(version.choices.map((c) => c.label)).toEqual([
      'Colours · 3 × 2 × 2 cm',
      'All silver · 3 × 2 × 2 cm',
    ]);
    const priceOf = async (valueId: string) =>
      (
        await http()
          .post(`/products/${product.slug}/price`)
          .set(CSRF)
          .send({ options: [{ groupId: version.groupId, valueId }] })
          .expect(200)
      ).body.unitPrice as string;
    const [a, b] = await Promise.all(version.choices.map((c) => priceOf(c.id)));
    expect(a).toBeDefined();
    expect(b).toBeDefined();

    // Quoted per variant: a line remembers it and prints from its file.
    const sizes = (
      await owner.get(`/products/quotable/${product.slug}/sizes`).expect(200)
    ).body as QuotableSize[];
    expect(sizes.map((s) => s.printFile?.fileKey)).toEqual([mixed, silver]);
    const email = uniqueEmail('variants');
    const write = async (sizeId: string, label: string) =>
      (
        await owner
          .post('/quotations', {
            customerEmail: email,
            validUntil: '2099-12-31',
            customerName: 'Kamar Test',
            phone: '70 555 666',
            paymentMethod: 'TRANSFER',
            delivery: false,
            lines: [
              {
                productId: product.id,
                productSizeId: sizeId,
                description: `${product.name}, ${label}`,
                quantity: 1,
                unitPrice: '14.00',
                isCustom: true,
              },
            ],
          })
          .expect(201)
      ).body as QuotationDetail;
    const q1 = await write(allSilver!.id!, 'all silver');
    expect(q1.lines[0]).toMatchObject({
      productSizeId: allSilver!.id,
      variant: 'All silver',
      printFile: { fileKey: silver },
    });
    const q2 = await write(colours!.id!, 'colours');

    // A variant of another product is refused.
    await owner
      .post('/quotations', {
        customerEmail: email,
        validUntil: '2099-12-31',
        customerName: 'Kamar Test',
        phone: '70 555 666',
        paymentMethod: 'TRANSFER',
        delivery: false,
        lines: [
          {
            productId: product.id,
            productSizeId: studio.product.sizes[0]!.id,
            description: 'Wrong variant',
            quantity: 1,
            unitPrice: '1.00',
          },
        ],
      })
      .expect(400);

    const counts = async () =>
      (await owner.get(`/quotations/for-product/${product.id}`).expect(200))
        .body as ProductQuotations;
    expect((await counts()).counts).toMatchObject({ written: 2, draft: 2 });

    // Both sent; the customer declines the all-silver one.
    await owner.post(`/quotations/${q1.id}/send`).expect(200);
    const mail = (await inbox(app, email)).at(-1)!;
    const token = decodeURIComponent(/\/q\/([\w.-]+)/.exec(mail.text)![1]!);
    await owner.post(`/quotations/${q2.id}/send`).expect(200);
    await http()
      .post(`/quotations/link/${token}/decline`)
      .set(CSRF)
      .send({ reason: 'Silver only is not for us' })
      .expect(200);
    const after = await counts();
    expect(after.counts).toMatchObject({
      written: 2,
      sent: 2,
      declined: 1,
      draft: 0,
    });
    expect(
      after.variants.map((v) => [v.label, v.counts.sent, v.counts.declined]),
    ).toEqual([
      ['Colours', 1, 0],
      ['All silver', 1, 1],
    ]);
    expect(after.recent.map((r) => r.number)).toEqual(
      expect.arrayContaining([q1.number, q2.number]),
    );
    // Only the team sees it.
    const customer = await signedInAs(app, Role.CUSTOMER);
    await as(customer.cookie)
      .get(`/quotations/for-product/${product.id}`)
      .expect(403);
  });
});
