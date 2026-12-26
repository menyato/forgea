import {
  type AdminProduct,
  type CatalogFile,
  type Page,
  PRODUCT_SIZE_GROUP_ID,
  type ProductDetail,
  type ProductListItem,
} from '@forgea/types';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { PrismaService } from '../src/database/prisma.service.js';
import { Role } from '../src/generated/prisma/enums.js';
import { threeMfEntries } from '../src/uploads/three-mf.js';
import { CSRF, signedInAs } from './commerce-helpers.js';
import { createApp } from './create-app.js';
import {
  createStudio,
  moveOrder,
  placeOrder,
  type Studio,
  useRoundPricing,
} from './studio-helpers.js';
import { bambuThreeMf } from './three-mf-file.js';

const binary = (
  res: request.Response,
  done: (error: Error | null, body: Buffer) => void,
) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => done(null, Buffer.concat(chunks)));
};

/**
 * Styles of one family (a figure's hair, a hijab), each a product: their pages offer each
 * other; customers colour the parts within what one print takes, or take it all in one colour;
 * the order prints from the file in the colours chosen, and stock gives those colours.
 */
describe('Product styles, colours and finishes (e2e)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let admin: Awaited<ReturnType<typeof signedInAs>>;
  let restorePricing: () => Promise<void>;
  let studio: Studio;
  let group: { id: string; name: string; values: Record<string, string> };
  let curly: AdminProduct;
  let short: AdminProduct;
  const http = () => request(app.getHttpServer());
  const as = (cookie: string) => ({
    get: (url: string) => http().get(url).set('Cookie', cookie),
    post: (url: string, body: object = {}) =>
      http().post(url).set(CSRF).set('Cookie', cookie).send(body),
    put: (url: string, body: object) =>
      http().put(url).set(CSRF).set('Cookie', cookie).send(body),
  });
  const upload = async (sliced: boolean) =>
    (
      await http()
        .post('/uploads/product-model')
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .attach('file', bambuThreeMf({ sliced }), 'figure.3mf')
        .expect(201)
    ).body.key as string;
  const page = async (slug: string) =>
    (await http().get(`/products/${slug}`).expect(200)).body as ProductDetail;

  const style = (label: string, model: string, extra: object = {}) => ({
    slug: `figure-${label.toLowerCase()}-${studio.tag}`,
    name: `${label} figure ${studio.tag}`,
    description: 'A figure to colour.',
    materialId: studio.material.id,
    grams: '12.5',
    printHours: '1.5',
    modelFileKey: model,
    isCustom: false,
    active: true,
    imageKeys: [],
    options: [],
    family: { name: `Figure ${studio.tag}`, group: 'Boy', label },
    partColourGroupId: group.id,
    maxColours: 2,
    colours: [
      { colour: 'Red', hex: '#aa2222', grams: '10.25', part: 'Hair' },
      { colour: 'Copper silk', hex: '#b87333', grams: '2.25', part: 'Clothes' },
    ],
    sizes: [
      {
        label: 'Colour',
        finish: 'AS_CHOSEN',
        isDefault: true,
        grams: '12.5',
        printHours: '1.5',
      },
      {
        label: 'White, to paint',
        finish: 'ONE_COLOUR',
        finishColour: 'White',
        isDefault: false,
        grams: '8',
        printHours: '1',
      },
    ].map((s) => ({ ...s, sizeXcm: '5', sizeYcm: '4', sizeZcm: '7' })),
    ...extra,
  });
  const choose = (p: ProductDetail, picks: Record<string, string>) =>
    p.options.flatMap((o) => {
      const label = picks[o.name];
      const value = label
        ? o.choices.find((c) => c.label.startsWith(label))!.id
        : null;
      return value ? [{ groupId: o.groupId, valueId: value }] : [];
    });

  beforeAll(async () => {
    app = await createApp();
    prisma = app.get(PrismaService);
    admin = await signedInAs(app, Role.ADMIN);
    restorePricing = await useRoundPricing(app, admin.cookie);
    studio = await createStudio(app);
    const made = await prisma.optionGroup.create({
      data: {
        name: `Figure colours ${studio.tag}`,
        values: {
          create: [
            { label: 'White', swatchHex: '#f5f5f5' },
            { label: 'Red', swatchHex: '#aa2222' },
            { label: 'Copper silk', swatchHex: '#b87333' },
            { label: 'Black', swatchHex: '#1c1c1c' },
          ],
        },
      },
      include: { values: true },
    });
    group = {
      id: made.id,
      name: made.name,
      values: Object.fromEntries(made.values.map((v) => [v.label, v.id])),
    };
    await prisma.stockItem.createMany({
      data: ['White', 'Black'].map((colour) => ({
        materialId: studio.material.id,
        colour,
        lowStockGrams: 0,
      })),
    });
    const model = await upload(false);
    curly = (
      await as(admin.cookie)
        .post('/products', style('Curly', model))
        .expect(201)
    ).body as AdminProduct;
    short = (
      await as(admin.cookie)
        .post('/products', style('Short', model))
        .expect(201)
    ).body as AdminProduct;
  });
  afterAll(async () => {
    await restorePricing();
    await app.close();
  });

  it('offers the styles of its family, and lists them under "Design yours"', async () => {
    const p = await page(curly.slug);
    expect(p.styles).toEqual([
      { slug: curly.slug, label: 'Curly' },
      { slug: short.slug, label: 'Short' },
    ]);
    expect(p.piece).toEqual({
      name: `Boy figure ${studio.tag}`,
      styles: ['Curly', 'Short'],
    });
    expect(p.colouring).toEqual({
      file: ['#aa2222', '#b87333'],
      fixed: [],
      max: 2,
    });
    const yours = (
      await http().get('/products?design=yours&limit=48').expect(200)
    ).body as Page<ProductListItem>;
    expect(yours.items.map((i) => i.slug)).toContain(curly.slug);
  });

  it('shows a piece in several styles once in the shop, from its lowest price', async () => {
    const shop = async (q: string) =>
      (
        await http()
          .get(`/products?limit=48&q=${encodeURIComponent(q)}`)
          .expect(200)
      ).body as Page<ProductListItem>;
    const prices = await Promise.all(
      [curly, short].map(async (p) => Number((await page(p.slug)).price)),
    );
    const once = (await shop(studio.tag)).items.filter((i) =>
      [curly.slug, short.slug].includes(i.slug),
    );
    expect(once).toHaveLength(1);
    expect(once[0]).toMatchObject({
      slug: curly.slug,
      piece: { name: `Boy figure ${studio.tag}`, styles: ['Curly', 'Short'] },
    });
    expect(Number(once[0]!.price)).toBe(Math.min(...prices));
    // A search only one style answers opens that one.
    expect((await shop(short.name)).items.map((i) => i.slug)).toEqual([
      short.slug,
    ]);
    // The dashboard still lists every style.
    const all = (
      await as(admin.cookie)
        .get(`/products/manage?limit=48&q=${encodeURIComponent(studio.tag)}`)
        .expect(200)
    ).body as Page<{ slug: string }>;
    expect(all.items.map((i) => i.slug)).toEqual(
      expect.arrayContaining([curly.slug, short.slug]),
    );
  });

  it('offers its finishes by name, each at its own price', async () => {
    const p = await page(curly.slug);
    const size = p.options.find((o) => o.groupId === PRODUCT_SIZE_GROUP_ID)!;
    expect(size.name).toBe('Version');
    expect(size.choices.map((c) => [c.label, c.allIn ?? null])).toEqual([
      ['Colour · 5 × 4 × 7 cm', null],
      ['White, to paint · 5 × 4 × 7 cm', group.values['White']],
    ]);
    const price = async (picks: Record<string, string>) =>
      Number(
        (
          await http()
            .post(`/products/${curly.slug}/price`)
            .set(CSRF)
            .send({ options: choose(p, picks) })
            .expect(200)
        ).body.unitPrice,
      );
    expect(await price({ Version: 'White' })).toBeLessThan(
      await price({ Version: 'Colour' }),
    );
  });

  it('offers a part only in the colours ticked for it, and refuses the others', async () => {
    const saved = (
      await as(admin.cookie)
        .post(
          '/products',
          style('Natural', curly.modelFileKey!, {
            likeness: true,
            colours: [
              {
                colour: 'Red',
                hex: '#aa2222',
                grams: '10.25',
                part: 'Hair',
                choices: ['Black', 'Red'],
              },
              {
                colour: 'Copper silk',
                hex: '#b87333',
                grams: '2.25',
                part: 'Clothes',
              },
            ],
          }),
        )
        .expect(201)
    ).body as AdminProduct;
    expect(saved.colours.map((c) => c.choices)).toEqual([['Black', 'Red'], []]);
    const p = await page(saved.slug);
    expect(p.likeness).toBe(true);
    const figures = (
      await http()
        .get('/products?design=figure&sort=createdAt&order=desc')
        .expect(200)
    ).body as Page<ProductListItem>;
    expect(figures.items.map((i) => i.slug)).toContain(saved.slug);
    expect(figures.items.map((i) => i.slug)).not.toContain(curly.slug);
    const labels = (part: string) =>
      p.options
        .find((o) => o.name === part)!
        .choices.map((c) => c.label)
        .sort();
    expect(labels('Hair')).toEqual(['Black', 'Red']);
    expect(labels('Clothes')).toEqual(['Black', 'Copper silk', 'Red', 'White']);
    // Typed into the request by hand: still refused.
    const hair = p.options.find((o) => o.name === 'Hair')!;
    const price = (valueId: string) =>
      http()
        .post(`/products/${saved.slug}/price`)
        .set(CSRF)
        .send({ options: [{ groupId: hair.groupId, valueId }] });
    const no = await price(group.values['White']!).expect(400);
    expect(no.body.message).toMatch(/not available for the Hair/);
    // Its catalogue file carries the ticks and the photo offer.
    const file = (
      await as(admin.cookie).get('/catalog-transfer/export').expect(200)
    ).body as CatalogFile;
    const sent = file.products.find((x) => x.slug === saved.slug)!;
    expect(sent.likeness).toBe(true);
    expect(sent.colours![0]!.choices).toEqual(['Black', 'Red']);
    // A colour that isn't on offer can't be ticked, nor started in.
    for (const [colour, message] of [
      [{ choices: ['Olive'] }, /comes in Olive/],
      [{ choices: ['Black'], startsAs: 'White' }, /starts as White/],
    ] as const)
      expect(
        (
          await as(admin.cookie)
            .post(
              '/products',
              style('Odd', curly.modelFileKey!, {
                colours: [
                  {
                    colour: 'Red',
                    hex: '#aa2222',
                    grams: '12.5',
                    part: 'Hair',
                    ...colour,
                  },
                ],
              }),
            )
            .expect(400)
        ).body.message,
      ).toMatch(message);
  });

  it('refuses set-ups that could not be ordered as they start', async () => {
    const model = curly.modelFileKey!;
    const refused = async (extra: object, message: RegExp) =>
      expect(
        (
          await as(admin.cookie)
            .post('/products', { ...style('Bad', model, extra) })
            .expect(400)
        ).body.message,
      ).toMatch(message);
    await refused(
      {
        colours: [
          { colour: 'Red', hex: '#aa2222', grams: '6', part: 'Hair' },
          { colour: 'Copper silk', hex: '#b87333', grams: '3', part: 'Top' },
          { colour: 'Black', hex: '#111111', grams: '3.5' },
        ],
      },
      /starts in 3 colours; one print takes 2/,
    );
    await refused(
      {
        sizes: style('Bad', model).sizes.map((s) =>
          s.finish === 'ONE_COLOUR' ? { ...s, finishColour: 'Purple' } : s,
        ),
      },
      /Purple isn't one of the colours/,
    );
  });

  it('prints an order from the file in the colours chosen, and takes them from stock', async () => {
    const customer = await signedInAs(app, Role.CUSTOMER);
    const staff = await signedInAs(app, Role.STAFF);
    const p = await page(curly.slug);
    const order = await placeOrder(
      app,
      customer.cookie,
      studio,
      {
        size: 'wide',
        colour: 'red',
        quantity: 1,
        productId: curly.id,
        options: choose(p, { Hair: 'Black', Clothes: 'Black' }),
      },
      { paymentMethod: 'COD', delivery: false },
    );
    const line = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: order.id },
    });
    const file = await as(staff.cookie)
      .get(`/orders/${order.id}/items/${line.id}/project`)
      .buffer(true)
      .parse(binary)
      .expect(200);
    const entries = threeMfEntries(new Uint8Array(file.body as Buffer));
    const read = (name: string) => entries.get(name)!.read().toString('utf8');
    expect(
      (
        JSON.parse(read('Metadata/project_settings.config')) as {
          filament_colour: string[];
        }
      ).filament_colour,
    ).toEqual(['#1C1C1C', '#1C1C1C']);
    // Both parts from one reel.
    expect(read('Metadata/model_settings.config')).not.toContain(
      'key="extruder" value="2"',
    );
    await moveOrder(app, staff.cookie, order.id, [
      'CONFIRMED',
      'IN_PRODUCTION',
    ]);
    const taken = await prisma.stockMovement.findMany({
      where: { orderItemId: line.id, kind: 'ORDER' },
      include: { stockItem: true },
    });
    expect(taken.map((m) => m.stockItem.colour)).toEqual(['Black']);
  });

  it("makes a figure to one's own taste: shows, prices and prints only the pieces picked", async () => {
    const shape = await prisma.optionGroup.create({
      data: {
        name: `Hat ${studio.tag}`,
        values: { create: [{ label: 'None' }, { label: 'Beanie' }] },
      },
      include: { values: true },
    });
    const model = (
      await http()
        .post('/uploads/product-model')
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .attach(
          'file',
          bambuThreeMf({
            sliced: false,
            pieces: {
              version: 1,
              start: { [shape.name]: 'None' },
              choices: { [shape.name]: ['None', 'Beanie'] },
              pieces: { '2': { [shape.name]: ['Beanie'] } },
            },
          }),
          'pieces.3mf',
        )
        .expect(201)
    ).body.key as string;
    const shownFor = { option: shape.name, values: ['Beanie'] };
    const saved = (
      await as(admin.cookie)
        .post(
          '/products',
          style('Pieces', model, {
            family: undefined,
            maxColours: undefined,
            options: [
              {
                groupId: shape.id,
                required: true,
                valueIds: shape.values.map((v) => v.id),
                defaultValueId: shape.values.find((v) => v.label === 'None')!
                  .id,
              },
            ],
            colours: [
              { colour: 'Red', hex: '#aa2222', grams: '12.4', part: 'Hair' },
              {
                colour: 'Copper silk',
                hex: '#b87333',
                grams: '0.1',
                part: 'Hat',
                shownFor,
              },
            ],
          }),
        )
        .expect(201)
    ).body as AdminProduct;
    expect(saved.colours.map((c) => c.shownFor)).toEqual([null, shownFor]);
    const file = (
      await as(admin.cookie).get('/catalog-transfer/export').expect(200)
    ).body as CatalogFile;
    expect(
      file.products
        .find((x) => x.slug === saved.slug)!
        .colours!.map((c) => c.shownFor ?? null),
    ).toEqual([null, shownFor]);
    const p = await page(saved.slug);
    const beanie = shape.values.find((v) => v.label === 'Beanie')!.id;
    expect(p.options.find((o) => o.name === 'Hat')!.shownFor).toEqual({
      groupId: shape.id,
      valueIds: [beanie],
    });

    const customer = await signedInAs(app, Role.CUSTOMER);
    const staff = await signedInAs(app, Role.STAFF);
    const printed = async (picks: Record<string, string>) => {
      const order = await placeOrder(
        app,
        customer.cookie,
        studio,
        {
          size: 'wide',
          colour: 'red',
          quantity: 1,
          productId: saved.id,
          options: choose(p, picks),
        },
        { paymentMethod: 'COD', delivery: false },
      );
      const line = await prisma.orderItem.findFirstOrThrow({
        where: { orderId: order.id },
      });
      const project = await as(staff.cookie)
        .get(`/orders/${order.id}/items/${line.id}/project`)
        .buffer(true)
        .parse(binary)
        .expect(200);
      const entries = threeMfEntries(new Uint8Array(project.body as Buffer));
      return {
        chosen: (line.options as { group: string }[]).map((o) => o.group),
        parts: [
          ...entries
            .get('Metadata/model_settings.config')!
            .read()
            .toString('utf8')
            .matchAll(/<part id="(\d+)"/g),
        ].map((m) => m[1]),
      };
    };
    // Exactly as it starts: still never the file with every piece in it.
    const start = await printed({});
    expect(start.parts).toEqual(['1']);
    expect(start.chosen).not.toContain('Hat');
    const picked = await printed({ [shape.name]: 'Beanie', Hat: 'Black' });
    expect(picked.parts).toEqual(['1', '2']);
    expect(picked.chosen).toContain('Hat');
  });

  it('brings the places for a name from the catalogue file, in the colours of the piece', async () => {
    const file = (
      await as(admin.cookie).get('/catalog-transfer/export').expect(200)
    ).body as CatalogFile;
    const slug = `named-${curly.slug}`;
    const place = {
      id: 'name',
      kind: 'TEXT',
      label: 'A name on the stand',
      editable: true,
      placement: { origin: [0, 0, 5], normal: [0, -1, 0], up: [0, 0, 1] },
      heightMm: 5,
      maxWidthMm: 20,
      depthMm: 0.6,
      defaultText: '',
      font: 'Lalezar',
    };
    const sent = (colour: string) => ({
      ...file,
      materials: [],
      categories: [],
      optionGroups: [],
      fonts: [],
      parts: [],
      products: [
        {
          ...file.products.find((x) => x.slug === curly.slug)!,
          slug,
          slots: [{ ...place, colour }],
        },
      ],
    });
    const load = (body: object) =>
      http()
        .post('/catalog-transfer/import?mode=update')
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .attach('file', Buffer.from(JSON.stringify(body)), 'catalog.json');
    expect((await load(sent('Gold')).expect(400)).body.message).toMatch(
      /doesn't come in \("Gold"\)/,
    );
    await load(sent('Red')).expect(200);
    const p = await page(slug);
    const [slot] = p.slots!.slots;
    expect(slot).toMatchObject({ label: place.label, editable: true });
    expect(p.slots!.fonts.map((f) => f.id)).toContain(slot!.defaultFontId);
    const price = (slots: object[]) =>
      http()
        .post(`/products/${slug}/price`)
        .set(CSRF)
        .send({ options: [], slots });
    const named = { slotId: 'name', text: 'Sara' };
    const bare = Number((await price([]).expect(200)).body.unitPrice);
    const more = Number((await price([named]).expect(200)).body.unitPrice);
    expect(more).toBeGreaterThanOrEqual(bare);
    const no = await price([
      { ...named, colour: group.values['Black'] },
    ]).expect(400);
    expect(no.body.message).toMatch(/colours of the piece/);
  });

  it('prices and takes the filament changes of what was chosen, by its print profile', async () => {
    const printProfile = {
      version: 1 as const,
      layers: 10,
      right: '#808080',
      start: {},
      weights: {
        grams: { flushed: 0, change: 1, nozzle: 0 },
        hours: { flushed: 0, change: 0, nozzle: 0 },
      },
      values: {},
      pieces: [
        { hex: '#aa2222', runs: [0, 10] },
        { hex: '#b87333', runs: [0, 10] },
      ],
    };
    const model = await prisma.product.findUniqueOrThrow({
      where: { id: curly.id },
      select: { modelFileKey: true },
    });
    const save = (extra: object, id?: string) => {
      const body = style('Profiled', model.modelFileKey!, {
        family: undefined,
        grams: '40',
        colours: [
          { colour: 'Red', hex: '#aa2222', grams: '30', part: 'Hair' },
          { colour: 'Black', hex: '#b87333', grams: '10', part: 'Clothes' },
        ],
        sizes: [],
        ...extra,
      });
      return id
        ? as(admin.cookie).put(`/products/${id}`, body)
        : as(admin.cookie).post('/products', body);
    };
    const looks = [{ group: 'Look', name: 'Dark', picks: { Hair: 'Black' } }];
    await save({ printProfile: { version: 1 } }).expect(400);
    await save({ looks: [{ name: 'Nameless' }] }).expect(400);
    const saved = (await save({ printProfile, looks }).expect(201))
      .body as AdminProduct;
    const kept = async (id: string) =>
      (await prisma.product.findUniqueOrThrow({ where: { id } })).printProfile;

    // The dashboard's own form says nothing about it: a save keeps it, a copy has it too.
    await save({}, saved.id).expect(200);
    expect(await kept(saved.id)).toEqual(printProfile);
    const copy = (await save({ slug: `copy-${saved.slug}` }).expect(201))
      .body as AdminProduct;
    expect(await kept(copy.id)).toEqual(printProfile);
    expect((await page(copy.slug)).looks).toEqual(looks);
    const file = (
      await as(admin.cookie).get('/catalog-transfer/export').expect(200)
    ).body as CatalogFile;
    expect(file.products.find((x) => x.slug === saved.slug)).toMatchObject({
      printProfile,
      looks,
    });

    // Ordered all in black: the ten changes of filament are not taken from the shelf.
    const customer = await signedInAs(app, Role.CUSTOMER);
    const staff = await signedInAs(app, Role.STAFF);
    const p = await page(saved.slug);
    const order = await placeOrder(
      app,
      customer.cookie,
      studio,
      {
        size: 'wide',
        colour: 'red',
        quantity: 1,
        productId: saved.id,
        options: choose(p, { Hair: 'Black', Clothes: 'Black' }),
      },
      { paymentMethod: 'COD', delivery: false },
    );
    const line = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: order.id },
    });
    expect(Number(line.unitPrice)).toBeLessThan(Number(p.price));
    await moveOrder(app, staff.cookie, order.id, [
      'CONFIRMED',
      'IN_PRODUCTION',
    ]);
    const taken = await prisma.stockMovement.findMany({
      where: { orderItemId: line.id, kind: 'ORDER' },
      include: { stockItem: true },
    });
    expect(taken.map((m) => [m.stockItem.colour, m.grams])).toEqual([
      ['Black', -30],
    ]);

    // Another model: what the old one took says nothing about it.
    const other = (
      await http()
        .post('/uploads/product-model')
        .set(CSRF)
        .set('Cookie', admin.cookie)
        .attach('file', bambuThreeMf({ sliced: false }), 'other.3mf')
        .expect(201)
    ).body.key as string;
    await save({ modelFileKey: other }, saved.id).expect(200);
    expect(await kept(saved.id)).toBeNull();
  });

  it('prints one ordered all in one colour in that colour', async () => {
    const customer = await signedInAs(app, Role.CUSTOMER);
    const staff = await signedInAs(app, Role.STAFF);
    const p = await page(curly.slug);
    const order = await placeOrder(
      app,
      customer.cookie,
      studio,
      {
        size: 'wide',
        colour: 'red',
        quantity: 1,
        productId: curly.id,
        options: choose(p, { Version: 'White' }),
      },
      { paymentMethod: 'COD', delivery: false },
    );
    const line = await prisma.orderItem.findFirstOrThrow({
      where: { orderId: order.id },
    });
    expect(line.options).toEqual([
      { group: 'Version', value: 'White, to paint · 5 × 4 × 7 cm' },
    ]);
    await moveOrder(app, staff.cookie, order.id, [
      'CONFIRMED',
      'IN_PRODUCTION',
    ]);
    const taken = await prisma.stockMovement.findMany({
      where: { orderItemId: line.id, kind: 'ORDER' },
      include: { stockItem: true },
    });
    expect(taken.map((m) => [m.stockItem.colour, m.grams])).toEqual([
      ['White', -8],
    ]);
  });

  it('moves to another installation with its family, finishes, limit and reels', async () => {
    const file = (
      await as(admin.cookie).get('/catalog-transfer/export').expect(200)
    ).body as CatalogFile;
    const mine = file.products.find((x) => x.slug === short.slug)!;
    expect(mine).toMatchObject({
      maxColours: 2,
      family: { name: `Figure ${studio.tag}`, group: 'Boy', label: 'Short' },
    });
    expect(mine.sizes!.map((s) => [s.finish, s.finishColour ?? null])).toEqual([
      ['AS_CHOSEN', null],
      ['ONE_COLOUR', 'White'],
    ]);
    const slug = `figure-moved-${studio.tag}`;
    const reel = { material: studio.material.code, colour: 'Red' };
    const moved: CatalogFile = {
      ...file,
      materials: [],
      categories: [],
      optionGroups: [],
      fonts: [],
      parts: [],
      products: [
        {
          ...mine,
          slug,
          colours: mine.colours!.map((c) =>
            c.colour === 'Red' ? { ...c, reel } : c,
          ),
          sizes: mine.sizes!.map((s) =>
            s.finish === 'ONE_COLOUR'
              ? {
                  ...s,
                  printFile: {
                    name: 'white.gcode.3mf',
                    base64: bambuThreeMf({ sliced: true }).toString('base64'),
                  },
                }
              : s,
          ),
        },
      ],
    };
    await http()
      .post('/catalog-transfer/import')
      .set(CSRF)
      .set('Cookie', admin.cookie)
      .attach('file', Buffer.from(JSON.stringify(moved)), 'catalog.json')
      .expect(200);
    const saved = await prisma.product.findUniqueOrThrow({
      where: { slug },
      include: {
        colours: { include: { stockItem: true } },
        sizes: { orderBy: { sortOrder: 'asc' } },
      },
    });
    expect(saved).toMatchObject({ maxColours: 2, familyLabel: 'Short' });
    expect(
      saved.colours.find((c) => c.colour === 'Red')!.stockItem!.colour,
    ).toBe('Red');
    // The white version prints from its own sliced file: its grams are the file's.
    expect(saved.sizes[1]!.printFile).not.toBeNull();
    expect(Number(saved.sizes[1]!.grams)).toBe(12.5);
  });
});
