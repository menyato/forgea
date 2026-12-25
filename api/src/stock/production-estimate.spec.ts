import { UnitCostCalculator } from '@forgea/pricing';
import {
  type Catalog,
  estimateItem,
  sizeLabel,
  valueKey,
} from './production-estimate.js';

// Round numbers: $1/h, 10% waste, 10% failures, $0.50 labour, $0.50 packaging, ×2.
const calculator = new UnitCostCalculator({
  machineRatePerHour: '1',
  purgeWastePercent: '10',
  failureAllowancePercent: '10',
  laborCostPerUnit: '0.5',
  packagingCostPerUnit: '0.5',
  profit: { kind: 'PERCENT', value: '100' },
});

const catalog: Catalog = {
  products: new Map([
    [
      'vase',
      {
        id: 'vase',
        name: 'Vase',
        category: 'Home',
        grams: '100',
        printHours: '5',
        materialId: 'pla',
        slicedFile: false,
        extraCost: '0.00',
        priceLinesOff: [],
        colours: [],
        partColourGroup: null,
        sizes: [
          {
            label: '10 × 10 × 10 cm',
            grams: '100',
            printHours: '5',
            isDefault: true,
          },
          {
            label: '20 × 10 × 5 cm',
            grams: '200',
            printHours: '8',
            isDefault: false,
          },
        ],
      },
    ],
    [
      'stand',
      {
        id: 'stand',
        name: 'Stand',
        category: null,
        grams: '50',
        printHours: '0',
        materialId: 'pla',
        slicedFile: false,
        extraCost: '0.00',
        priceLinesOff: [],
        colours: [],
        partColourGroup: null,
        sizes: [],
      },
    ],
  ]),
  values: new Map([
    [
      valueKey('Colour', 'Red'),
      {
        gramsMultiplier: '1',
        hoursMultiplier: '1',
        materialId: null,
        swatchHex: '#ff0000',
        filament: null,
      },
    ],
    [
      valueKey('Finish', 'PETG'),
      {
        gramsMultiplier: '1.5',
        hoursMultiplier: '1',
        materialId: 'petg',
        swatchHex: null,
        filament: null,
      },
    ],
  ]),
  pricePerGram: new Map([
    ['pla', '0.05'],
    ['petg', '0.1'],
  ]),
};

describe('estimateItem', () => {
  it('uses the chosen size’s grams and hours, and the colour from the swatched value', () => {
    // 200 × 0.05 = 10 + 8 h = 18; +20% = 21.60; + 1 = 22.60
    expect(
      estimateItem(catalog, calculator, 'vase', [
        { group: 'Size', value: '20 × 10 × 5 cm' },
        { group: 'Colour', value: 'Red' },
      ]),
    ).toEqual({
      unitCost: '22.60',
      gramsPerUnit: '200',
      hoursPerUnit: '8',
      materialId: 'pla',
      colour: 'Red',
    });
  });

  it('falls back to the default size, and switches material with its price', () => {
    // 150 g PETG × 0.10 = 15 + 5 h = 20; +20% = 24; + 1 = 25
    expect(
      estimateItem(catalog, calculator, 'vase', [
        { group: 'Finish', value: 'PETG' },
        { group: 'Engraving', value: 'Rana' },
      ]),
    ).toEqual({
      unitCost: '25.00',
      gramsPerUnit: '150',
      hoursPerUnit: '5',
      materialId: 'petg',
      colour: '',
    });
  });

  it('takes what the colours chosen take, by the product’s print profile', () => {
    const vase = catalog.products.get('vase')!;
    const row = (colour: string, hex: string, part: string) => ({
      colour,
      hex,
      part,
      grams: '50',
      filament: null,
    });
    const value = (swatchHex: string) => ({
      gramsMultiplier: '1',
      hoursMultiplier: '1',
      materialId: null,
      swatchHex,
      filament: null,
    });
    const profiled: Catalog = {
      ...catalog,
      products: new Map([
        [
          'vase',
          {
            ...vase,
            sizes: [],
            partColourGroup: 'Parts',
            colours: [
              row('White', '#ffffff', 'Body'),
              row('Black', '#000000', 'Foot'),
            ],
            printProfile: {
              version: 1,
              layers: 10,
              right: '#808080',
              start: {},
              weights: {
                grams: { flushed: 0, change: 1, nozzle: 0 },
                hours: { flushed: 0, change: 0.1, nozzle: 0 },
              },
              values: {},
              pieces: [
                { hex: '#ffffff', runs: [0, 10] },
                { hex: '#000000', runs: [0, 10] },
              ],
            },
          },
        ],
      ]),
      values: new Map([
        [valueKey('Parts', 'White'), value('#f5f5f5')],
        [valueKey('Parts', 'Black'), value('#1c1c1c')],
      ]),
    };
    const takes = (Body: string) =>
      estimateItem(profiled, calculator, 'vase', [
        { group: 'Body', value: Body },
        { group: 'Foot', value: 'Black' },
      ]);
    expect(takes('White')).toMatchObject({
      gramsPerUnit: '100',
      hoursPerUnit: '5',
    });
    // One colour: its ten changes of filament less.
    expect(takes('Black')).toMatchObject({
      gramsPerUnit: '90',
      hoursPerUnit: '4',
      colours: [{ colour: 'Black', gramsPerUnit: '90.00' }],
    });
  });

  it('uses the product’s own grams without sizes', () => {
    expect(estimateItem(catalog, calculator, 'stand', [])).toMatchObject({
      unitCost: '4.00',
      gramsPerUnit: '50',
    });
  });

  it('has no estimate without a catalog product or a priced material', () => {
    expect(estimateItem(catalog, calculator, null, [])).toBeNull();
    expect(estimateItem(catalog, calculator, 'gone', [])).toBeNull();
    const unpriced: Catalog = { ...catalog, pricePerGram: new Map() };
    expect(estimateItem(unpriced, calculator, 'stand', [])).toBeNull();
    const broken: Catalog = {
      ...catalog,
      products: new Map([
        ['zero', { ...catalog.products.get('stand')!, grams: '-1' }],
      ]),
    };
    expect(estimateItem(broken, calculator, 'zero', [])).toBeNull();
  });

  it('takes a recoloured part from the colour the order chose, merging parts of one colour', () => {
    const panda: Catalog = {
      ...catalog,
      products: new Map([
        [
          'panda',
          {
            ...catalog.products.get('stand')!,
            colours: [
              { colour: 'White', grams: '30', part: 'Body', filament: null },
              { colour: 'Black', grams: '15', part: 'Ears', filament: null },
              { colour: 'Grey', grams: '5', part: null, filament: null },
            ],
          },
        ],
      ]),
      // A shop option named like a part changes nothing: the part's choice isn't an option.
      values: new Map([
        ...catalog.values,
        [
          valueKey('Body', 'Black'),
          {
            gramsMultiplier: '3',
            hoursMultiplier: '1',
            materialId: null,
            swatchHex: '#000000',
            filament: null,
          },
        ],
      ]),
    };
    const e = estimateItem(panda, calculator, 'panda', [
      { group: 'Body', value: 'Black' },
      { group: 'Ears', value: 'Black' },
    ]);
    expect(e?.gramsPerUnit).toBe('50');
    expect(e?.colours).toEqual([
      { colour: 'Black', gramsPerUnit: '45.00' },
      { colour: 'Grey', gramsPerUnit: '5.00' },
    ]);
    // Nothing chosen (an older order): each part in the colour it starts in.
    expect(estimateItem(panda, calculator, 'panda', [])?.colours).toEqual([
      { colour: 'White', gramsPerUnit: '30.00' },
      { colour: 'Black', gramsPerUnit: '15.00' },
      { colour: 'Grey', gramsPerUnit: '5.00' },
    ]);
  });

  it('takes a colour from the filament assigned to it, at its own price and material', () => {
    const vase: Catalog = {
      ...catalog,
      products: new Map([
        [
          'vase2',
          {
            ...catalog.products.get('stand')!,
            colours: [
              {
                colour: 'Black',
                grams: '45',
                part: 'Colour',
                filament: {
                  materialId: 'pla',
                  colour: 'Elegoo PLA Matte (Black)',
                  pricePerGram: '0.017',
                },
              },
              {
                colour: 'Black',
                grams: '5',
                part: null,
                filament: {
                  materialId: 'petg',
                  colour: 'Elegoo Rapid PETG (Black)',
                  pricePerGram: '0.02',
                },
              },
            ],
          },
        ],
      ]),
    };
    const e = estimateItem(vase, calculator, 'vase2', []);
    // Each from its own reel; the supports' PETG from the PETG shelf.
    expect(e?.colours).toEqual([
      {
        colour: 'Elegoo PLA Matte (Black)',
        materialId: 'pla',
        gramsPerUnit: '45.00',
      },
      {
        colour: 'Elegoo Rapid PETG (Black)',
        materialId: 'petg',
        gramsPerUnit: '5.00',
      },
    ]);
    // 45 × 0.017 + 5 × 0.02 = 0.865; +20% = 1.038; + 1 = 2.04 (the stand has no hours).
    expect(e?.unitCost).toBe('2.04');
    // The customer's own colour for the part: the product's material, in that colour.
    const red = estimateItem(vase, calculator, 'vase2', [
      { group: 'Colour', value: 'Red' },
    ]);
    expect(red?.colours?.[0]).toEqual({ colour: 'Red', gramsPerUnit: '45.00' });
    // A colour the owner linked to a reel: the customer's choice comes off that reel.
    const linked: Catalog = {
      ...vase,
      products: new Map([
        [
          'vase2',
          { ...vase.products.get('vase2')!, partColourGroup: 'Shop colours' },
        ],
      ]),
      values: new Map([
        ...vase.values,
        [
          valueKey('Shop colours', 'Pink'),
          {
            gramsMultiplier: '1',
            hoursMultiplier: '1',
            materialId: null,
            swatchHex: '#e8afcf',
            filament: {
              materialId: 'pla',
              colour: 'eSUN HS PLA+ (Magenta)',
              pricePerGram: '0.02',
            },
          },
        ],
      ]),
    };
    const pink = estimateItem(linked, calculator, 'vase2', [
      { group: 'Colour', value: 'Pink' },
    ]);
    expect(pink?.colours?.[0]).toEqual({
      colour: 'eSUN HS PLA+ (Magenta)',
      materialId: 'pla',
      gramsPerUnit: '45.00',
    });
  });

  it('labels sizes the way orders store them', () => {
    expect(sizeLabel({ sizeXcm: '18', sizeYcm: '12.5', sizeZcm: '9' })).toBe(
      '18 × 12.5 × 9 cm',
    );
  });
});
