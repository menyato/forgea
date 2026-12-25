import {
  averagePricePerGram,
  configuredUnitCost,
  type OptionEffect,
  PricingError,
  type UnitCostCalculator,
} from '@forgea/pricing';
import {
  type ChosenOption,
  formatSizeCm,
  type PriceLine,
  type ProductPart,
  type SizeFinish,
} from '@forgea/types';
import { printedExtra } from '../products/printed-extra.js';

/** What the catalog says about a product, today. */
export interface CatalogProduct {
  id: string;
  name: string;
  category: string | null;
  grams: string;
  printHours: string;
  materialId: string;
  /** Grams and time are its sliced 3MF's own: no purge waste on top. */
  slicedFile: boolean;
  /** Its extra parts (a key ring, a lamp's wiring), USD per piece. */
  extraCost: string;
  /** The other products it is made of (their cost is in `extraCost`): printed with it. */
  components?: { productId: string; quantity: string }[];
  /** The prints it is made in (empty: one). */
  printParts?: ProductPart[];
  /** The shop's price lines it leaves out (no packaging…): not part of its cost either. */
  priceLinesOff: PriceLine[];
  /**
   * Multi-colour (from its 3MF): grams per colour at its own size; empty = one colour. A named
   * part prints in the colour the order chose for it ("Body: Copper"), else in `colour`.
   */
  colours: {
    colour: string;
    grams: string;
    part: string | null;
    /** The file's colour (a print's grams are by it). */
    hex?: string;
    /**
     * The filament on the shelf it is printed from: its material, its name there and what a
     * gram of it costs. Null = the product's material in the colour named.
     */
    filament: Filament | null;
  }[];
  /** What it takes in every shape and colour (PrintProfile); none: the options' multipliers. */
  printProfile?: unknown;
  /** The option group its parts are recoloured from (the choices' filaments are there). */
  partColourGroup: string | null;
  /** Measurements as the order stores them ("18 × 12 × 9 cm"), in the product's order. */
  sizes: {
    label: string;
    grams: string;
    printHours: string;
    isDefault: boolean;
    /** A finish printed all in one colour (a choice of the part colours): every colour is it. */
    allIn?: string | null;
    /**
     * A variant (its own material or sliced file): what it prints in, each colour from its
     * reel. Its grams are its slicer's when it has its own file.
     */
    variant?: {
      materialId: string | null;
      sliced: boolean;
      colours: { colour: string; grams: string; filament: Filament | null }[];
    };
  }[];
}

/** A choice from an option group ("Colour" → "Copper"), with its price rule. */
interface CatalogValue {
  gramsMultiplier: string;
  hoursMultiplier: string;
  materialId: string | null;
  /** Values with a swatch are colours: the filament's colour. */
  swatchHex: string | null;
  /** The filament on the shelf this colour is printed from, when the owner linked one. */
  filament: Filament | null;
}

/** A filament on the shelf: its material, its name there and what a gram of it costs. */
export interface Filament {
  materialId: string;
  colour: string;
  pricePerGram: string;
}

export interface Catalog {
  products: ReadonlyMap<string, CatalogProduct>;
  /** By `valueKey(group, value)`. */
  values: ReadonlyMap<string, CatalogValue>;
  pricePerGram: ReadonlyMap<string, string>;
}

/** What one unit of an order line takes to make. */
export interface ItemEstimate {
  /** Cost before markup, USD, estimated with today's pricing settings. */
  unitCost: string;
  gramsPerUnit: string;
  /** Print time for one piece (hours): the print jobs' estimate. */
  hoursPerUnit: string;
  materialId: string;
  /** The chosen colour (a value with a swatch); "" when none. */
  colour: string;
  /**
   * A multi-colour piece (personalised text, a 3MF product): the grams each colour takes, and
   * its material when the colour is printed from a filament of another one (PETG supports).
   */
  colours?: { colour: string; gramsPerUnit: string; materialId?: string }[];
}

export const valueKey = (group: string, value: string) =>
  `${group}\u0000${value}`;

/**
 * A product's sizes as orders store them: by measurements; a variant (its own material or
 * sliced file) or a finish by its name, then its measurements (`ProductConfigurator` shows
 * them so).
 */
export const sizeLabel = (s: {
  label?: string;
  materialId?: string | null;
  printFile?: unknown;
  finish?: SizeFinish | null;
  sizeXcm: { toString(): string };
  sizeYcm: { toString(): string };
  sizeZcm: { toString(): string };
}) => {
  const measured = formatSizeCm({
    x: s.sizeXcm.toString(),
    y: s.sizeYcm.toString(),
    z: s.sizeZcm.toString(),
  });
  const named =
    !!s.finish ||
    (s.materialId !== undefined && s.materialId !== null) ||
    (s.printFile !== undefined && s.printFile !== null);
  return named && s.label ? `${s.label} · ${measured}` : measured;
};

/**
 * An order line's production cost and filament, from the options it was bought with (stored by
 * name) and the catalog as it is today: the chosen size's grams and hours (or the product's),
 * each option's multipliers and material, then the pricing engine's cost before markup. Null
 * when the line can't be estimated (no catalog product, or a product that can't be priced).
 * `printedFrom`: the reel a product with no colours of its own was printed from (a studio
 * print), its grams at that reel's price.
 */
export function estimateItem(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  productId: string | null,
  options: readonly ChosenOption[],
  printedFrom?: Filament,
): ItemEstimate | null {
  const own = estimateOwn(catalog, calculator, productId, options, printedFrom);
  const components =
    (productId && catalog.products.get(productId)?.components) || [];
  return own && components.length > 0
    ? withComponents(catalog, calculator, own, components, options)
    : own;
}

/** The grams, hours and colours of the products a piece is made of, added to its own. */
function withComponents(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  own: ItemEstimate,
  components: readonly { productId: string; quantity: string }[],
  options: readonly ChosenOption[],
): ItemEstimate {
  const parts = [
    { e: own, times: 1 },
    ...components.flatMap((c) => {
      const e = estimateOwn(catalog, calculator, c.productId, options);
      return e ? [{ e, times: Number(c.quantity) }] : [];
    }),
  ].filter((p) => Number(p.e.gramsPerUnit) > 0);
  const main = parts[0];
  if (!main) return own;
  const reels = new Map<
    string,
    { colour: string; materialId: string; grams: number }
  >();
  for (const { e, times } of parts)
    for (const c of e.colours ?? [
      { colour: e.colour, gramsPerUnit: e.gramsPerUnit },
    ]) {
      const materialId =
        ('materialId' in c ? c.materialId : undefined) ?? e.materialId;
      const key = `${materialId}\u0000${c.colour}`;
      const reel = reels.get(key) ?? { colour: c.colour, materialId, grams: 0 };
      reel.grams += Number(c.gramsPerUnit) * times;
      reels.set(key, reel);
    }
  const total = (of: (e: ItemEstimate) => string) =>
    parts.reduce((n, p) => n + Number(of(p.e)) * p.times, 0).toFixed(2);
  const colours = [...reels.values()].map((r) => ({
    colour: r.colour,
    materialId: r.materialId,
    gramsPerUnit: r.grams.toFixed(2),
  }));
  return {
    unitCost: own.unitCost,
    gramsPerUnit: total((e) => e.gramsPerUnit),
    hoursPerUnit: total((e) => e.hoursPerUnit),
    materialId: main.e.materialId,
    colour: colours[0]!.colour,
    ...(colours.length > 1 ? { colours } : {}),
  };
}

/** A line's own light panel as an estimate reads it: its reels loaded (OrderedLight). */
export interface LinePanel {
  panelId: string;
  grams: string;
  printHours: string;
  /** The product's print part it prints instead of. */
  replaces: string | null;
  filaments: {
    colour: string;
    hex: string;
    grams: string;
    filament: Filament | null;
  }[];
}

/**
 * A product made with a line's own light panel: the panel is a print of its own (its grams
 * by reel, its time, its cost: filament and machine only, its purges already in its grams),
 * printed instead of the product's part it replaces. Returns the product as that line makes
 * it (`id`: its own key) and the panel, both for the catalog.
 */
export function withLightPanel(
  product: CatalogProduct,
  panel: LinePanel,
  calculator: UnitCostCalculator,
  pricePerGram: ReadonlyMap<string, string>,
): { product: CatalogProduct; panel: CatalogProduct } {
  const materialId =
    panel.filaments.find((f) => f.filament)?.filament?.materialId ??
    product.materialId;
  const panelProduct: CatalogProduct = {
    id: `light:${panel.panelId}`,
    name: 'Light panel',
    category: product.category,
    grams: panel.grams,
    printHours: panel.printHours,
    materialId,
    slicedFile: true,
    extraCost: '0',
    components: [],
    printParts: [],
    priceLinesOff: ['packaging', 'labor'],
    colours: panel.filaments.map((f) => ({
      colour: f.filament?.colour ?? f.colour,
      grams: f.grams,
      part: null,
      hex: f.hex,
      filament: f.filament,
    })),
    partColourGroup: null,
    sizes: [],
  };
  const base = pricePerGram.get(materialId);
  const panelCost = base
    ? Number(
        calculator.price({
          grams: panel.grams,
          printHours: panel.printHours,
          pricePerGram: averagePricePerGram(
            base,
            panel.filaments.map((f) => ({
              grams: f.grams,
              pricePerGram: f.filament?.pricePerGram ?? null,
            })),
          ),
          wasteIncluded: true,
          off: ['packaging', 'labor'],
        }).subtotal,
      )
    : 0;
  const replaced = panel.replaces
    ? product.printParts?.find((p) => p.name === panel.replaces)
    : undefined;
  const less = (whole: string, part: string | undefined) =>
    Math.max(0, Number(whole) - Number(part ?? 0)).toString();
  const share = (whole: string, part: string | undefined) =>
    Number(whole) > 0 ? Math.max(0, 1 - Number(part ?? 0) / Number(whole)) : 1;
  const gramsLeft = share(product.grams, replaced?.grams);
  const hoursLeft = share(product.printHours, replaced?.printHours);
  return {
    panel: panelProduct,
    product: {
      ...product,
      id: `${product.id}:light:${panel.panelId}`, // the estimator's litKey
      grams: less(product.grams, replaced?.grams),
      printHours: less(product.printHours, replaced?.printHours),
      printParts: (product.printParts ?? []).filter((p) => p !== replaced),
      // The replaced part's grams come off its colours (by the file's colour).
      colours: product.colours.flatMap((c) => {
        const off = (replaced?.colours ?? [])
          .filter((x) => x.hex.toLowerCase() === c.hex?.toLowerCase())
          .reduce((n, x) => n + Number(x.grams), 0);
        const grams = Number(c.grams) - off;
        return grams > 0.005 ? [{ ...c, grams: grams.toString() }] : [];
      }),
      sizes: product.sizes.map((s) => ({
        ...s,
        grams: (Number(s.grams) * gramsLeft).toString(),
        printHours: (Number(s.printHours) * hoursLeft).toString(),
      })),
      components: [
        ...(product.components ?? []),
        { productId: panelProduct.id, quantity: '1' },
      ],
      extraCost: (Number(product.extraCost) + panelCost).toFixed(2),
    },
  };
}

/** One of the prints a piece is made in: what it takes, per filament, for one piece. */
export interface PartEstimate {
  name: string;
  grams: string;
  hours: string;
  cost: string;
  takes: { materialId: string; colour: string; grams: string }[];
}

/**
 * The prints one piece is made in, as chosen: its own parts (read from its files or typed), then
 * the products it is made of. Empty when it is one print.
 */
export function estimateParts(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  productId: string | null,
  options: readonly ChosenOption[],
): PartEstimate[] {
  const product = productId ? catalog.products.get(productId) : undefined;
  if (!product) return [];
  const of = (
    name: string,
    p: CatalogProduct,
    times: number,
  ): PartEstimate | null => {
    // A part alone: only its own print (the product's other costs are the whole piece's).
    const own: Catalog = {
      ...catalog,
      products: new Map([
        [
          p.id,
          {
            ...p,
            extraCost: '0',
            priceLinesOff: [...p.priceLinesOff, 'packaging', 'labor'],
          },
        ],
      ]),
    };
    const e = estimateOwn(own, calculator, p.id, options);
    if (!e || Number(e.gramsPerUnit) <= 0) return null;
    const x = (v: string) => (Number(v) * times).toFixed(2);
    return {
      name,
      grams: x(e.gramsPerUnit),
      hours: x(e.hoursPerUnit),
      cost: x(e.unitCost),
      takes: (
        e.colours ?? [{ colour: e.colour, gramsPerUnit: e.gramsPerUnit }]
      ).map((c) => ({
        materialId:
          ('materialId' in c ? c.materialId : undefined) ?? e.materialId,
        colour: c.colour,
        grams: x(c.gramsPerUnit),
      })),
    };
  };
  // The size chosen scales every part as it scales the piece.
  const size =
    product.sizes.find((s) => options.some((o) => o.value === s.label)) ??
    product.sizes.find((s) => s.isDefault) ??
    product.sizes[0];
  const ratio = (chosen: string | undefined, whole: string) =>
    chosen && Number(whole) > 0 ? Number(chosen) / Number(whole) : 1;
  const grams = ratio(size?.grams, product.grams);
  const hours = ratio(size?.printHours, product.printHours);
  const own = (product.printParts ?? []).map((part) => ({
    name: part.name,
    product: {
      ...product,
      grams: (Number(part.grams) * grams).toString(),
      printHours: (Number(part.printHours) * hours).toString(),
      sizes: [],
      colours:
        part.colours.length > 0
          ? product.colours.flatMap((c) => {
              const g = part.colours
                .filter((x) => x.hex.toLowerCase() === c.hex?.toLowerCase())
                .reduce((n, x) => n + Number(x.grams), 0);
              return g > 0 ? [{ ...c, grams: g.toString() }] : [];
            })
          : product.colours,
    },
  }));
  const components = product.components ?? [];
  const parts = [
    ...(own.length > 1
      ? own.map((p) => of(p.name, p.product, 1))
      : components.length > 0
        ? [of(product.name, product, 1)]
        : []),
    ...components.map((c) => {
      const made = catalog.products.get(c.productId);
      const times = Number(c.quantity);
      return made
        ? of(times === 1 ? made.name : `${times} × ${made.name}`, made, times)
        : null;
    }),
  ].filter((p): p is PartEstimate => p !== null);
  return parts.length > 1 ? parts : [];
}

/** One product's own estimate, without what it is made of. */
function estimateOwn(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  productId: string | null,
  options: readonly ChosenOption[],
  printedFrom?: Filament,
): ItemEstimate | null {
  const product = productId ? catalog.products.get(productId) : undefined;
  if (!product) return null;
  const size =
    product.sizes.find((s) => options.some((o) => o.value === s.label)) ??
    product.sizes.find((s) => s.isDefault) ??
    product.sizes[0];
  const effects: OptionEffect[] = [];
  let materialId = product.materialId;
  // The reel it was printed from (no colours of its own), else the colour chosen below.
  let colour = printedFrom?.colour ?? '';
  // The one colour chosen for a one-colour product, when it is printed from a filament.
  let colourFilament: Filament | null = printedFrom ?? null;
  // Parts recoloured by the customer: their choice is the part's filament, not an option.
  const parts = new Set(
    product.colours.flatMap((c) => (c.part ? [c.part] : [])),
  );
  for (const o of options) {
    if (parts.has(o.group)) continue;
    const v = catalog.values.get(valueKey(o.group, o.value));
    if (!v) continue;
    if (v.materialId) materialId = v.materialId;
    if (v.swatchHex !== null && colour === '') {
      colour = o.value;
      colourFilament = v.filament;
    }
    effects.push({
      label: `${o.group}: ${o.value}`,
      gramsMultiplier: v.gramsMultiplier,
      hoursMultiplier: v.hoursMultiplier,
      extraPrice: 0,
      pricePerGram: v.materialId
        ? (catalog.pricePerGram.get(v.materialId) ?? null)
        : null,
    });
  }
  const materialPrice = catalog.pricePerGram.get(product.materialId);
  if (materialPrice === undefined) return null;
  // A part the customer recoloured prints in the colour chosen; any other colour in the
  // filament assigned to it, at that filament's own price.
  const chosen = (c: CatalogProduct['colours'][number]) =>
    (c.part && options.find((o) => o.group === c.part)?.value) || null;
  // Where a colour row prints: the customer's colour (in its own filament when the owner
  // linked one), else the filament assigned to the row, else the row's colour by name.
  const reelOf = (
    c: CatalogProduct['colours'][number],
  ): { colour: string; filament: Filament | null } => {
    const picked = size?.allIn ?? chosen(c);
    if (picked) {
      const filament = product.partColourGroup
        ? (catalog.values.get(valueKey(product.partColourGroup, picked))
            ?.filament ?? null)
        : null;
      return { colour: filament?.colour ?? picked, filament };
    }
    if (c.filament) return { colour: c.filament.colour, filament: c.filament };
    return { colour: c.colour, filament: null };
  };
  // A variant prints in its own material, each colour from its own reel.
  const variant = size?.variant ?? null;
  if (variant?.materialId) materialId = variant.materialId;
  const pricePerGram = variant
    ? averagePricePerGram(
        catalog.pricePerGram.get(variant.materialId ?? product.materialId) ??
          materialPrice,
        variant.colours.map((c) => ({
          grams: c.grams,
          pricePerGram: c.filament?.pricePerGram ?? null,
        })),
      )
    : averagePricePerGram(
        materialPrice,
        product.colours.length > 0
          ? product.colours.map((c) => ({
              grams: c.grams,
              pricePerGram: reelOf(c).filament?.pricePerGram ?? null,
            }))
          : // One colour, chosen as an option: its filament's price for all of it.
            [
              {
                grams: '1',
                pricePerGram: colourFilament?.pricePerGram ?? null,
              },
            ],
      );
  // Its own print in the shapes and colours chosen: what those changes take, as it was priced.
  const extra =
    variant || size?.allIn
      ? null
      : printedExtra(
          product.printProfile,
          product.colours,
          (label) =>
            catalog.values.get(valueKey(product.partColourGroup ?? '', label))
              ?.swatchHex,
          options,
          product,
        );
  const plus = (own: string, more: string | undefined) =>
    more ? (Number(own) + Number(more)).toFixed(3) : own;
  try {
    const { cost, grams, hours } = configuredUnitCost(
      calculator,
      {
        grams: plus(size?.grams ?? product.grams, extra?.grams),
        printHours: plus(
          size?.printHours ?? product.printHours,
          extra?.printHours,
        ),
        pricePerGram,
        wasteIncluded: variant ? variant.sliced : product.slicedFile,
        extraCost: product.extraCost,
        off: product.priceLinesOff,
      },
      effects,
    );
    // A multi-colour product: its grams (at the chosen size and options) shared out as its
    // colours share its own grams.
    // A one-colour file sold with a shop colour option prints in the colour chosen there.
    const single = product.colours.length === 1 && colour !== '';
    const colours = variant
      ? splitByColour(
          variant.colours.map((c) =>
            c.filament
              ? {
                  colour: c.filament.colour,
                  grams: c.grams,
                  materialId: c.filament.materialId,
                }
              : { colour: c.colour, grams: c.grams },
          ),
          grams,
        )
      : splitByColour(
          product.colours.map((c) => {
            const reel = reelOf(c);
            if (reel.filament)
              return {
                colour: reel.colour,
                grams: c.grams,
                materialId: reel.filament.materialId,
              };
            return {
              colour: single && !c.part && !chosen(c) ? colour : reel.colour,
              grams: c.grams,
            };
          }),
          grams,
        );
    // A one-colour product in a colour printed from a filament: that filament's shelf.
    const oneReel = !colours && colourFilament ? colourFilament : null;
    return {
      unitCost: cost,
      gramsPerUnit: grams,
      hoursPerUnit: hours,
      materialId: oneReel?.materialId ?? materialId,
      colour: colours?.[0]?.colour ?? oneReel?.colour ?? colour,
      ...(colours ? { colours } : {}),
    };
  } catch (error) {
    if (error instanceof PricingError) return null;
    throw error;
  }
}

/** `grams` shared out in proportion to a product's colours; null for a one-colour product. */
function splitByColour(
  colours: readonly { colour: string; grams: string; materialId?: string }[],
  grams: string,
): { colour: string; gramsPerUnit: string; materialId?: string }[] | null {
  const total = colours.reduce((n, c) => n + Number(c.grams), 0);
  if (colours.length === 0 || total <= 0) return null;
  // Two parts chosen in the same colour (of the same material) come from one reel.
  const reels = new Map<
    string,
    { colour: string; materialId?: string; grams: number }
  >();
  for (const c of colours) {
    const key = `${c.materialId ?? ''}\u0000${c.colour}`;
    const reel = reels.get(key) ?? {
      colour: c.colour,
      ...(c.materialId ? { materialId: c.materialId } : {}),
      grams: 0,
    };
    reel.grams += Number(c.grams);
    reels.set(key, reel);
  }
  return [...reels.values()].map(({ grams: g, ...reel }) => ({
    ...reel,
    gramsPerUnit: ((Number(grams) * g) / total).toFixed(2),
  }));
}
