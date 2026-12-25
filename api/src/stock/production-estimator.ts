import { Injectable } from '@nestjs/common';
import type { ChosenOption, PrintFile, ProductPart } from '@forgea/types';
import { PrismaService } from '../database/prisma.service.js';
import {
  extraCostOf,
  isVariant,
  priceLinesOffOf,
  withComponents,
} from '../products/product-configurator.js';
import { OptionKind } from '../generated/prisma/enums.js';
import { averagePricePerGram, type UnitCostCalculator } from '@forgea/pricing';
import { PricingService } from '../pricing/pricing.service.js';
import {
  type Catalog,
  estimateItem,
  estimateParts,
  type Filament,
  type PartEstimate,
  type ItemEstimate,
  sizeLabel,
  valueKey,
  withLightPanel,
  type CatalogProduct,
} from './production-estimate.js';
import { orderedLightOf } from '../light-panels/product-light.js';

/** Order lines as the queries group them: one per product and set of options. */
export interface LineConfig {
  productId: string | null;
  options: unknown;
  /** A personalised piece: its design as ordered, with the grams and hours it takes. */
  design?: unknown;
  /** Made from a 3MF (a quotation line, a custom request): what one unit takes (PrintFile). */
  printFile?: unknown;
  /** A studio print of a product with no colours of its own: the reel it was printed from. */
  printedFrom?: Filament;
  /** Its own light panel as ordered (OrderedLight): printed instead of the product's. */
  light?: unknown;
}

export type Estimate = (line: LineConfig) => ItemEstimate | null;

/** The options JSON of an order line, read defensively (it is a stored snapshot). */
function chosenOptions(json: unknown): ChosenOption[] {
  const list: unknown = typeof json === 'string' ? JSON.parse(json) : json;
  if (!Array.isArray(list)) return [];
  return list.flatMap((o: unknown) => {
    if (typeof o !== 'object' || o === null) return [];
    const { group, value } = o as Record<string, unknown>;
    return typeof group === 'string' && typeof value === 'string'
      ? [{ group, value }]
      : [];
  });
}

/**
 * Loads what estimating these lines needs in three queries (their products with sizes, the
 * option values they name, the materials' prices) and today's cost settings, then estimates
 * each line in memory — never one query per line.
 */
/** A reel as an estimate reads it: its material, name and price. */
const REEL_SELECT = {
  materialId: true,
  colour: true,
  pricePerGram: true,
  material: { select: { pricePerGram: true } },
} as const;

@Injectable()
export class ProductionEstimator {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
  ) {}

  async for(lines: readonly LineConfig[]): Promise<{
    estimate: Estimate;
    /** The prints a catalog line is made in (empty: one). */
    parts: (line: LineConfig) => PartEstimate[];
    catalog: Catalog;
  }> {
    const productIds = [
      ...new Set(lines.flatMap((l) => (l.productId ? [l.productId] : []))),
    ];
    const groups = [
      ...new Set(
        lines.flatMap((l) => chosenOptions(l.options).map((o) => o.group)),
      ),
    ];
    // The other products a line is made of are printed with it: they are loaded too.
    const made = productIds.length
      ? await this.prisma.productComponent.findMany({
          where: { productId: { in: productIds }, componentId: { not: null } },
          select: { productId: true, componentId: true, quantity: true },
        })
      : [];
    const loaded = [
      ...new Set([...productIds, ...made.map((m) => m.componentId!)]),
    ];
    const products = await (loaded.length
      ? this.prisma.product.findMany({
          where: { id: { in: loaded } },
          include: {
            sizes: {
              orderBy: { sortOrder: 'asc' },
              include: {
                colours: {
                  orderBy: { sortOrder: 'asc' },
                  include: { stockItem: { select: REEL_SELECT } },
                },
              },
            },
            colours: {
              orderBy: { sortOrder: 'asc' },
              include: {
                stockItem: {
                  select: {
                    materialId: true,
                    colour: true,
                    pricePerGram: true,
                    material: { select: { pricePerGram: true } },
                  },
                },
              },
            },
            category: { select: { name: true } },
            partColourGroup: { select: { name: true } },
            extraCosts: { select: { amount: true } },
            components: withComponents,
          },
        })
      : []);
    // A part's colour is chosen under the part's name; its filament is in the product's part
    // colour group, so those groups' values are loaded too.
    const names = [
      ...new Set([
        ...groups,
        ...products.flatMap((p) =>
          p.partColourGroup ? [p.partColourGroup.name] : [],
        ),
      ]),
    ];
    const [values, materials, calculator] = await Promise.all([
      names.length
        ? this.prisma.optionValue.findMany({
            where: { group: { name: { in: names }, kind: OptionKind.CHOICE } },
            include: {
              group: { select: { name: true } },
              stockItem: {
                select: {
                  materialId: true,
                  colour: true,
                  pricePerGram: true,
                  material: { select: { pricePerGram: true } },
                },
              },
            },
          })
        : [],
      this.prisma.material.findMany({
        select: { id: true, pricePerGram: true },
      }),
      this.pricing.costCalculator(),
    ]);
    const productMap = new Map<string, CatalogProduct>(
      products.map((p) => [
        p.id,
        {
          id: p.id,
          name: p.name,
          category: p.category?.name ?? null,
          grams: p.grams.toString(),
          printHours: p.printHours.toString(),
          materialId: p.materialId,
          slicedFile: p.slicedFile,
          printParts: p.printParts as unknown as ProductPart[],
          extraCost: extraCostOf(p, calculator),
          components: made
            .filter((m) => m.productId === p.id)
            .map((m) => ({
              productId: m.componentId!,
              quantity: m.quantity.toString(),
            })),
          priceLinesOff: priceLinesOffOf(p),
          colours: p.colours.map((c) => ({
            colour: c.colour,
            grams: c.grams.toString(),
            part: c.part,
            hex: c.hex,
            filament: filamentOf(c.stockItem),
          })),
          printProfile: p.printProfile,
          partColourGroup: p.partColourGroup?.name ?? null,
          sizes: p.sizes.map((s) => ({
            // As orders store it: a variant by its name and measurements.
            label: sizeLabel(s),
            grams: s.grams.toString(),
            printHours: s.printHours.toString(),
            isDefault: s.isDefault,
            allIn: s.finishColour,
            ...(isVariant(s)
              ? {
                  variant: {
                    materialId: s.materialId,
                    sliced: s.printFile !== null,
                    colours: s.colours.map((c) => ({
                      colour: c.colour,
                      grams: c.grams.toString(),
                      filament: filamentOf(c.stockItem),
                    })),
                  },
                }
              : {}),
          })),
        },
      ]),
    );
    const catalog: Catalog = {
      products: productMap,
      values: new Map(
        values.map((v) => [
          valueKey(v.group.name, v.label),
          {
            gramsMultiplier: v.gramsMultiplier.toString(),
            hoursMultiplier: v.hoursMultiplier.toString(),
            materialId: v.materialId,
            swatchHex: v.swatchHex,
            filament: filamentOf(v.stockItem),
          },
        ]),
      ),
      pricePerGram: new Map(
        materials.map((m) => [m.id, m.pricePerGram.toString()]),
      ),
    };
    // Lines with their own light panel: the panel prints as a part of its own, instead of the
    // product's print it replaces (one catalog entry per panel, keyed by it).
    await this.addPanels(lines, catalog, calculator, productMap);
    const productOf = (line: LineConfig) => {
      const light = orderedLightOf(line.light);
      const key =
        light && line.productId && litKey(line.productId, light.panelId);
      return key && productMap.has(key) ? key : line.productId;
    };
    return {
      catalog,
      parts: (line) =>
        line.printFile || line.design
          ? []
          : estimateParts(
              catalog,
              calculator,
              productOf(line),
              chosenOptions(line.options),
            ),
      estimate: (line) =>
        line.printFile
          ? printFileEstimate(catalog, calculator, line.printFile)
          : line.design
            ? designEstimate(catalog, calculator, line.productId, line.design)
            : estimateItem(
                catalog,
                calculator,
                productOf(line),
                chosenOptions(line.options),
                line.printedFrom,
              ),
    };
  }

  /** Adds the catalog entries of lines' own light panels (their reels in one query). */
  private async addPanels(
    lines: readonly LineConfig[],
    catalog: Catalog,
    calculator: UnitCostCalculator,
    products: Map<string, CatalogProduct>,
  ): Promise<void> {
    const panels = lines.flatMap((line) => {
      const light = orderedLightOf(line.light);
      return light && line.productId && products.has(line.productId)
        ? [{ line, light, productId: line.productId }]
        : [];
    });
    if (panels.length === 0) return;
    const reelIds = [
      ...new Set(
        panels.flatMap((p) =>
          p.light.filaments.flatMap((f) => f.stockItemId ?? []),
        ),
      ),
    ];
    const reels = new Map(
      (
        await this.prisma.stockItem.findMany({
          where: { id: { in: reelIds } },
          select: { id: true, ...REEL_SELECT },
        })
      ).map((r) => [r.id, filamentOf(r)]),
    );
    for (const { light, productId } of panels) {
      if (products.has(litKey(productId, light.panelId))) continue;
      const made = withLightPanel(
        products.get(productId)!,
        {
          panelId: light.panelId,
          grams: light.grams,
          printHours: light.printHours,
          replaces: light.replaces,
          filaments: light.filaments.map((f) => ({
            colour: f.name,
            hex: f.hex,
            grams: f.grams,
            filament: (f.stockItemId && reels.get(f.stockItemId)) || null,
          })),
        },
        calculator,
        catalog.pricePerGram,
      );
      products.set(made.panel.id, made.panel);
      products.set(made.product.id, made.product);
    }
  }
}

/** A product's catalog key as one line's own light panel makes it. */
const litKey = (productId: string, panelId: string) =>
  `${productId}:light:${panelId}`;

/** A filament on the shelf as estimates use it: what a gram costs is its own price, else its material's. */
function filamentOf(
  item: {
    materialId: string;
    colour: string;
    pricePerGram: { toString(): string } | null;
    material: { pricePerGram: { toString(): string } };
  } | null,
) {
  return item
    ? {
        materialId: item.materialId,
        colour: item.colour,
        pricePerGram: (
          item.pricePerGram ?? item.material.pricePerGram
        ).toString(),
      }
    : null;
}

/**
 * A personalised piece: its own grams and hours (made from the design at checkout), costed
 * with today's settings and its product's material, its grams split by colour.
 */
function designEstimate(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  productId: string | null,
  design: unknown,
): ItemEstimate | null {
  const m = design as {
    grams?: string;
    printHours?: string;
    colours?: { label: string; grams: string }[];
  };
  const product = productId ? catalog.products.get(productId) : undefined;
  const pricePerGram = product
    ? catalog.pricePerGram.get(product.materialId)
    : undefined;
  if (!product || !pricePerGram || !m.grams || !m.printHours) return null;
  const colours = (m.colours ?? []).map((c) => ({
    colour: c.label,
    gramsPerUnit: c.grams,
  }));
  return {
    unitCost: calculator.price({
      grams: m.grams,
      printHours: m.printHours,
      pricePerGram,
    }).subtotal,
    gramsPerUnit: m.grams,
    hoursPerUnit: m.printHours,
    materialId: product.materialId,
    colour: colours[0]?.colour ?? '',
    colours,
  };
}

/**
 * A piece made from a 3MF: its own grams and hours (read from the file when it was quoted),
 * costed with today's settings and its material, its grams by colour.
 */
function printFileEstimate(
  catalog: Catalog,
  calculator: UnitCostCalculator,
  printFile: unknown,
): ItemEstimate | null {
  const p = printFile as Partial<PrintFile>;
  const pricePerGram = p.materialId
    ? catalog.pricePerGram.get(p.materialId)
    : undefined;
  if (!p.materialId || !pricePerGram || !p.grams || !p.printHours) return null;
  // The colours the client sends themselves cost us nothing and come from no reel of ours.
  const colours = (p.colours ?? []).flatMap((c) =>
    c.client ? [] : [{ colour: c.colour, gramsPerUnit: c.grams }],
  );
  return {
    unitCost: calculator.price({
      grams: p.grams,
      printHours: p.printHours,
      pricePerGram: averagePricePerGram(
        pricePerGram,
        (p.colours ?? []).map((c) => ({
          grams: c.grams,
          pricePerGram: c.client ? '0' : null,
        })),
      ),
      wasteIncluded: p.sliced === true,
    }).subtotal,
    gramsPerUnit: p.grams,
    hoursPerUnit: p.printHours,
    materialId: p.materialId,
    colour: colours[0]?.colour ?? '',
    colours,
  };
}
