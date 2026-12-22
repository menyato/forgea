import { randomUUID } from 'node:crypto';
import { gzipSync, inflateRawSync } from 'node:zlib';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_PANEL_SHAPE,
  encodeMap,
  lightGrid,
  pictureMap,
} from '@forgea/text3d/light';
import {
  HTTP,
  type AdminProduct,
  type CartView,
  type CustomerLogoView,
  type LightPanelView,
  type OrderFilaments,
  type ProductDetail,
  type StaffOrder,
} from '@forgea/types';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { CSRF, signedInAs, signedInCustomer } from './commerce-helpers.js';
import { createApp } from './create-app.js';

/** A picture as the browser lays it on the panel's cells: a soft dark-to-light sweep. */
function sweep(cols: number, rows: number): Uint8Array {
  const rgba = new Uint8Array(cols * rows * 4);
  for (let y = 0; y < rows; y++)
    for (let x = 0; x < cols; x++) {
      const v = Math.round((255 * x) / (cols - 1));
      rgba.set([v, Math.round(v * 0.8), 255 - v, 255], (y * cols + x) * 4);
    }
  return rgba;
}

/** A logo of one ink: a ring (as a customer's browser traces a picture into an SVG). */
const RING =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><path fill-rule="evenodd" d="M5 5L35 5L35 35L5 35ZM15 15L15 25L25 25L25 15Z"/></svg>';

/** The files inside a 3MF (a zip), read without a zip library: name → text. */
function zipTexts(zip: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  let at = 0;
  while (zip.readUInt32LE(at) === 0x04034b50) {
    const method = zip.readUInt16LE(at + 8);
    const size = zip.readUInt32LE(at + 18);
    const nameLength = zip.readUInt16LE(at + 26);
    const extra = zip.readUInt16LE(at + 28);
    const name = zip.toString('utf8', at + 30, at + 30 + nameLength);
    const start = at + 30 + nameLength + extra;
    const body = zip.subarray(start, start + size);
    if (name.endsWith('.config'))
      files.set(
        name,
        (method === 8 ? inflateRawSync(body) : body).toString('utf8'),
      );
    at = start + size;
  }
  return files;
}

/**
 * A product that lights up and takes the customer's own panel: the owner sets what glows and
 * the panel's reels (data, not code); a picture's layer map made in the browser (never the
 * picture) or a logo in flat colours is checked and measured by the API, priced, kept on the
 * cart line and the order, and the team downloads that exact panel ready for Bambu Studio.
 */
describe('Light panels (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  const tag = randomUUID().slice(0, 8);
  let materialId: string;
  const reels: Record<'WHITE' | 'MAGENTA' | 'GOLD' | 'BLACK', string> = {
    WHITE: '',
    MAGENTA: '',
    GOLD: '',
    BLACK: '',
  };
  let product: AdminProduct;
  const shape = DEFAULT_PANEL_SHAPE;

  const as = (cookie: string) => ({
    post: (url: string, body: object) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    get: (url: string) => http().get(url).set('Cookie', cookie),
  });
  const panelSettings = (modes: string[]) => ({
    placement: { origin: [0, -15, 147.8], normal: [0, -1, 0], up: [0, 0, 1] },
    ...shape,
    hides: ['panel-white'],
    replaces: null,
    modes,
    photoGramsPerHour: 9,
    flatGramsPerHour: 24,
  });
  const lightBox = (light: object | null) => ({
    slug: `light-box-${tag}`,
    name: `Light box ${tag}`,
    description: 'Lit from behind.',
    materialId,
    grams: '300',
    printHours: '30',
    isCustom: false,
    active: true,
    imageKeys: [],
    options: [],
    sizes: [],
    light,
  });
  const upload = (gz: Buffer, mode: string, productId = product.id) =>
    http()
      .post('/light-panels')
      .set(CSRF)
      .field('productId', productId)
      .field('mode', mode)
      .attach('file', gz, 'panel.gz');
  const mapOf = (mode: 'WHITE' | 'BLENDED') => {
    const grid = lightGrid(shape);
    return gzipSync(
      encodeMap(
        pictureMap(sweep(grid.cols, grid.rows), shape, mode, undefined, true),
      ),
    );
  };

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    materialId = (
      await prisma.material.findUniqueOrThrow({ where: { code: 'PLA' } })
    ).id;
    const looks = {
      WHITE: '#f2f2ee',
      MAGENTA: '#ec008c',
      GOLD: '#c9a227',
      BLACK: '#1c1c1c',
    };
    for (const role of Object.keys(reels) as (keyof typeof reels)[])
      reels[role] = (
        await prisma.stockItem.create({
          data: {
            materialId,
            colour: `${role.toLowerCase()} ${tag}`,
            hex: looks[role],
            lowStockGrams: 0,
          },
        })
      ).id;
  });
  afterAll(() => app.close());

  it('the owner says what glows and which reels make the panel; mistakes are refused', async () => {
    const filaments = (roles: (keyof typeof reels)[]) =>
      roles.map((role) => ({ role, stockItemId: reels[role] }));
    const glow = [{ part: 'panel-white', colour: '#fff4df' }];
    // Every panel is made on white; its colours are the customer's to choose.
    await as(admin.cookie)
      .post(
        '/products',
        lightBox({
          glow,
          panel: panelSettings(['BLENDED', 'WHITE']),
          filaments: filaments(['MAGENTA', 'GOLD']),
        }),
      )
      .expect(400);
    // One reel can't be two colours of the panel.
    await as(admin.cookie)
      .post(
        '/products',
        lightBox({
          glow,
          panel: panelSettings(['WHITE']),
          filaments: [
            { role: 'WHITE', stockItemId: reels.WHITE },
            { role: 'BLACK', stockItemId: reels.WHITE },
          ],
        }),
      )
      .expect(400);
    product = (
      await as(admin.cookie)
        .post(
          '/products',
          lightBox({
            glow,
            panel: panelSettings(['BLENDED', 'WHITE', 'FLAT']),
            filaments: filaments(['WHITE', 'MAGENTA', 'GOLD', 'BLACK']),
          }),
        )
        .expect(201)
    ).body as AdminProduct;
    const shop = (await http().get(`/products/${product.slug}`).expect(200))
      .body as ProductDetail;
    expect(shop.light?.glow).toEqual(glow);
    expect(shop.light?.panel?.modes).toEqual(['BLENDED', 'WHITE', 'FLAT']);
    expect(shop.light?.filaments.map((f) => [f.role, f.hex])).toEqual([
      ['WHITE', '#f2f2ee'],
      ['MAGENTA', '#ec008c'],
      ['GOLD', '#c9a227'],
      ['BLACK', '#1c1c1c'],
    ]);
  });

  it('anyone makes a panel from the layer map their browser made; anything else is refused', async () => {
    const made = (await upload(mapOf('BLENDED'), 'BLENDED').expect(201))
      .body as LightPanelView;
    expect(made).toMatchObject({
      productId: product.id,
      mode: 'BLENDED',
      logo: null,
    });
    expect(Number(made.measure.grams)).toBeGreaterThan(10);
    expect(made.measure.filaments.map((f) => f.role)).toContain('WHITE');
    // No map, not a map, or a map for another panel's size: refused with the reason.
    await http()
      .post('/light-panels')
      .set(CSRF)
      .field('productId', product.id)
      .field('mode', 'WHITE')
      .expect(400);
    await upload(gzipSync(Buffer.from('not a panel')), 'WHITE').expect(400);
    await upload(Buffer.from('not even gzip'), 'WHITE').expect(400);
    const small = { ...shape, widthMm: 60, heightMm: 80 };
    const grid = lightGrid(small);
    const other = gzipSync(
      encodeMap(
        pictureMap(
          sweep(grid.cols, grid.rows),
          small,
          'WHITE',
          undefined,
          true,
        ),
      ),
    );
    await upload(other, 'WHITE').expect(400);
    // A product that doesn't take a panel.
    const plain = (
      await as(admin.cookie)
        .post('/products', {
          ...lightBox(null),
          slug: `plain-${tag}`,
          name: `Plain ${tag}`,
        })
        .expect(201)
    ).body as AdminProduct;
    await upload(mapOf('WHITE'), 'WHITE', plain.id).expect(404);
  });

  it('prices, carts and orders the panel; the team downloads it ready for Bambu Studio', async () => {
    const white = (await upload(mapOf('WHITE'), 'WHITE').expect(201))
      .body as LightPanelView;
    const price = async (light?: object) =>
      Number(
        (
          await http()
            .post(`/products/${product.slug}/price`)
            .set(CSRF)
            .send({ options: [], slots: [], ...(light ? { light } : {}) })
            .expect(200)
        ).body.unitPrice,
      );
    const shopPanel = await price();
    expect(await price({ panelId: white.id })).toBeGreaterThan(shopPanel);

    const customer = await signedInCustomer(app);
    const add = (panelId: string) =>
      as(customer.cookie)
        .post('/cart/items', {
          productId: product.id,
          quantity: 1,
          options: [],
          light: { panelId },
        })
        .expect(201);
    await add(white.id);
    await add(white.id);
    const logo = (
      await http()
        .post('/logos/yours')
        .set(CSRF)
        .attach('file', Buffer.from(RING), 'logo.svg')
        .expect(201)
    ).body as CustomerLogoView;
    const flat = (
      await http()
        .post('/light-panels/logo')
        .set(CSRF)
        .send({
          productId: product.id,
          logoId: logo.id,
          roles: ['BLACK'],
          place: { x: 0, y: 0, size: 70 },
        })
        .expect(201)
    ).body as LightPanelView;
    expect(flat.mode).toBe('FLAT');
    const cart = (await add(flat.id)).body as CartView;
    // The same panel twice is one line of two; another panel is another line.
    expect(cart.lines.map((l) => [l.light?.mode, l.quantity])).toEqual(
      expect.arrayContaining([
        ['WHITE', 2],
        ['FLAT', 1],
      ]),
    );
    // What it takes to print never reaches the browser.
    expect(JSON.stringify(cart)).not.toMatch(/grams|printHours|stockItemId/);

    const placed = await http()
      .post('/orders/checkout')
      .set(CSRF)
      .set('Cookie', customer.cookie)
      .set(
        HTTP.PROXY_SECRET_HEADER,
        app.get(ConfigService).getOrThrow<string>('INTERNAL_PROXY_SECRET'),
      )
      .set(HTTP.FORWARDED_CLIENT_IP_HEADER, '10.66.0.1')
      .send({
        idempotencyKey: randomUUID(),
        name: 'Light Customer',
        phone: '70 123 456',
        paymentMethod: 'COD',
        delivery: false,
      })
      .expect(201);
    const order = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: placed.body.orderNumber as string },
    });
    const staff = (
      await as(admin.cookie).get(`/orders/${order.id}`).expect(200)
    ).body as StaffOrder;
    const lines = staff.items.filter((i) => i.light);
    expect(lines.map((i) => i.light!.mode).sort()).toEqual(['FLAT', 'WHITE']);

    const download = (cookie: string, itemId: string) =>
      as(cookie)
        .get(`/orders/${order.id}/items/${itemId}/light-panel`)
        .buffer(true)
        .parse((res, done) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => done(null, Buffer.concat(chunks)));
        });
    // Customers never get print files.
    await download(customer.cookie, lines[0]!.id).expect(403);
    const names: string[] = [];
    for (const line of lines) {
      const res = await download(admin.cookie, line.id).expect(200);
      names.push(String(res.headers['content-disposition']));
      const files = zipTexts(res.body as Buffer);
      const settings = JSON.parse(
        files.get('Metadata/project_settings.config')!,
      ) as Record<string, unknown>;
      // Solid, in the line pattern Bambu Studio takes at 100 % (it refuses grid).
      expect(settings.sparse_infill_density).toBe('100%');
      expect(settings.sparse_infill_pattern).toBe('zig-zag');
      expect(settings.printer_settings_id).toMatch(/X2D/);
      const model = files.get('Metadata/model_settings.config')!;
      expect(model).toContain(`${order.orderNumber} light panel`);
      expect(model).not.toMatch(/value="[^"]*[<>:/\\|?*][^"]*"/);
    }
    // Two panels in one order never download under the same name.
    expect(new Set(names).size).toBe(2);
    expect(names.join()).toContain(`${order.orderNumber}-light-panel-1.3mf`);
  });

  it('prints in the colours the customer chose: the team picks their reels before production', async () => {
    const customer = await signedInCustomer(app);
    const logo = (
      await http()
        .post('/logos/yours')
        .set(CSRF)
        .attach('file', Buffer.from(RING), 'logo.svg')
        .expect(201)
    ).body as CustomerLogoView;
    const make = (body: object) =>
      http()
        .post('/light-panels/logo')
        .set(CSRF)
        .send({
          productId: product.id,
          logoId: logo.id,
          place: { x: 0, y: 0, size: 70 },
          ...body,
        });
    await make({ roles: ['GOLD'], colours: { GOLD: 'blue' } }).expect(400);
    const blue = (
      await make({ roles: ['GOLD'], colours: { GOLD: '#1f5fbf' } }).expect(201)
    ).body as LightPanelView;
    // A photo mixed from a blue and the studio's own magenta.
    const mixed = (
      await upload(mapOf('BLENDED'), 'BLENDED')
        .field('firstColour', '#ec008c')
        .field('secondColour', '#1f5fbf')
        .expect(201)
    ).body as LightPanelView;
    let cart!: CartView;
    for (const panelId of [blue.id, mixed.id])
      cart = (
        await as(customer.cookie)
          .post('/cart/items', {
            productId: product.id,
            quantity: 1,
            options: [],
            light: { panelId },
          })
          .expect(201)
      ).body as CartView;
    // The customer reads their colours, never the shelf's reels.
    expect(
      cart.lines.find((l) => l.light?.panelId === blue.id)?.light?.colours,
    ).toEqual([
      { name: 'White', hex: '#f2f2ee' },
      { name: 'Blue', hex: '#1f5fbf' },
    ]);
    expect(JSON.stringify(cart)).not.toContain(`magenta ${tag}`);

    const placed = await http()
      .post('/orders/checkout')
      .set(CSRF)
      .set('Cookie', customer.cookie)
      .set(
        HTTP.PROXY_SECRET_HEADER,
        app.get(ConfigService).getOrThrow<string>('INTERNAL_PROXY_SECRET'),
      )
      .set(HTTP.FORWARDED_CLIENT_IP_HEADER, '10.66.0.2')
      .send({
        idempotencyKey: randomUUID(),
        name: 'Blue Customer',
        phone: '70 123 457',
        paymentMethod: 'COD',
        delivery: false,
      })
      .expect(201);
    const order = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: placed.body.orderNumber as string },
      include: { items: { orderBy: { id: 'asc' } } },
    });
    const status = (to: string) =>
      http()
        .patch(`/orders/${order.id}/status`)
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .send({ status: to });
    const save = (lines: object[]) =>
      http()
        .put(`/orders/${order.id}/filaments`)
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .send({ lines });
    if (order.status !== 'CONFIRMED') await status('CONFIRMED').expect(200);
    const asked = (
      await as(admin.cookie).get(`/orders/${order.id}/filaments`).expect(200)
    ).body as OrderFilaments;
    expect(asked.complete).toBe(false);
    const colourOf = (panelId: string) => {
      const item = order.items.find((i) => i.lightPanelId === panelId)!;
      return asked.lines.find((l) => l.orderItemId === item.id)!;
    };
    // The studio's magenta looks the same: it is that reel's. The blue is nobody's yet.
    expect(
      colourOf(mixed.id).colours.map((c) => [c.colour, c.stockItemId]),
    ).toEqual(
      expect.arrayContaining([
        ['Pink #ec008c', reels.MAGENTA],
        ['Blue #1f5fbf', null],
      ]),
    );
    const refused = await status('IN_PRODUCTION').expect(400);
    expect(refused.body.message).toContain('Blue #1f5fbf');

    const reel = (colour: string, hex: string, material: string) =>
      prisma.stockItem.create({
        data: { materialId: material, colour, hex, lowStockGrams: 0 },
      });
    const shelfBlue = await reel(`sky ${tag}`, '#2464c4', materialId);
    const petg = await prisma.material.findFirst({
      where: { code: { startsWith: 'PETG' } },
    });
    // The nearest look is offered first.
    const offered = (
      await as(admin.cookie).get(`/orders/${order.id}/filaments`).expect(200)
    ).body as OrderFilaments;
    for (const line of offered.lines) {
      const { suggestedId } = line.colours.find(
        (c) => c.colour === 'Blue #1f5fbf',
      )!;
      // By its look: this run's reel, or one like it from another run.
      const suggested = await prisma.stockItem.findUniqueOrThrow({
        where: { id: suggestedId! },
      });
      expect(suggested.hex).toBe(shelfBlue.hex);
    }
    const picks = (stockItemId: string) =>
      offered.lines.map((l) => ({
        orderItemId: l.orderItemId,
        colours: [{ colour: 'Blue #1f5fbf', stockItemId }],
      }));
    if (petg) {
      // Never another plastic in one panel.
      const other = await reel(`petg blue ${tag}`, '#1f5fbf', petg.id);
      await save(picks(other.id)).expect(400);
    }
    const saved = (await save(picks(shelfBlue.id)).expect(200))
      .body as OrderFilaments;
    expect(saved.complete).toBe(true);
    await status('IN_PRODUCTION').expect(200);
    // The blue came off the reel picked, for both panels.
    const taken = await prisma.stockMovement.findMany({
      where: { stockItemId: shelfBlue.id, kind: 'ORDER' },
    });
    expect(taken).toHaveLength(2);
    expect(taken.every((m) => m.grams < 0)).toBe(true);
    // Taken: another reel is a stock correction now, not a new pick; the same one changes nothing.
    await save(picks(reels.GOLD)).expect(409);
    await save(picks(shelfBlue.id)).expect(200);
  });
});
