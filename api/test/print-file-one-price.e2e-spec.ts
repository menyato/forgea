import {
  type CustomRequestView,
  type FilamentChoice,
  type ModelFileInfo,
  type PricePreview,
  type QuotationPrintFileView,
  type RequestPrice,
  reelForColour,
  type StaffCustomRequest,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs, signedInCustomer } from './commerce-helpers.js';
import { createApp } from './create-app.js';
import {
  createStudio,
  type Studio,
  useRoundPricing,
} from './studio-helpers.js';
import { cube } from '../prisma/example-models.js';
import { bambuThreeMf } from './three-mf-file.js';

/**
 * One sliced 3MF, one price: the product calculator (its colours linked to reels as the product
 * editor links them), a custom request's design quote and a quotation line made from the file
 * all price each colour at the reel of the filament it was sliced for, whatever material the
 * product, the request or the line is in. A PLA piece with a PETG part, asked for in PETG.
 */
describe('One price for a 3MF everywhere (e2e)', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  let pla: { id: string; code: string };
  let petg: { id: string; code: string };
  const mixed = () => bambuThreeMf({ sliced: true, types: ['PLA', 'PETG'] });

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
    // As the shop has them: one material per filament, coded after it (PLA, PETG).
    const family = async (code: string, pricePerGram: string) =>
      (await prisma.material.findUnique({
        where: { code },
        select: { id: true, code: true },
      })) ??
      prisma.material.create({
        data: {
          code,
          name: code,
          pricePerGram,
          lowStockThresholdGrams: 500,
        },
        select: { id: true, code: true },
      });
    pla = await family('PLA', '0.020');
    petg = await family('PETG', '0.015');
    // Reels that look exactly like the file's colours, at prices of their own.
    const receive = (
      materialId: string,
      colour: string,
      hex: string,
      price: string,
    ) =>
      as(admin.cookie)
        .post('/stock/receipts', {
          materialId,
          colour,
          hex,
          spools: 1,
          spoolGrams: 1000,
          pricePerSpool: price,
          updateCost: false,
        })
        .expect(204);
    await receive(pla.id, `Red ${studio.tag}`, '#aa2222', '40.00');
    await receive(petg.id, `Copper ${studio.tag}`, '#b87333', '12.00');
  });
  afterAll(async () => {
    await restorePricing();
    await app.close();
  });

  it('the product calculator, the request design and the quotation line agree', async () => {
    const owner = as(admin.cookie);

    // 1. The product calculator: the file as a product in PLA (most of its grams), each colour
    // linked to the reel the product editor links it to.
    const modelKey = (
      await owner
        .upload('/uploads/product-model', mixed(), 'p.gcode.3mf')
        .expect(201)
    ).body.key as string;
    const shelf = (await owner.get('/stock/filaments').expect(200))
      .body as FilamentChoice[];
    // The colours as the product editor reads them (`model-info`) and links them.
    const info = (
      await owner
        .post('/products/model-info', {
          key: modelKey,
          materialId: pla.id,
        })
        .expect(200)
    ).body as ModelFileInfo;
    expect(info.colours.map((c) => c.type)).toEqual(['PLA', 'PETG']);
    const linked = info.colours.map((c) => {
      const reel = reelForColour(
        { colour: c.suggested ?? '', hex: c.hex, type: c.type },
        shelf,
        pla.code,
      );
      expect(reel).toBeDefined();
      return {
        colour: reel!.colour,
        hex: c.hex,
        grams: c.grams,
        stockItemId: reel!.id,
      };
    });
    // Each from a reel of its own filament.
    const materialOf = (id: string) => shelf.find((f) => f.id === id)!.material;
    expect(linked.map((c) => materialOf(c.stockItemId))).toEqual([
      expect.stringMatching(/^PLA/),
      expect.stringMatching(/^PETG/),
    ]);
    const product = (
      await owner
        .post('/products/price-preview', {
          materialId: pla.id,
          grams: '12.50',
          printHours: '1.50',
          modelFileKey: modelKey,
          // As the product page's price panel sends them.
          colours: linked.map((c) => ({
            grams: c.grams,
            stockItemId: c.stockItemId,
          })),
        })
        .expect(200)
    ).body as PricePreview;
    expect(product.wasteIncluded).toBe(true);

    // 2. A custom request in PETG, the same file added as the studio's design.
    const customer = await signedInCustomer(app);
    const created = (
      await as(customer.cookie)
        .post('/custom-requests', {
          title: 'Goniometer',
          description: 'Green arms, silver box.',
          quantity: 1,
          materialId: petg.id,
        })
        .expect(201)
    ).body as CustomRequestView;
    const row = await app.get(PrismaService).customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
    });
    const design = (
      await owner
        .upload(`/custom-requests/${row.id}/design`, mixed(), 'ours.gcode.3mf')
        .expect(201)
    ).body as StaffCustomRequest;
    expect(design.printFigures).toMatchObject({
      source: 'design',
      sliced: true,
    });
    const quote = (
      await owner.post(`/custom-requests/${row.id}/price`, {}).expect(200)
    ).body as RequestPrice;

    // 3. A quotation line made from the file, for that request (it starts in PETG).
    const line = (
      await owner
        .post('/quotations/print-file', {
          key: design.design!.key,
          customRequestId: row.id,
        })
        .expect(200)
    ).body as QuotationPrintFileView;
    expect(line.materials[0]!.id).toBe(petg.id);

    expect(quote.unitPrice).toBe(product.calculatedPrice);
    expect(line.unitPrice).toBe(product.calculatedPrice);
    // Not the request's material for every gram: the PLA part costs its own reel.
    const allPetg = (
      await owner
        .post('/products/price-preview', {
          materialId: petg.id,
          grams: '12.50',
          printHours: '1.50',
          modelFileKey: modelKey,
        })
        .expect(200)
    ).body as PricePreview;
    expect(allPetg.calculatedPrice).not.toBe(product.calculatedPrice);

    // 4. The owner profits more on this one and adds a cost, then keeps that price: the
    // quotation line from the same file starts at it, and the request remembers how.
    const adjusted = {
      added: [{ label: 'Paint', amount: '5.00' }],
      profitKind: 'PERCENT',
      profitValue: '200',
    };
    const preview = (
      await owner.post(`/custom-requests/${row.id}/price`, adjusted).expect(200)
    ).body as RequestPrice;
    expect(preview.profitRule).toEqual({ kind: 'PERCENT', value: '200' });
    expect(Number(preview.unitPrice)).toBeGreaterThan(Number(quote.unitPrice));
    const kept = (
      await http()
        .put(`/custom-requests/${row.id}/pricing`)
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .send(adjusted)
        .expect(200)
    ).body as StaffCustomRequest;
    expect(kept.pricing).toMatchObject({
      unitPrice: preview.unitPrice,
      subtotal: preview.subtotal,
      fileKey: design.design!.key,
      adjustments: {
        off: [],
        added: [{ label: 'Paint', amount: '5.00' }],
        profit: { kind: 'PERCENT', value: '200' },
      },
    });
    const keptLine = (
      await owner
        .post('/quotations/print-file', {
          key: design.design!.key,
          customRequestId: row.id,
        })
        .expect(200)
    ).body as QuotationPrintFileView;
    expect(keptLine.unitPrice).toBe(preview.unitPrice);
    // A new design is a new file: the kept price no longer applies.
    const redone = (
      await owner
        .upload(`/custom-requests/${row.id}/design`, mixed(), 'v2.gcode.3mf')
        .expect(201)
    ).body as StaffCustomRequest;
    expect(
      (
        (await owner.get(`/custom-requests/${row.id}`).expect(200))
          .body as StaffCustomRequest
      ).pricing,
    ).toBeNull();
    expect(
      (
        await owner
          .post('/quotations/print-file', {
            key: redone.design!.key,
            customRequestId: row.id,
          })
          .expect(200)
      ).body as QuotationPrintFileView,
    ).toMatchObject({ unitPrice: line.unitPrice });
  });

  it('any design prices like a product (an STL from its volume) and the owner may set their own price', async () => {
    const owner = as(admin.cookie);
    const customer = await signedInCustomer(app);
    const created = (
      await as(customer.cookie)
        .post('/custom-requests', {
          title: 'Smart can lid',
          description: 'A lid that fits.',
          quantity: 2,
          materialId: pla.id,
        })
        .expect(201)
    ).body as CustomRequestView;
    const row = await app.get(PrismaService).customRequest.findUniqueOrThrow({
      where: { requestNumber: created.requestNumber },
    });
    // An STL: estimated from its volume, as an STL product is.
    const design = (
      await owner
        .upload(`/custom-requests/${row.id}/design`, cube(30), 'lid.stl')
        .expect(201)
    ).body as StaffCustomRequest;
    expect(design.printFigures).toMatchObject({
      source: 'design',
      sliced: false,
    });
    expect(Number(design.printFigures!.grams)).toBeGreaterThan(0);
    const shop = (
      await owner.post(`/custom-requests/${row.id}/price`, {}).expect(200)
    ).body as RequestPrice;
    expect(shop).toMatchObject({ pieces: 2, ownPrice: false, sliced: false });

    // Their own price: taken as it is, the profit what is left at it.
    const own = { ownUnitPrice: '40.00' };
    const at40 = (
      await owner.post(`/custom-requests/${row.id}/price`, own).expect(200)
    ).body as RequestPrice;
    expect(at40).toMatchObject({
      unitPrice: '40.00',
      price: '80.00',
      ownPrice: true,
      calculatedUnitPrice: shop.unitPrice,
      subtotal: shop.subtotal,
    });
    expect(Number(at40.profit)).toBeCloseTo(80 - Number(shop.subtotal), 2);
    await http()
      .put(`/custom-requests/${row.id}/pricing`)
      .set(CSRF)
      .set('Cookie', admin.cookie)
      .send(own)
      .expect(200);
    // Write a quotation: the design is the line, at the price kept.
    const line = (
      await owner
        .post('/quotations/print-file', {
          key: design.design!.key,
          customRequestId: row.id,
        })
        .expect(200)
    ).body as QuotationPrintFileView;
    expect(line.unitPrice).toBe('40.00');
    expect(line.printFile.sliced).toBe(false);
  });
});
