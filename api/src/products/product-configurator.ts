import { createHash } from 'node:crypto';
import { BadRequestException, Injectable } from '@nestjs/common';
import {
  averagePricePerGram,
  configuredUnitPrice,
  type OptionEffect,
  overriddenUnitPrice,
  type ProfitRule,
  type UnitCostCalculator,
} from '@forgea/pricing';
import { LIGHT_FILAMENTS } from '../light-panels/product-light.js';
import {
  type ChosenOption,
  type OptionSelection,
  type PartShownFor,
  PRODUCT_SIZE_GROUP_ID,
  type ProductOption,
  PRICE_LINES,
  type PriceLine,
  type PrintFile,
  choicesFor,
  coloursUsed,
  type ProductColouring,
  startingChoice,
  layersOf,
  type PrintedAs,
} from '@forgea/types';
import { Prisma } from '../generated/prisma/client.js';
import {
  OptionKind,
  type ProfitKind,
  SizeFinish,
} from '../generated/prisma/enums.js';
// How customers see a size and orders store it: one rule, kept with the estimates.
import { sizeLabel } from '../stock/production-estimate.js';
import { printedExtra } from './printed-extra.js';
export { sizeLabel };

/** What a product is made of besides its own print, as it is costed and listed. */
export const withComponents = {
  orderBy: { sortOrder: 'asc' },
  include: {
    part: { select: { id: true, name: true, unit: true, unitCost: true } },
    component: {
      select: {
        id: true,
        slug: true,
        name: true,
        grams: true,
        printHours: true,
        slicedFile: true,
        priceLinesOff: true,
        material: { select: { pricePerGram: true } },
        colours: {
          select: {
            grams: true,
            stockItem: {
              select: {
                pricePerGram: true,
                material: { select: { pricePerGram: true } },
              },
            },
          },
        },
        extraCosts: { select: { amount: true } },
        components: {
          select: {
            quantity: true,
            part: {
              select: { id: true, name: true, unit: true, unitCost: true },
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.Product$componentsArgs;

/** Everything needed to show, configure and price a product. */
export const withConfiguration = {
  // A product that lights up: the reels its customers' panels print from.
  lightFilaments: LIGHT_FILAMENTS,
  material: {
    select: {
      code: true,
      name: true,
      pricePerGram: true,
      densityGPerCm3: true,
      gramsPerHour: true,
    },
  },
  // Personalised products: the colours customers choose from.
  textColourGroup: {
    include: {
      values: { where: { active: true }, orderBy: { sortOrder: 'asc' } },
    },
  },
  category: { select: { slug: true, name: true } },
  optionGroups: {
    orderBy: { sortOrder: 'asc' },
    include: { group: true },
  },
  optionValues: {
    include: {
      value: { include: { material: { select: { pricePerGram: true } } } },
    },
    orderBy: [{ value: { sortOrder: 'asc' } }, { value: { label: 'asc' } }],
  },
  sizes: {
    orderBy: { sortOrder: 'asc' },
    // A variant's own material and the reels its colours print from, for its price.
    include: {
      material: { select: { code: true, name: true, pricePerGram: true } },
      colours: {
        orderBy: { sortOrder: 'asc' },
        include: {
          stockItem: {
            select: {
              pricePerGram: true,
              material: { select: { pricePerGram: true } },
            },
          },
        },
      },
    },
  },
  colours: {
    orderBy: { sortOrder: 'asc' },
    // The filament each colour is printed from, for its price.
    include: {
      stockItem: {
        select: {
          pricePerGram: true,
          material: { select: { pricePerGram: true } },
        },
      },
    },
  },
  printFiles: { orderBy: { sortOrder: 'asc' } },
  extraCosts: { orderBy: { sortOrder: 'asc' } },
  components: withComponents,
  // Multi-colour products: the colours customers recolour named parts in.
  partColourGroup: {
    include: {
      values: {
        where: { active: true, swatchHex: { not: null } },
        orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
      },
    },
  },
} as const satisfies Prisma.ProductInclude;

export type ConfigurableProduct = Prisma.ProductGetPayload<{
  include: typeof withConfiguration;
}>;

/** A customer's choices, checked against the product and ready to price and store. */
export interface Configuration {
  /** Normalized: defaults filled in, in the product's option order. Stored on the cart line. */
  selections: OptionSelection[];
  /** By name, for the cart, the order snapshot and receipts. */
  chosen: ChosenOption[];
  effects: OptionEffect[];
  /** One cart line per distinct configuration of a product. */
  configKey: string;
  /**
   * A chosen size prints with its own grams and hours instead of the product's; a variant
   * (its own material or print file) also with its own price per gram, and its slicer's grams.
   */
  base?: {
    grams: string;
    printHours: string;
    pricePerGram?: string;
    wasteIncluded?: boolean;
  };
  /**
   * What its shapes and colours (`printProfile`), its text and logo slots and its own light panel
   * add, as chosen (may be negative).
   */
  extra?: { grams: string; printHours: string };
}

/** Grams and hours a choice adds to the product's own print (a slot, a panel). */
export type PrintExtra = { grams: string; printHours: string };

/** What a product's text and logos take: their plastic, and how high each colour reaches. */
interface SlotsTaken extends PrintExtra {
  reaches?: readonly { id: string; heights: [number, number] }[];
}

/** The configuration with what its slots, panel… add to its print, summed. */
export function withExtra(
  configuration: Configuration,
  ...extras: readonly (PrintExtra | null | undefined)[]
): Configuration {
  const given = [configuration.extra, ...extras].filter(
    (e): e is PrintExtra => !!e,
  );
  if (given.length === 0) return configuration;
  return {
    ...configuration,
    extra: given.reduce((sum, e) => ({
      grams: new Prisma.Decimal(sum.grams).plus(e.grams).toString(),
      printHours: new Prisma.Decimal(sum.printHours)
        .plus(e.printHours)
        .toString(),
    })),
  };
}

/**
 * Applies the options the owner configured in the dashboard: which groups a product offers,
 * which values, the defaults, and each value's price rule. Inactive groups and values are
 * simply not offered.
 */
@Injectable()
export class ProductConfigurator {
  /** What the shop shows: the choices only, never the price rules behind them. */
  offered(product: ConfigurableProduct): ProductOption[] {
    return [
      ...this.sizeOption(product),
      ...this.groupOptions(product),
      ...this.partOptions(product),
    ];
  }

  /**
   * A multi-colour product's named parts: each a colour choice from the product's part colours,
   * starting in the choice the owner picked for it (else `startingChoice`: the same filament, the
   * same name, the closest colour). Kept apart from option groups (a part is not
   * one), with an id made from the product and the part's file colour, so saving the product
   * (which rewrites its colour rows) keeps carts' choices.
   */
  private partOptions(product: ConfigurableProduct): ProductOption[] {
    const group = product.partColourGroup;
    if (!group?.active || group.values.length === 0) return [];
    const all = product.colours.reduce((n, c) => n + Number(c.grams), 0);
    return product.colours.flatMap((c): ProductOption[] => {
      if (!c.part) return [];
      const offered = choicesFor(group.values, c);
      const start = startingChoice(group.values, c) ?? offered[0];
      if (!start) return [];
      return [
        {
          groupId: partGroupId(product.id, c.hex),
          name: c.part,
          kind: OptionKind.CHOICE,
          required: true,
          maxLength: null,
          choices: offered.map((v) => ({
            id: v.id,
            label: v.label,
            swatchHex: v.swatchHex,
          })),
          defaultValueId: start.id,
          recolours: c.hex.toLowerCase(),
          ...this.shownFor(product, c),
          ...(Number(c.grams) < all * DETAIL_SHARE ? { detail: true } : {}),
        },
      ];
    });
  }

  /** The choices that show a part, by id; one whose option the product doesn't offer is always there. */
  private shownFor(
    product: ConfigurableProduct,
    c: ConfigurableProduct['colours'][number],
  ): Pick<ProductOption, 'shownFor'> {
    const group = this.groups(product).find(
      (pg) => pg.group.name === c.shownOption,
    );
    if (!group) return {};
    const valueIds = this.values(product, group.groupId)
      .filter((v) => c.shownValues.includes(v.value.label))
      .map((v) => v.valueId);
    return { shownFor: { groupId: group.groupId, valueIds } };
  }

  /**
   * How its parts are coloured: every colour of its file, those that never change, and how many
   * one print takes. Null when customers recolour nothing.
   */
  colouring(product: ConfigurableProduct): ProductColouring | null {
    if (this.partOptions(product).length === 0) return null;
    return {
      file: product.colours.map((c) => c.hex.toLowerCase()),
      fixed: this.fixedColours(product),
      max: product.maxColours,
    };
  }

  /**
   * The colours that never change, as the part colours' values: the one printed from the same
   * reel or named like it, so a part in that colour adds none. Any other counts by its look.
   */
  private fixedColours(product: ConfigurableProduct): string[] {
    const values = product.partColourGroup?.values ?? [];
    return product.colours
      .filter((c) => !c.part)
      .map((c) => fixedChoice(values, c)?.id ?? c.hex.toLowerCase());
  }

  /** The one colour a chosen finish prints everything in; null when the parts keep theirs. */
  private oneColour(
    product: ConfigurableProduct,
    size: ConfigurableSize | undefined,
  ) {
    if (size?.finish !== SizeFinish.ONE_COLOUR) return null;
    return (
      product.partColourGroup?.values.find(
        (v) => v.label === size.finishColour,
      ) ?? null
    );
  }

  /**
   * The product's own sizes, if it has more than one: customers choose by measurements
   * ("13 × 13 × 26 cm"); the names the owner gives them stay in the dashboard. Variants go by
   * their name, then their measurements.
   */
  private sizeOption(product: ConfigurableProduct): ProductOption[] {
    // A finish whose colour is switched off can't be printed now.
    const sizes = product.sizes.filter(
      (s) => s.finish !== SizeFinish.ONE_COLOUR || this.oneColour(product, s),
    );
    if (sizes.length === 0) return [];
    return [
      {
        groupId: PRODUCT_SIZE_GROUP_ID,
        // Variants (their own material or file) and finishes are versions of it, chosen by name.
        name: sizes.some((s) => isVariant(s) || s.finish) ? 'Version' : 'Size',
        kind: 'SIZE',
        required: true,
        maxLength: null,
        choices: sizes.map((s) => {
          const allIn = this.oneColour(product, s);
          return {
            id: s.id,
            label: sizeLabel(s),
            swatchHex: null,
            ...(allIn ? { allIn: allIn.id } : {}),
          };
        }),
        defaultValueId: (sizes.find((s) => s.isDefault) ?? sizes[0]!).id,
      },
    ];
  }

  private groupOptions(product: ConfigurableProduct): ProductOption[] {
    return this.groups(product).flatMap((pg): ProductOption[] => {
      const values = this.values(product, pg.groupId);
      if (pg.group.kind === OptionKind.CHOICE && values.length === 0) return [];
      return [
        {
          groupId: pg.groupId,
          name: pg.group.name,
          kind: pg.group.kind,
          required: pg.required,
          maxLength: pg.group.maxLength,
          choices: values.map((v) => ({
            id: v.value.id,
            label: v.value.label,
            swatchHex: v.value.swatchHex,
          })),
          defaultValueId: values.find((v) => v.isDefault)?.valueId ?? null,
        },
      ];
    });
  }

  /** The swatch a model is first shown in: the default colour, else the first one with a swatch. */
  previewColor(product: ConfigurableProduct): string | null {
    // A recoloured part's swatch isn't the model's colour: the model has its own.
    for (const option of this.offered(product).filter((o) => !o.recolours)) {
      const swatched = option.choices.filter((c) => c.swatchHex !== null);
      if (swatched.length === 0) continue;
      const chosen =
        swatched.find((c) => c.id === option.defaultValueId) ?? swatched[0]!;
      return chosen.swatchHex;
    }
    return null;
  }

  /** Throws 400 with a message for the shopper when a choice is missing or not offered. */
  configure(
    product: ConfigurableProduct,
    selections: readonly OptionSelection[],
  ): Configuration {
    const offered = new Map(this.offered(product).map((o) => [o.groupId, o]));
    const given = new Map<string, OptionSelection>();
    for (const s of selections) {
      if (!offered.has(s.groupId) || given.has(s.groupId)) {
        throw new BadRequestException('One of these options is not available');
      }
      given.set(s.groupId, s);
    }

    const result: Configuration = {
      selections: [],
      chosen: [],
      effects: [],
      configKey: '',
    };
    // A finish in one colour: the parts have none of their own to choose.
    const size = offered.get(PRODUCT_SIZE_GROUP_ID);
    const allIn = size?.choices.find(
      (c) => c.id === (given.get(size.groupId)?.valueId ?? size.defaultValueId),
    )?.allIn;
    for (const option of offered.values()) {
      const selection = given.get(option.groupId);
      if (option.kind === 'SIZE') {
        this.applySize(product, option, selection, result);
      } else if (option.recolours) {
        if (allIn || !isShown(option, result.selections)) continue;
        this.applyPart(product, option, selection, result);
      } else if (option.kind === OptionKind.TEXT) {
        this.applyText(product, option, selection, result);
      } else {
        this.applyChoice(product, option, selection, result);
      }
    }
    this.checkColours(product, offered, result);
    result.configKey = JSON.stringify(
      [...result.selections].sort((a, b) => a.groupId.localeCompare(b.groupId)),
    );
    return allIn ? result : withExtra(result, this.profiled(product, result));
  }

  /**
   * The configuration with its text and logos on it. They print in the colours of the piece where
   * one print takes only so many, and what they take is their plastic and, by its print profile,
   * the filament changes in their layers. 400 when a colour isn't in the piece.
   */
  withSlots(
    product: ConfigurableProduct,
    configuration: Configuration,
    slots: SlotsTaken | null,
  ): Configuration {
    // A cart line from before they were measured this way: its plastic only.
    if (!slots?.reaches?.length) return withExtra(configuration, slots);
    const { colours, allIn } = this.coloursIn(product, configuration);
    if (
      product.maxColours !== null &&
      slots.reaches.some((s) => !colours.has(s.id))
    )
      throw new BadRequestException(
        'The text and logo print in the colours of the piece: choose one of those',
      );
    if (allIn) return withExtra(configuration, slots);
    const swatches = new Map(
      product.partColourGroup?.values.map((v) => [v.id, v.swatchHex]),
    );
    const added = slots.reaches.flatMap(({ id, heights }) => {
      const hex = swatches.get(id);
      return hex ? [{ hex, runs: layersOf(...heights) }] : [];
    });
    const [with_, without] = [added, []].map((a) =>
      this.profiled(product, configuration, a),
    );
    if (!with_ || !without) return withExtra(configuration, slots);
    const more = (of: keyof PrintExtra) =>
      new Prisma.Decimal(with_[of]).minus(without[of]).toString();
    return withExtra(configuration, slots, {
      grams: more('grams'),
      printHours: more('printHours'),
    });
  }

  /** The colours a configuration prints in (part colours' values), and whether it is all in one. */
  private coloursIn(
    product: ConfigurableProduct,
    { selections }: Configuration,
  ): { colours: Set<string>; allIn: boolean } {
    const chosen = new Map(selections.map((s) => [s.groupId, s.valueId]));
    const size = product.sizes.find(
      (s) => s.id === chosen.get(PRODUCT_SIZE_GROUP_ID),
    );
    const one = this.oneColour(product, size);
    if (one) return { colours: new Set([one.id]), allIn: true };
    const parts = this.partOptions(product).flatMap(
      (o) => chosen.get(o.groupId) ?? [],
    );
    return {
      colours: new Set([...this.fixedColours(product), ...parts]),
      allIn: false,
    };
  }

  /** What the shapes and colours chosen take more or less than its own, by its print profile. */
  private profiled(
    product: ConfigurableProduct,
    { chosen, base }: Configuration,
    added: PrintedAs['added'] = [],
  ): PrintExtra | null {
    // A variant's own file has its own slicer's numbers.
    if (base?.pricePerGram !== undefined) return null;
    return printedExtra(
      product.printProfile,
      product.colours,
      (label) =>
        product.partColourGroup?.values.find((v) => v.label === label)
          ?.swatchHex,
      chosen,
      {
        grams: product.grams.toString(),
        printHours: product.printHours.toString(),
      },
      added,
    );
  }

  /** No more colours than one print takes (the page keeps within it; this is the rule). */
  private checkColours(
    product: ConfigurableProduct,
    offered: ReadonlyMap<string, ProductOption>,
    { selections }: Configuration,
  ): void {
    if (product.maxColours === null) return;
    const parts = selections.flatMap((s) =>
      offered.get(s.groupId)?.recolours && s.valueId
        ? [{ value: s.valueId }]
        : [],
    );
    if (
      parts.length > 0 &&
      coloursUsed(parts, this.fixedColours(product)) > product.maxColours
    )
      throw new BadRequestException(
        `One print takes up to ${product.maxColours} colours: give two parts the same one`,
      );
  }

  /**
   * The configuration a shop price is quoted for: the defaults, and for a required option
   * without one, its first choice (or a one-letter text, so a text add-on is included).
   */
  starting(product: ConfigurableProduct): Configuration {
    return this.configure(
      product,
      this.offered(product)
        .filter((o) => o.required && o.defaultValueId === null)
        .map((o): OptionSelection =>
          o.kind === OptionKind.TEXT
            ? { groupId: o.groupId, text: 'A' }
            : { groupId: o.groupId, valueId: o.choices[0]!.id },
        ),
    );
  }

  /**
   * The unit price of the product with these options (USD): calculated, or the owner's own
   * price moved by what the chosen size and options change (see `withPriceOverride`).
   */
  unitPrice(
    calculator: UnitCostCalculator,
    product: ConfigurableProduct,
    configuration: Configuration,
  ): string {
    const calculated = configuredUnitPrice(
      calculator,
      {
        grams: new Prisma.Decimal(
          configuration.base?.grams ?? product.grams.toString(),
        )
          .plus(configuration.extra?.grams ?? 0)
          .toString(),
        printHours: new Prisma.Decimal(
          configuration.base?.printHours ?? product.printHours.toString(),
        )
          .plus(configuration.extra?.printHours ?? 0)
          .toString(),
        pricePerGram:
          configuration.base?.pricePerGram ?? filamentPricePerGram(product),
        wasteIncluded: configuration.base?.wasteIncluded ?? product.slicedFile,
        extraCost: extraCostOf(product, calculator),
        off: priceLinesOffOf(product),
      },
      configuration.effects,
      profitOf(product),
    );
    return withPriceOverride(calculator, product, calculated);
  }

  private applyChoice(
    product: ConfigurableProduct,
    option: ProductOption,
    selection: OptionSelection | undefined,
    result: Configuration,
  ): void {
    if (selection?.text !== undefined) {
      throw new BadRequestException(`Choose a ${option.name} from the list`);
    }
    const valueId = selection?.valueId ?? option.defaultValueId;
    if (!valueId) {
      if (option.required)
        throw new BadRequestException(`Choose a ${option.name}`);
      return;
    }
    const v = this.values(product, option.groupId).find(
      (pv) => pv.valueId === valueId,
    )?.value;
    if (!v)
      throw new BadRequestException(`This ${option.name} is not available`);
    result.selections.push({ groupId: option.groupId, valueId });
    result.chosen.push({ group: option.name, value: v.label });
    result.effects.push({
      label: `${option.name}: ${v.label}`,
      gramsMultiplier: v.gramsMultiplier.toString(),
      hoursMultiplier: v.hoursMultiplier.toString(),
      extraPrice: v.extraPrice.toString(),
      pricePerGram: v.material?.pricePerGram.toString() ?? null,
    });
  }

  private applyText(
    product: ConfigurableProduct,
    option: ProductOption,
    selection: OptionSelection | undefined,
    result: Configuration,
  ): void {
    if (selection?.valueId !== undefined) {
      throw new BadRequestException(`Type the ${option.name}`);
    }
    const text = selection?.text?.trim() ?? '';
    if (!text) {
      if (option.required)
        throw new BadRequestException(`Enter the ${option.name}`);
      return;
    }
    if (option.maxLength !== null && text.length > option.maxLength) {
      throw new BadRequestException(
        `${option.name}: at most ${option.maxLength} characters`,
      );
    }
    const group = this.groups(product).find(
      (pg) => pg.groupId === option.groupId,
    )!.group;
    result.selections.push({ groupId: option.groupId, text });
    result.chosen.push({ group: option.name, value: text });
    result.effects.push({
      label: option.name,
      gramsMultiplier: 1,
      hoursMultiplier: 1,
      extraPrice: group.textExtraPrice.toString(),
    });
  }

  /**
   * A part's colour: the order records "Body: Copper" (stock takes the part's grams from that
   * colour) and the price adds the colour's own add-on; the grams stay the part's.
   */
  private applyPart(
    product: ConfigurableProduct,
    option: ProductOption,
    selection: OptionSelection | undefined,
    result: Configuration,
  ): void {
    if (selection?.text !== undefined) {
      throw new BadRequestException(`Choose the ${option.name}'s colour`);
    }
    const valueId = selection?.valueId ?? option.defaultValueId;
    const v = product.partColourGroup?.values.find((pv) => pv.id === valueId);
    // Only the colours this part comes in: a skin isn't printed in the clothes' green.
    if (!v || !option.choices.some((c) => c.id === v.id))
      throw new BadRequestException(
        `This colour is not available for the ${option.name}`,
      );
    result.selections.push({ groupId: option.groupId, valueId: v.id });
    result.chosen.push({ group: option.name, value: v.label });
    result.effects.push({
      label: `${option.name}: ${v.label}`,
      gramsMultiplier: 1,
      hoursMultiplier: 1,
      extraPrice: v.extraPrice.toString(),
    });
  }

  /** A size: its grams and hours replace the product's; the order keeps its measurements. */
  private applySize(
    product: ConfigurableProduct,
    option: ProductOption,
    selection: OptionSelection | undefined,
    result: Configuration,
  ): void {
    if (selection?.text !== undefined) {
      throw new BadRequestException('Choose a size from the list');
    }
    const size = product.sizes.find(
      (s) => s.id === (selection?.valueId ?? option.defaultValueId),
    );
    if (!size) throw new BadRequestException('This size is not available');
    result.selections.push({ groupId: option.groupId, valueId: size.id });
    result.chosen.push({ group: option.name, value: sizeLabel(size) });
    result.base = {
      grams: size.grams.toString(),
      printHours: size.printHours.toString(),
      ...(isVariant(size)
        ? {
            pricePerGram: variantPricePerGram(product, size),
            wasteIncluded: size.printFile !== null,
          }
        : {}),
    };
  }

  /** The chosen variant's own sliced file (an order of it prints from it); null otherwise. */
  variantFile(
    product: ConfigurableProduct,
    configuration: Pick<Configuration, 'selections'>,
  ): PrintFile | null {
    const chosen = configuration.selections.find(
      (s) => s.groupId === PRODUCT_SIZE_GROUP_ID,
    )?.valueId;
    const size = chosen
      ? product.sizes.find((s) => s.id === chosen)
      : undefined;
    return (size?.printFile as unknown as PrintFile | null | undefined) ?? null;
  }

  private groups(product: ConfigurableProduct) {
    return product.optionGroups.filter((pg) => pg.group.active);
  }

  private values(product: ConfigurableProduct, groupId: string) {
    return product.optionValues.filter(
      (pv) => pv.value.groupId === groupId && pv.value.active,
    );
  }
}

/** Whether the choices made so far show this part (the options come before the parts). */
const isShown = (
  { shownFor }: ProductOption,
  selections: readonly OptionSelection[],
): boolean =>
  !shownFor ||
  selections.some(
    (s) =>
      s.groupId === shownFor.groupId &&
      s.valueId !== undefined &&
      shownFor.valueIds.includes(s.valueId),
  );

/** A colour row's choices that show it, as the dashboard and the catalogue file carry them. */
export const shownForOf = (c: {
  shownOption: string | null;
  shownValues: string[];
}): PartShownFor | null =>
  c.shownOption ? { option: c.shownOption, values: c.shownValues } : null;

/** A part's option id: stable for the product and the part's file colour (UUID-shaped). */
export function partGroupId(productId: string, hex: string): string {
  const h = createHash('sha256')
    .update(`part:${productId}:${hex.toLowerCase()}`)
    .digest('hex');
  // Version 8 (custom) and the RFC variant, so it reads as any other id.
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-8${h.slice(13, 16)}-${((parseInt(h[16]!, 16) & 0x3) | 0x8).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

type ConfigurableSize = ConfigurableProduct['sizes'][number];

/** A part under this share of the print's grams is a small one (eyes, lips). */
const DETAIL_SHARE = 0.05;

/** The part colour a colour that never changes prints as: from its reel, or named like it. */
export const fixedChoice = <
  T extends { label: string; stockItemId: string | null },
>(
  values: readonly T[],
  c: { colour: string; stockItemId: string | null },
): T | undefined =>
  values.find((v) => v.stockItemId && v.stockItemId === c.stockItemId) ??
  values.find((v) => v.label.toLowerCase() === c.colour.toLowerCase());

/** A size that is a variant: its own material or its own print file. */
export const isVariant = (
  s: Pick<ConfigurableSize, 'materialId' | 'printFile'>,
) => s.materialId !== null || s.printFile !== null;

/**
 * What a gram of a variant costs, as a product's own colours cost: each of its colours at its
 * reel's price (the spools as bought, else the reel's material), the rest at the variant's
 * material (else the product's).
 */
function variantPricePerGram(
  product: Pick<ConfigurableProduct, 'material'>,
  size: Pick<ConfigurableSize, 'material' | 'colours'>,
): string {
  return averagePricePerGram(
    (size.material ?? product.material).pricePerGram.toString(),
    size.colours.map((c) => ({
      grams: c.grams.toString(),
      pricePerGram:
        c.stockItem?.pricePerGram?.toString() ??
        c.stockItem?.material.pricePerGram.toString() ??
        null,
    })),
  );
}

/**
 * A price worked out from the costs, or, when the owner set their own price for the product,
 * that price plus what this configuration (`calculated`) changes against the product's own
 * grams and hours; either way rounded to the shop's price step (whole dollars by default).
 */
export function withPriceOverride(
  calculator: UnitCostCalculator,
  product: Pick<
    ConfigurableProduct,
    | 'priceOverride'
    | 'grams'
    | 'printHours'
    | 'material'
    | 'profitKind'
    | 'profitValue'
    | 'slicedFile'
    | 'colours'
    | 'extraCosts'
    | 'components'
    | 'priceLinesOff'
  >,
  calculated: string,
): string {
  if (product.priceOverride === null) return calculator.shopPrice(calculated);
  const base = configuredUnitPrice(
    calculator,
    {
      grams: product.grams.toString(),
      printHours: product.printHours.toString(),
      pricePerGram: filamentPricePerGram(product),
      wasteIncluded: product.slicedFile,
      extraCost: extraCostOf(product, calculator),
      off: priceLinesOffOf(product),
    },
    [],
    profitOf(product),
  );
  return calculator.shopPrice(
    overriddenUnitPrice(product.priceOverride.toString(), base, calculated),
  );
}

/**
 * What a gram of the product's filament costs: its material's price, or, when its colours are
 * printed from filaments on the shelf, each colour's grams at that filament's own price (its
 * spools as bought, else its material's), averaged over the product's grams.
 */
type FilamentColours = readonly {
  grams: { toString(): string };
  stockItem: {
    pricePerGram: { toString(): string } | null;
    material: { pricePerGram: { toString(): string } };
  } | null;
}[];

function filamentPricePerGram(product: {
  material: { pricePerGram: { toString(): string } };
  colours: FilamentColours;
}): string {
  return averagePricePerGram(
    product.material.pricePerGram.toString(),
    product.colours.map((c) => ({
      grams: c.grams.toString(),
      pricePerGram:
        c.stockItem?.pricePerGram?.toString() ??
        c.stockItem?.material.pricePerGram.toString() ??
        null,
    })),
  );
}

/** The product's own profit rule, or null for the shop's. */
export function profitOf(product: {
  profitKind: ProfitKind | null;
  profitValue: { toString(): string } | null;
}): (ProfitRule & { kind: ProfitKind; value: string }) | null {
  return product.profitKind && product.profitValue !== null
    ? { kind: product.profitKind, value: product.profitValue.toString() }
    : null;
}

/** The shop's price lines the product leaves out (only known ones count). */
export function priceLinesOffOf(product: {
  priceLinesOff?: readonly string[];
}): PriceLine[] {
  const known = new Set<string>(PRICE_LINES.map((l) => l.key));
  return (product.priceLinesOff ?? []).filter((k): k is PriceLine =>
    known.has(k),
  );
}

/** A component as it is costed: a part at its price, or another product at what it takes. */
export interface CostedComponent {
  quantity: { toString(): string };
  part: { unitCost: { toString(): string } } | null;
  component: ComponentProduct | null;
}
interface ComponentProduct {
  grams: { toString(): string };
  printHours: { toString(): string };
  slicedFile: boolean;
  priceLinesOff?: readonly string[];
  material: { pricePerGram: { toString(): string } };
  colours: FilamentColours;
  extraCosts?: readonly { amount: { toString(): string } }[];
  components?: readonly {
    quantity: { toString(): string };
    part: { unitCost: { toString(): string } } | null;
  }[];
}

/**
 * What one piece costs besides its own print, USD: its extra costs (a key ring, a lamp's
 * wiring), the bought parts it is made of, and the other products in it (each at what making
 * it costs, packed once).
 */
export function extraCostOf(
  product: {
    extraCosts?: readonly { amount: { toString(): string } }[];
    components?: readonly CostedComponent[];
  },
  calculator?: UnitCostCalculator,
): string {
  const typed = (product.extraCosts ?? []).reduce(
    (n, e) => n.plus(e.amount.toString()),
    new Prisma.Decimal(0),
  );
  return (product.components ?? [])
    .reduce(
      (n, c) =>
        n.plus(
          new Prisma.Decimal(
            c.part
              ? c.part.unitCost.toString()
              : c.component && calculator
                ? componentCost(calculator, c.component)
                : 0,
          ).times(c.quantity.toString()),
        ),
      typed,
    )
    .toFixed(2);
}

/** What making one of a component product costs (it has no products in it itself). */
export function componentCost(
  calculator: UnitCostCalculator,
  c: ComponentProduct,
): string {
  return calculator.price({
    grams: c.grams.toString(),
    printHours: c.printHours.toString(),
    pricePerGram: filamentPricePerGram(c),
    wasteIncluded: c.slicedFile,
    extraCost: extraCostOf({
      ...(c.extraCosts ? { extraCosts: c.extraCosts } : {}),
      components: (c.components ?? []).map((x) => ({ ...x, component: null })),
    }),
    off: [...priceLinesOffOf(c), 'packaging'],
  }).subtotal;
}
