import { BadRequestException } from '@nestjs/common';
import { UnitCostCalculator } from '@forgea/pricing';
import { PRODUCT_SIZE_GROUP_ID } from '@forgea/types';
import { Prisma } from '../generated/prisma/client.js';
import { OptionKind } from '../generated/prisma/enums.js';
import {
  type ConfigurableProduct,
  partGroupId,
  ProductConfigurator,
  withExtra,
} from './product-configurator.js';

const D = (v: string | number) => new Prisma.Decimal(v);
const now = new Date();

function group(id: string, name: string, kind: OptionKind, extra = {}) {
  return {
    id,
    name,
    kind,
    maxLength: kind === OptionKind.TEXT ? 6 : null,
    textExtraPrice: D(kind === OptionKind.TEXT ? '1.00' : 0),
    sortOrder: 0,
    active: true,
    createdAt: now,
    updatedAt: now,
    ...extra,
  };
}

function value(id: string, groupId: string, label: string, extra = {}) {
  return {
    productId: 'p',
    valueId: id,
    isDefault: false,
    value: {
      id,
      groupId,
      label,
      swatchHex: null,
      gramsMultiplier: D(1),
      hoursMultiplier: D(1),
      extraPrice: D(0),
      materialId: null,
      material: null,
      stockItemId: null,
      sortOrder: 0,
      active: true,
      createdAt: now,
      updatedAt: now,
      ...extra,
    },
  };
}

/** A product offering Colour (Black default, Copper +$2, a switched-off Red), Size and Name. */
function product(): ConfigurableProduct {
  return {
    id: 'p',
    slug: 'tag',
    name: 'Tag',
    description: 'A tag',
    categoryId: null,
    category: null,
    imageKeys: [],
    modelFileKey: null,
    maxColours: null,
    family: null,
    familyGroup: null,
    familyLabel: null,
    plateOrder: null,
    grams: D(10),
    printHours: D(1),
    materialId: 'm',
    material: {
      code: 'PLA',
      name: 'PLA',
      pricePerGram: D('0.10'),
      densityGPerCm3: D('1.24'),
      gramsPerHour: D('12'),
    },
    sizeXcm: null,
    sizeYcm: null,
    sizeZcm: null,
    sizes: [],
    colours: [],
    partColourGroupId: null,
    designSlots: [],
    light: null,
    lightFilaments: [],
    textShapes: [],
    textLogoIds: [],
    textOwnLogo: false,
    textSample: null,
    partColourGroup: null,
    slicedFile: false,
    printFiles: [],
    extraCosts: [],
    components: [],
    printed: true,
    printParts: [],
    priceLinesOff: [],
    profitKind: null,
    profitValue: null,
    priceOverride: null,
    textStyle: null,
    textMaxChars: null,
    textHeightMm: null,
    textDepthMm: null,
    textBaseMm: null,
    textMaxWidthMm: null,
    textColourGroupId: null,
    textColourGroup: null,
    textExtraColourPrice: D(0),
    textSizesMm: [],
    textDefaultColourId: null,
    textDefaultBaseId: null,
    textDefaultAccentId: null,
    textDecor: null,
    isCustom: false,
    designer: null,
    active: true,
    studioOnly: false,
    likeness: false,
    printProfile: null,
    looks: null,
    createdAt: now,
    updatedAt: now,
    optionGroups: [
      {
        productId: 'p',
        groupId: 'colour',
        required: true,
        sortOrder: 0,
        group: group('colour', 'Colour', OptionKind.CHOICE),
      },
      {
        productId: 'p',
        groupId: 'size',
        required: true,
        sortOrder: 1,
        group: group('size', 'Size', OptionKind.CHOICE),
      },
      {
        productId: 'p',
        groupId: 'name',
        required: false,
        sortOrder: 2,
        group: group('name', 'Name', OptionKind.TEXT),
      },
      {
        productId: 'p',
        groupId: 'finish',
        required: true,
        sortOrder: 3,
        group: group('finish', 'Finish', OptionKind.CHOICE, { active: false }),
      },
    ],
    optionValues: [
      { ...value('black', 'colour', 'Black'), isDefault: true },
      value('copper', 'colour', 'Copper', { extraPrice: D(2) }),
      value('red', 'colour', 'Red', { active: false }),
      value('small', 'size', 'Small'),
      value('large', 'size', 'Large', { gramsMultiplier: D(2) }),
      value('matte', 'finish', 'Matte'),
    ],
  } as ConfigurableProduct;
}

const configurator = new ProductConfigurator();
const fails = (selections: object[], message: string) =>
  expect(() => configurator.configure(product(), selections as never)).toThrow(
    new BadRequestException(message),
  );

describe('ProductConfigurator', () => {
  it('offers active groups and values only, with defaults, and no price rules', () => {
    const offered = configurator.offered(product());
    expect(offered.map((o) => o.name)).toEqual(['Colour', 'Size', 'Name']);
    expect(offered[0]).toEqual({
      groupId: 'colour',
      name: 'Colour',
      kind: OptionKind.CHOICE,
      required: true,
      maxLength: null,
      choices: [
        { id: 'black', label: 'Black', swatchHex: null },
        { id: 'copper', label: 'Copper', swatchHex: null },
      ],
      defaultValueId: 'black',
    });
  });

  it('fills in defaults and skips optional options left empty', () => {
    const c = configurator.configure(product(), [
      { groupId: 'size', valueId: 'small' },
    ]);
    expect(c.chosen).toEqual([
      { group: 'Colour', value: 'Black' },
      { group: 'Size', value: 'Small' },
    ]);
  });

  it('gives the same line key whatever order the choices come in', () => {
    const a = configurator.configure(product(), [
      { groupId: 'size', valueId: 'large' },
      { groupId: 'name', text: ' Rana ' },
    ]);
    const b = configurator.configure(product(), [
      { groupId: 'name', text: 'Rana' },
      { groupId: 'size', valueId: 'large' },
    ]);
    expect(a.configKey).toBe(b.configKey);
    expect(a.chosen.at(-1)).toEqual({ group: 'Name', value: 'Rana' });
  });

  it.each([
    [[{ groupId: 'colour', valueId: 'black' }], 'Choose a Size'],
    [[{ groupId: 'size', valueId: 'medium' }], 'This Size is not available'],
    [
      [
        { groupId: 'size', valueId: 'small' },
        { groupId: 'colour', valueId: 'red' },
      ],
      'This Colour is not available',
    ],
    [[{ groupId: 'size', text: 'big' }], 'Choose a Size from the list'],
    [
      [
        { groupId: 'size', valueId: 'small' },
        { groupId: 'name', valueId: 'small' },
      ],
      'Type the Name',
    ],
    [
      [
        { groupId: 'size', valueId: 'small' },
        { groupId: 'name', text: 'Too long' },
      ],
      'Name: at most 6 characters',
    ],
    [
      [{ groupId: 'finish', valueId: 'matte' }],
      'One of these options is not available',
    ],
    [
      [
        { groupId: 'size', valueId: 'small' },
        { groupId: 'size', valueId: 'large' },
      ],
      'One of these options is not available',
    ],
  ])('refuses %j', (selections, message) => fails(selections, message));

  it('requires a text option when the product says so', () => {
    const p = product();
    p.optionGroups[2]!.required = true;
    expect(() =>
      configurator.configure(p, [{ groupId: 'size', valueId: 'small' }]),
    ).toThrow(new BadRequestException('Enter the Name'));
  });

  it('quotes the shop price from the defaults, the first choice and a one-letter text', () => {
    const p = product();
    p.optionGroups[2]!.required = true;
    expect(configurator.starting(p).chosen).toEqual([
      { group: 'Colour', value: 'Black' },
      { group: 'Size', value: 'Small' },
      { group: 'Name', value: 'A' },
    ]);
  });

  it('shows the model in the default colour, else the first one with a swatch', () => {
    const p = product();
    expect(configurator.previewColor(p)).toBeNull();
    p.optionValues[1]!.value.swatchHex = '#b87333';
    expect(configurator.previewColor(p)).toBe('#b87333');
    p.optionValues[0]!.value.swatchHex = '#1c1c1c';
    expect(configurator.previewColor(p)).toBe('#1c1c1c');
  });

  it('prices with every rule: multipliers, add-ons and the text price', () => {
    const calculator = new UnitCostCalculator({
      machineRatePerHour: 0,
      purgeWastePercent: 0,
      failureAllowancePercent: 0,
      laborCostPerUnit: 0,
      packagingCostPerUnit: 0,
      profit: { kind: 'PERCENT', value: 0 },
    });
    const c = configurator.configure(product(), [
      { groupId: 'colour', valueId: 'copper' },
      { groupId: 'size', valueId: 'large' },
      { groupId: 'name', text: 'Rana' },
    ]);
    // 10 g × 2 × $0.10 = $2.00, + $2 copper + $1 text = $5.00
    expect(configurator.unitPrice(calculator, product(), c)).toBe('5.00');
  });

  describe('real sizes', () => {
    const calculator = new UnitCostCalculator({
      machineRatePerHour: 0,
      purgeWastePercent: 0,
      failureAllowancePercent: 0,
      laborCostPerUnit: 0,
      packagingCostPerUnit: 0,
      profit: { kind: 'PERCENT', value: 0 },
    });
    const size = (
      id: string,
      label: string,
      grams: number,
      isDefault = false,
    ) => ({
      id,
      productId: 'p',
      label,
      sizeXcm: D('10.0'),
      sizeYcm: D('8.0'),
      sizeZcm: D(grams / 10),
      grams: D(grams),
      printHours: D(1),
      isDefault,
      sortOrder: 0,
      materialId: null,
      material: null,
      printFile: null,
      finish: null,
      finishColour: null,
      colours: [],
    });
    // Real sizes replace the old shared Size option on this product.
    const sized = (): ConfigurableProduct => ({
      ...product(),
      optionGroups: product().optionGroups.filter((g) => g.groupId !== 'size'),
      sizes: [size('s', 'Small', 10), size('l', 'Large', 40, true)],
    });

    it('offers them first, by their measurements only (names stay in the dashboard)', () => {
      const [first] = configurator.offered(sized());
      expect(first).toMatchObject({
        name: 'Size',
        kind: 'SIZE',
        required: true,
        defaultValueId: 'l',
        choices: [
          { id: 's', label: '10 × 8 × 1 cm' },
          { id: 'l', label: '10 × 8 × 4 cm' },
        ],
      });
    });

    it('prices with the grams of the chosen size; the order keeps its name and measurements', () => {
      const c = configurator.configure(sized(), [
        { groupId: PRODUCT_SIZE_GROUP_ID, valueId: 's' },
      ]);
      expect(c.chosen).toContainEqual({
        group: 'Size',
        value: '10 × 8 × 1 cm',
      });
      // 10 g × $0.10 = $1.00 (the default black adds nothing)
      expect(configurator.unitPrice(calculator, sized(), c)).toBe('1.00');
      // The default size, Large: 40 g × $0.10 = $4.00
      expect(
        configurator.unitPrice(
          calculator,
          sized(),
          configurator.starting(sized()),
        ),
      ).toBe('4.00');
    });

    it('refuses a size the product does not have', () => {
      expect(() =>
        configurator.configure(sized(), [
          { groupId: PRODUCT_SIZE_GROUP_ID, valueId: 'x' },
        ]),
      ).toThrow(BadRequestException);
    });
  });

  describe('parts customers recolour (a 3MF product)', () => {
    const calculator = new UnitCostCalculator({
      machineRatePerHour: 0,
      purgeWastePercent: 0,
      failureAllowancePercent: 0,
      laborCostPerUnit: 0,
      packagingCostPerUnit: 0,
      profit: { kind: 'PERCENT', value: 0 },
    });
    const swatch = (id: string, label: string, hex: string, extra = {}) => ({
      ...value(id, 'parts', label, { swatchHex: hex, ...extra }).value,
    });
    const colour = (
      c: string,
      hex: string,
      grams: number,
      part: string | null,
    ) => ({
      id: `${c}-row`,
      productId: 'p',
      colour: c,
      hex,
      grams: D(grams),
      part,
      startsAs: null,
      choices: [],
      shownOption: null as string | null,
      shownValues: [] as string[],
      stockItemId: null,
      stockItem: null,
      sortOrder: 0,
    });
    const parted = (): ConfigurableProduct => ({
      ...product(),
      optionGroups: [],
      optionValues: [],
      colours: [
        colour('White', '#ffffff', 6, 'Body'),
        colour('Black', '#000000', 3, 'Ears'),
        colour('Grey', '#808080', 1, null),
      ],
      partColourGroupId: 'parts',
      partColourGroup: {
        ...group('parts', 'Filament colours', OptionKind.CHOICE),
        values: [
          swatch('white', 'White', '#f5f5f5'),
          swatch('black', 'Black', '#1c1c1c'),
          swatch('copper', 'Copper silk', '#b87333', { extraPrice: D(2) }),
        ],
      },
    });
    const body = partGroupId('p', '#FFFFFF');

    it('offers each named part, starting in its own colour, keyed by its file colour', () => {
      const offered = configurator.offered(parted());
      expect(
        offered.map((o) => [o.name, o.defaultValueId, o.recolours]),
      ).toEqual([
        ['Body', 'white', '#ffffff'],
        ['Ears', 'black', '#000000'],
      ]);
      expect(offered[0]!.groupId).toBe(body);
      expect(body).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      // A part's swatches never paint the model: it shows in its file's colours.
      expect(configurator.previewColor(parted())).toBeNull();
    });

    it("prices each part's colour with that colour's own add-on and records it by part", () => {
      const c = configurator.configure(parted(), [
        { groupId: body, valueId: 'copper' },
      ]);
      expect(c.chosen).toEqual([
        { group: 'Body', value: 'Copper silk' },
        { group: 'Ears', value: 'Black' },
      ]);
      // 10 g × $0.10 = $1.00, + $2 copper silk
      expect(configurator.unitPrice(calculator, parted(), c)).toBe('3.00');
      expect(
        configurator.unitPrice(
          calculator,
          parted(),
          configurator.starting(parted()),
        ),
      ).toBe('1.00');
    });

    /** Body and ears share all ten layers: a gram a change. */
    const profiled = {
      printProfile: {
        version: 1,
        layers: 10,
        right: '#808080',
        start: {},
        weights: {
          grams: { flushed: 0, change: 1, nozzle: 0 },
          hours: { flushed: 0, change: 0, nozzle: 0 },
        },
        values: {},
        pieces: [
          { hex: '#ffffff', runs: [0, 10] },
          { hex: '#000000', runs: [0, 10] },
        ],
      },
    };

    it('prices the filament changes of the colours chosen, by its print profile', () => {
      const p: ConfigurableProduct = { ...parted(), ...profiled };
      // As it starts: its own grams.
      const start = configurator.starting(p);
      expect(configurator.unitPrice(calculator, p, start)).toBe('1.00');
      // Both in black: ten changes less, but never under a tenth of the print.
      const plain = configurator.configure(p, [
        { groupId: body, valueId: 'black' },
      ]);
      expect(plain.extra).toEqual({ grams: '-9.000', printHours: '0.000' });
      expect(configurator.unitPrice(calculator, p, plain)).toBe('0.10');
      // A slot's grams come on top of it.
      expect(withExtra(plain, { grams: '2', printHours: '1' }).extra).toEqual({
        grams: '-7',
        printHours: '1',
      });
    });

    describe('a name on it', () => {
      const name = (id: string) => ({
        grams: '0.5',
        printHours: '0.1',
        reaches: [{ id, heights: [0.4, 0.75] as [number, number] }],
      });

      it('takes its plastic and the filament changes in its layers', () => {
        const p: ConfigurableProduct = { ...parted(), ...profiled };
        const all = configurator.configure(p, [
          { groupId: body, valueId: 'black' },
        ]);
        const without = Number(all.extra!.grams);
        // In the piece's own colour: its plastic only.
        const same = configurator.withSlots(p, all, name('black'));
        expect(Number(same.extra!.grams)).toBeCloseTo(without + 0.5);
        const copper = configurator.withSlots(p, all, name('copper'));
        expect(Number(copper.extra!.grams)).toBeGreaterThan(without + 3);
        expect(configurator.withSlots(p, all, null)).toEqual(all);
      });

      it('keeps to the colours of a piece that takes only so many', () => {
        const p: ConfigurableProduct = { ...parted(), maxColours: 3 };
        const all = configurator.starting(p);
        expect(() => configurator.withSlots(p, all, name('copper'))).toThrow(
          /colours of the piece/,
        );
        expect(() =>
          configurator.withSlots(p, all, name('black')),
        ).not.toThrow();
      });
    });

    it('has a colour for a part only with the choices that show it', () => {
      const p: ConfigurableProduct = {
        ...parted(),
        optionGroups: [
          {
            productId: 'p',
            groupId: 'hat',
            required: true,
            sortOrder: 0,
            group: group('hat', 'Hair style', OptionKind.CHOICE),
          },
        ],
        optionValues: [
          { ...value('short', 'hat', 'Short'), isDefault: true },
          value('beanie', 'hat', 'Beanie'),
        ],
        maxColours: 3,
      };
      p.colours[1] = {
        ...p.colours[1]!,
        shownOption: 'Hair style',
        shownValues: ['Beanie'],
      };
      const ears = configurator.offered(p).find((o) => o.name === 'Ears')!;
      expect(ears.shownFor).toEqual({ groupId: 'hat', valueIds: ['beanie'] });
      // Not there: not recorded, not priced, not counted against the print's colours.
      const short = configurator.configure(p, [
        { groupId: ears.groupId, valueId: 'copper' },
      ]);
      expect(short.chosen.map((c) => c.group)).toEqual(['Hair style', 'Body']);
      const beanie = configurator.configure(p, [
        { groupId: 'hat', valueId: 'beanie' },
        { groupId: ears.groupId, valueId: 'copper' },
      ]);
      expect(beanie.chosen).toContainEqual({
        group: 'Ears',
        value: 'Copper silk',
      });
    });

    it('refuses a colour outside the part colours', () => {
      expect(() =>
        configurator.configure(parted(), [{ groupId: body, valueId: 'red' }]),
      ).toThrow(
        new BadRequestException('This colour is not available for the Body'),
      );
    });

    it("costs each colour at its own filament's price", () => {
      const p = parted();
      // The body's 6 g from a reel bought at $0.20 a gram; the rest at the material's $0.10.
      p.colours[0] = {
        ...p.colours[0]!,
        stockItemId: 'reel',
        stockItem: {
          pricePerGram: D('0.20'),
          material: { pricePerGram: D('0.10') },
        },
      };
      // 6 × 0.20 + 4 × 0.10 = $1.60 for its 10 g.
      expect(
        configurator.unitPrice(calculator, p, configurator.starting(p)),
      ).toBe('1.60');
      // A filament without a price of its own costs what its material costs.
      p.colours[0]!.stockItem = {
        pricePerGram: null,
        material: { pricePerGram: D('0.30') },
      };
      expect(
        configurator.unitPrice(calculator, p, configurator.starting(p)),
      ).toBe('2.20');
    });

    describe('within the colours one print takes', () => {
      const ears = partGroupId('p', '#000000');
      const choose = (max: number | null, bodyIs: string, earsAre: string) =>
        configurator.configure({ ...parted(), maxColours: max }, [
          { groupId: body, valueId: bodyIs },
          { groupId: ears, valueId: earsAre },
        ]);

      it('counts the colours that never change', () => {
        expect(() => choose(2, 'white', 'black')).toThrow(
          'One print takes up to 2 colours',
        );
        expect(choose(2, 'white', 'white').chosen).toHaveLength(2);
        expect(choose(3, 'copper', 'black').chosen).toHaveLength(2);
        expect(choose(null, 'copper', 'black').chosen).toHaveLength(2);
      });

      it('counts one that never changes once with a part in the same colour', () => {
        const p = { ...parted(), maxColours: 2 };
        p.colours[2] = colour('White', '#808080', 1, null);
        expect(configurator.colouring(p)).toEqual({
          file: ['#ffffff', '#000000', '#808080'],
          fixed: ['white'],
          max: 2,
        });
        expect(
          configurator.configure(p, [{ groupId: body, valueId: 'white' }])
            .chosen,
        ).toHaveLength(2);
      });
    });

    describe('with finishes', () => {
      const finish = (
        id: string,
        label: string,
        kind: 'AS_CHOSEN' | 'ONE_COLOUR',
        finishColour: string | null,
        grams: number,
      ) => ({
        id,
        productId: 'p',
        label,
        sizeXcm: D(6),
        sizeYcm: D(5),
        sizeZcm: D(8),
        grams: D(grams),
        printHours: D(1),
        isDefault: kind === 'AS_CHOSEN',
        sortOrder: 0,
        materialId: null,
        material: null,
        printFile: null,
        finish: kind,
        finishColour,
        colours: [],
      });
      const finished = (): ConfigurableProduct => ({
        ...parted(),
        sizes: [
          finish('colour', 'Colour', 'AS_CHOSEN', null, 10),
          finish('plain', 'White, to paint', 'ONE_COLOUR', 'White', 4),
        ],
      });

      it('offers them by name, one in one colour saying which', () => {
        expect(configurator.offered(finished())[0]).toMatchObject({
          name: 'Version',
          defaultValueId: 'colour',
          choices: [
            { id: 'colour', label: 'Colour · 6 × 5 × 8 cm' },
            {
              id: 'plain',
              label: 'White, to paint · 6 × 5 × 8 cm',
              allIn: 'white',
            },
          ],
        });
      });

      it('leaves the one in one colour its own sliced numbers', () => {
        const p = { ...finished(), ...profiled };
        const plain = configurator.configure(p, [
          { groupId: PRODUCT_SIZE_GROUP_ID, valueId: 'plain' },
        ]);
        expect(plain.extra).toBeUndefined();
        expect(configurator.unitPrice(calculator, p, plain)).toBe('0.40');
      });

      it('takes no part colours for the one in one colour', () => {
        const plain = configurator.configure(finished(), [
          { groupId: PRODUCT_SIZE_GROUP_ID, valueId: 'plain' },
          { groupId: body, valueId: 'copper' },
        ]);
        expect(plain.chosen).toEqual([
          { group: 'Version', value: 'White, to paint · 6 × 5 × 8 cm' },
        ]);
        expect(plain.selections).toHaveLength(1);
      });

      it('leaves out a finish whose colour is switched off', () => {
        const p = finished();
        p.partColourGroup!.values = p.partColourGroup!.values.filter(
          (v) => v.label !== 'White',
        );
        expect(configurator.offered(p)[0]!.choices.map((c) => c.id)).toEqual([
          'colour',
        ]);
      });
    });

    it('offers no parts once the colour group is switched off', () => {
      const p = parted();
      p.partColourGroup!.active = false;
      expect(configurator.offered(p)).toEqual([]);
    });
  });
});
