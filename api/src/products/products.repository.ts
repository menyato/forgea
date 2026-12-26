import { Injectable } from '@nestjs/common';
import type {
  PrintFile,
  ProductPart,
  ProductPrintFileView,
} from '@forgea/types';
import type { ProductListQuery, SaveProductDto } from '@forgea/validation';
import { keysetPage } from '../common/pagination/keyset.js';
import { PrismaService } from '../database/prisma.service.js';
import { Prisma } from '../generated/prisma/client.js';
import { OptionKind } from '../generated/prisma/enums.js';
import { BOARD_STYLES, type TextStyle } from '@forgea/text3d/design';
import { SAMPLE_MODEL_NAMES } from '../text-studio/text-studio.service.js';
import {
  type ConfigurableProduct,
  withComponents,
  withConfiguration,
} from './product-configurator.js';

/** A piece's styles as its page lists them: oldest first. */
const STYLE_ORDER: Prisma.ProductOrderByWithRelationInput[] = [
  { createdAt: 'asc' },
  { id: 'asc' },
];

@Injectable()
export class ProductsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The Overview's count: products in the shop without a 3D model. */
  countShownWithoutModel(): Promise<number> {
    return this.prisma.product.count({
      where: { active: true, modelFileKey: null },
    });
  }

  /**
   * The public catalog (active only, a piece made in several styles once, as the first of them
   * that matches), or every product for the dashboard.
   */
  async list(query: ProductListQuery, activeOnly: boolean) {
    const asked: Prisma.ProductWhereInput = {
      ...(activeOnly
        ? { active: true }
        : query.active !== undefined
          ? { active: query.active }
          : {}),
      ...(query.q ? { name: { contains: query.q, mode: 'insensitive' } } : {}),
      ...(query.material ? { material: { code: query.material } } : {}),
      ...(query.category ? { category: { slug: query.category } } : {}),
      ...(query.model === 'with'
        ? { modelFileKey: { not: null } }
        : query.model === 'without'
          ? { modelFileKey: null }
          : {}),
      // Made from the customer's logo: a logo keychain, or their logo standing (pieces that only
      // also take a logo, like a standing initial, are with the names).
      ...(query.design === 'logo'
        ? {
            OR: [
              { textOwnLogo: true, textStyle: 'KEYCHAIN' as const },
              { textStyle: 'STANDING_LOGO' as const },
            ],
          }
        : query.design === 'figure'
          ? { likeness: true }
          : query.design === 'yours'
            ? {
                OR: [
                  { textStyle: { not: null } },
                  // A slot customers may change (jsonb containment: any element with it).
                  { designSlots: { array_contains: [{ editable: true }] } },
                  // A style of a family (a figure): made theirs by its style and colours.
                  { family: { not: null } },
                ],
              }
            : {}),
    };
    const where: Prisma.ProductWhereInput = activeOnly
      ? {
          AND: [
            asked,
            {
              OR: [
                { family: null },
                { id: { in: await this.firstStyles(asked) } },
              ],
            },
          ],
        }
      : asked;
    return keysetPage<ConfigurableProduct>(
      {
        sortField: query.sort,
        kind: query.sort === 'name' ? 'string' : 'date',
        order: query.order,
        limit: query.limit,
        cursor: query.cursor,
        valueOf: (row) => row[query.sort],
      },
      ({ after, orderBy, take }) =>
        this.prisma.product.findMany({
          where: { AND: [where, after as Prisma.ProductWhereInput] },
          orderBy: orderBy as Prisma.ProductOrderByWithRelationInput[],
          take,
          include: withConfiguration,
        }),
    );
  }

  findActiveBySlug(slug: string): Promise<ConfigurableProduct | null> {
    return this.prisma.product.findFirst({
      where: { slug, active: true },
      include: withConfiguration,
    });
  }

  /** The first style of each piece among the products asked for. */
  private async firstStyles(asked: Prisma.ProductWhereInput) {
    const first = await this.prisma.product.findMany({
      where: { AND: [asked, { family: { not: null } }] },
      orderBy: STYLE_ORDER,
      distinct: ['family', 'familyGroup'],
      select: { id: true },
    });
    return first.map((p) => p.id);
  }

  /** The styles the shop shows of these pieces (a family's group each), in their order. */
  async styles(
    pieces: readonly { family: string | null; familyGroup: string | null }[],
  ): Promise<ConfigurableProduct[]> {
    const of = pieces.flatMap(({ family, familyGroup }) =>
      family === null ? [] : [{ family, familyGroup }],
    );
    if (of.length === 0) return [];
    return this.prisma.product.findMany({
      where: { OR: of, active: true },
      orderBy: STYLE_ORDER,
      include: withConfiguration,
    });
  }

  findActive(id: string): Promise<ConfigurableProduct | null> {
    return this.prisma.product.findFirst({
      where: { id, active: true },
      include: withConfiguration,
    });
  }

  /** The products chosen for the home page's bed, in bed order (visible, with a model). */
  plate(): Promise<ConfigurableProduct[]> {
    return this.prisma.product.findMany({
      where: {
        plateOrder: { not: null },
        active: true,
        modelFileKey: { not: null },
      },
      orderBy: { plateOrder: 'asc' },
      include: withConfiguration,
    });
  }

  /** Stand-ins while nothing is chosen: the newest visible products with a model. */
  newestWithModels(take: number): Promise<ConfigurableProduct[]> {
    return this.prisma.product.findMany({
      where: { active: true, modelFileKey: { not: null } },
      orderBy: { createdAt: 'desc' },
      take,
      include: withConfiguration,
    });
  }

  /** Replaces the bed's line-up in one transaction (positions are unique). */
  async setPlate(productIds: readonly string[]): Promise<void> {
    await this.prisma.$transaction([
      this.prisma.product.updateMany({
        where: { plateOrder: { not: null } },
        data: { plateOrder: null },
      }),
      ...productIds.map((id, i) =>
        this.prisma.product.update({
          where: { id },
          data: { plateOrder: i + 1 },
        }),
      ),
    ]);
  }

  /** Every product, visible or not, oldest first (the catalog export). */
  all(): Promise<ConfigurableProduct[]> {
    return this.prisma.product.findMany({
      orderBy: { createdAt: 'asc' },
      include: withConfiguration,
    });
  }

  /** Visible or not (the dashboard and the catalog importer). */
  findBySlug(slug: string): Promise<ConfigurableProduct | null> {
    return this.prisma.product.findUnique({
      where: { slug },
      include: withConfiguration,
    });
  }

  /** How many of these values belong to the group (a personalised product's default colours). */
  valuesInGroup(groupId: string, ids: readonly string[]): Promise<number> {
    return this.prisma.optionValue.count({
      where: { groupId, id: { in: [...ids] } },
    });
  }

  /** How many switched-on colours an option group has (a personalised product's colours). */
  colourCount(groupId: string): Promise<number> {
    return this.prisma.optionValue.count({
      where: { groupId, active: true, group: { active: true } },
    });
  }

  /** Whether a model file is a generated sample (a personalised product's "Forgea"). */
  async isSampleModel(key: string): Promise<boolean> {
    return (
      (await this.prisma.upload.count({
        where: {
          storageKey: key,
          originalName: { in: [...SAMPLE_MODEL_NAMES] },
        },
      })) > 0
    );
  }

  setModel(id: string, key: string): Promise<ConfigurableProduct> {
    return this.prisma.product.update({
      where: { id },
      data: { modelFileKey: key },
      include: withConfiguration,
    });
  }

  /** A material's price per gram, for pricing a product being edited. */
  /** A material's code (a variant's colours are matched to reels of its filament). */
  materialCode(id: string) {
    return this.prisma.material.findUnique({
      where: { id },
      select: { code: true },
    });
  }

  material(id: string) {
    return this.prisma.material.findUnique({
      where: { id },
      select: {
        pricePerGram: true,
        densityGPerCm3: true,
        gramsPerHour: true,
      },
    });
  }

  /** The filaments named, each with what a gram of it costs (its own price, else its material's). */
  async filaments(
    ids: readonly string[],
  ): Promise<Map<string, { pricePerGram: string }>> {
    const rows = await this.prisma.stockItem.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        pricePerGram: true,
        material: { select: { pricePerGram: true } },
      },
    });
    return new Map(
      rows.map((f) => [
        f.id,
        {
          pricePerGram: (f.pricePerGram ?? f.material.pricePerGram).toString(),
        },
      ]),
    );
  }

  /** A group parts are recoloured from: its switched-on colours that have a swatch. */
  partColours(groupId: string) {
    return this.prisma.optionGroup.findFirst({
      where: { id: groupId, active: true, kind: OptionKind.CHOICE },
      select: {
        values: {
          where: { active: true, swatchHex: { not: null } },
          select: { label: true, swatchHex: true, stockItemId: true },
        },
      },
    });
  }

  /** The shop's colours (option values with a swatch, switched on), for matching a file's. */
  async swatches(): Promise<{ label: string; swatchHex: string }[]> {
    const values = await this.prisma.optionValue.findMany({
      where: {
        active: true,
        swatchHex: { not: null },
        group: { active: true },
      },
      select: { label: true, swatchHex: true },
      orderBy: [{ sortOrder: 'asc' }, { label: 'asc' }],
    });
    return values.flatMap((v) =>
      v.swatchHex ? [{ label: v.label, swatchHex: v.swatchHex }] : [],
    );
  }

  findById(id: string): Promise<ConfigurableProduct | null> {
    return this.prisma.product.findUnique({
      where: { id },
      include: withConfiguration,
    });
  }

  /** The groups' kinds and values, to check a product's option set-up before saving it. */
  optionGroups(ids: readonly string[]) {
    return this.prisma.optionGroup.findMany({
      where: { id: { in: [...ids] } },
      select: {
        id: true,
        name: true,
        kind: true,
        values: { select: { id: true, materialId: true } },
      },
    });
  }

  /** How many of these filaments are on the shelf. */
  countStockItems(ids: readonly string[]): Promise<number> {
    return this.prisma.stockItem.count({ where: { id: { in: [...ids] } } });
  }

  async create(
    dto: SaveProductDto,
    slicedFile: boolean,
    printFiles: readonly ProductPrintFileView[],
  ): Promise<ConfigurableProduct> {
    return this.prisma.product.create({
      data: {
        ...(await this.keptOfModel(dto)),
        ...fields(dto),
        slicedFile,
        printFiles: { create: printFiles.map(printFileRow) },
        ...optionRows(dto),
        sizes: {
          create: dto.sizes.map((size, i) => ({
            ...sizeRow(size, i),
            colours: { create: sizeColourRows(size) },
          })),
        },
        colours: { create: dto.colours.map(colourRow) },
        extraCosts: { create: dto.extraCosts.map(extraCostRow) },
        components: { create: dto.components.map(componentRow) },
        lightFilaments: { create: lightFilamentRows(dto) },
      },
      include: withConfiguration,
    });
  }

  /** A copy of a product keeps its model, so what that model takes to print and its looks too. */
  private async keptOfModel({
    modelFileKey,
    printProfile,
    looks,
  }: SaveProductDto) {
    if (!modelFileKey || printProfile || looks) return {};
    const same = await this.prisma.product.findFirst({
      where: { modelFileKey, printProfile: { not: Prisma.DbNull } },
      select: { printProfile: true, looks: true },
    });
    if (!same) return {};
    return {
      printProfile: same.printProfile as Prisma.InputJsonObject,
      ...(same.looks ? { looks: same.looks as Prisma.InputJsonArray } : {}),
    };
  }

  /** The parts and products chosen as components, as they are costed. */
  async components(
    chosen: readonly { partId?: string; componentId?: string }[],
  ) {
    const ids = (pick: (c: (typeof chosen)[number]) => string | undefined) =>
      chosen.flatMap((c) => pick(c) ?? []);
    const [parts, products] = await Promise.all([
      this.prisma.part.findMany({
        where: { id: { in: ids((c) => c.partId) } },
        select: { id: true, name: true, unit: true, unitCost: true },
      }),
      this.prisma.product.findMany({
        where: { id: { in: ids((c) => c.componentId) } },
        select: {
          ...withComponents.include.component.select,
          textStyle: true,
          components: {
            select: {
              componentId: true,
              ...withComponents.include.component.select.components.select,
            },
          },
        },
      }),
    ]);
    return {
      parts: new Map(parts.map((p) => [p.id, p])),
      products: new Map(products.map((p) => [p.id, p])),
    };
  }

  /** Printed products whose parts nobody read or typed yet, with the files that may say them. */
  withoutParts() {
    return this.prisma.product.findMany({
      where: { printed: true, textStyle: null, printParts: { equals: [] } },
      select: {
        id: true,
        name: true,
        modelFileKey: true,
        materialId: true,
        printFiles: {
          orderBy: { sortOrder: 'asc' },
          select: { fileKey: true, name: true },
        },
      },
    });
  }

  async setParts(id: string, parts: readonly ProductPart[]): Promise<void> {
    await this.prisma.product.updateMany({
      where: { id, printParts: { equals: [] } },
      data: { printParts: parts as unknown as Prisma.InputJsonValue },
    });
  }

  /** Everything a product may be made of. */
  async componentChoices() {
    const [parts, products] = await Promise.all([
      this.prisma.part.findMany({
        where: { active: true },
        orderBy: { name: 'asc' },
        select: { id: true, name: true, unit: true, unitCost: true },
      }),
      this.prisma.product.findMany({
        where: { textStyle: null, components: { none: { partId: null } } },
        orderBy: { name: 'asc' },
        select: withComponents.include.component.select,
      }),
    ]);
    return { parts, products };
  }

  /** Whether something is made of it. */
  async isComponent(id: string): Promise<boolean> {
    return (
      (await this.prisma.productComponent.count({
        where: { componentId: id },
      })) > 0
    );
  }

  /** Replaces the product's fields and its whole option set-up in one transaction. */
  update(
    id: string,
    dto: SaveProductDto,
    slicedFile: boolean,
    printFiles: readonly ProductPrintFileView[],
  ): Promise<ConfigurableProduct> {
    return this.prisma.$transaction(async (tx) => {
      // A print profile and looks are its model's: another model has none until it is given them.
      await tx.product.updateMany({
        where: { id, modelFileKey: { not: dto.modelFileKey ?? null } },
        data: { printProfile: Prisma.DbNull, looks: Prisma.DbNull },
      });
      await tx.productPrintFile.deleteMany({ where: { productId: id } });
      await tx.productOptionValue.deleteMany({ where: { productId: id } });
      await tx.productOptionGroup.deleteMany({ where: { productId: id } });
      await tx.productColour.deleteMany({ where: { productId: id } });
      await tx.productExtraCost.deleteMany({ where: { productId: id } });
      await tx.productComponent.deleteMany({ where: { productId: id } });
      await tx.productLightFilament.deleteMany({ where: { productId: id } });
      // Sizes keep their ids (matched by name), so carts holding one still find it.
      const labels = dto.sizes.map((s) => s.label);
      await tx.productSize.deleteMany({
        where: { productId: id, label: { notIn: labels } },
      });
      await tx.productSize.updateMany({
        where: { productId: id },
        data: { isDefault: false },
      });
      for (const [i, size] of dto.sizes.entries()) {
        await tx.productSize.upsert({
          where: { productId_label: { productId: id, label: size.label } },
          create: {
            productId: id,
            ...sizeRow(size, i),
            colours: { create: sizeColourRows(size) },
          },
          update: {
            ...sizeRow(size, i),
            colours: { deleteMany: {}, create: sizeColourRows(size) },
          },
        });
      }
      return tx.product.update({
        where: { id },
        data: {
          ...fields(dto),
          slicedFile,
          ...optionRows(dto),
          colours: { create: dto.colours.map(colourRow) },
          printFiles: { create: printFiles.map(printFileRow) },
          extraCosts: { create: dto.extraCosts.map(extraCostRow) },
          components: { create: dto.components.map(componentRow) },
          lightFilaments: { create: lightFilamentRows(dto) },
        },
        include: withConfiguration,
      });
    });
  }
}

const extraCostRow = (
  e: SaveProductDto['extraCosts'][number],
  sortOrder: number,
) => ({ label: e.label, amount: e.amount, sortOrder });

const componentRow = (
  c: SaveProductDto['components'][number],
  sortOrder: number,
) => ({
  partId: c.partId ?? null,
  componentId: c.componentId ?? null,
  quantity: c.quantity,
  sortOrder,
});

const fields = (dto: SaveProductDto) => ({
  slug: dto.slug,
  name: dto.name,
  description: dto.description,
  categoryId: dto.categoryId ?? null,
  materialId: dto.materialId,
  // Bought or put together: nothing printed.
  printed: dto.printed,
  printParts: (dto.printed
    ? dto.printParts
    : []) as unknown as Prisma.InputJsonValue,
  grams: dto.printed ? dto.grams : '0',
  printHours: dto.printed ? dto.printHours : '0',
  isCustom: dto.isCustom,
  designer: dto.designer ?? null,
  active: dto.active,
  studioOnly: dto.studioOnly ?? false,
  modelFileKey: dto.modelFileKey ?? null,
  imageKeys: dto.imageKeys,
  sizeXcm: dto.sizeXcm ?? null,
  sizeYcm: dto.sizeYcm ?? null,
  sizeZcm: dto.sizeZcm ?? null,
  // Personalised text: all its settings, or none (a regular product).
  textStyle: dto.text?.style ?? null,
  textMaxChars: dto.text?.maxChars ?? null,
  textHeightMm: dto.text?.letterHeightMm ?? null,
  textDepthMm: dto.text?.letterDepthMm ?? null,
  textBaseMm: dto.text?.baseDepthMm ?? null,
  textMaxWidthMm: dto.text?.maxWidthMm ?? null,
  textColourGroupId: dto.text?.colourGroupId ?? null,
  textExtraColourPrice: dto.text?.extraColourPrice ?? '0',
  textSizesMm: dto.text?.sizesMm ?? [],
  textDefaultColourId: dto.text?.defaultColourId ?? null,
  textDefaultBaseId: dto.text?.defaultBaseColourId ?? null,
  textDefaultAccentId: dto.text?.defaultAccentColourId ?? null,
  // Decorations belong to a big initial (required) and a standing initial (its looks: a girl's
  // or a boy's; none: every look) only (CHECK).
  textDecor:
    dto.text?.style === 'INITIAL_NAME' || dto.text?.style === 'STANDING_INITIAL'
      ? (dto.text.decor ?? null)
      : null,
  // Shapes belong to name keychains; logos to them and to pieces designed freely.
  textShapes: dto.text?.style === 'KEYCHAIN' ? dto.text.shapes : [],
  textLogoIds: takesLogos(dto.text?.style) ? dto.text!.logoIds : [],
  textSample: dto.text?.sample?.trim() || null,
  textOwnLogo: takesLogos(dto.text?.style)
    ? (dto.text!.ownLogo ?? false)
    : false,
  profitKind: dto.profitKind ?? null,
  profitValue: dto.profitKind ? (dto.profitValue ?? null) : null,
  priceOverride: dto.priceOverride ?? null,
  priceLinesOff: dto.priceLinesOff,
  // Kept only while a part is recoloured by customers, or text and logos print in its colours.
  partColourGroupId:
    dto.colours.some((c) => c.part) || dto.slots.length > 0
      ? (dto.partColourGroupId ?? null)
      : null,
  // The reels one print takes: only where customers choose its colours.
  likeness: dto.likeness ?? false,
  // Not said: as it is, until its model is another one (`update`).
  ...(dto.printProfile
    ? { printProfile: dto.printProfile as unknown as Prisma.InputJsonObject }
    : {}),
  ...(dto.looks
    ? { looks: dto.looks as unknown as Prisma.InputJsonArray }
    : {}),
  maxColours: dto.colours.some((c) => c.part) ? (dto.maxColours ?? null) : null,
  family: dto.family?.name ?? null,
  familyGroup: dto.family?.group || null,
  familyLabel: dto.family?.label ?? null,
  // As checked by DesignSlots.check (ProductsService).
  designSlots: dto.slots as unknown as Prisma.InputJsonValue,
  // As checked by ProductsService.checkLight; its reels are rows (lightFilaments).
  light: dto.light
    ? ({
        glow: dto.light.glow.map((g) => ({ part: g.part, colour: g.colour })),
        panel: dto.light.panel
          ? {
              ...dto.light.panel,
              placement: {
                origin: dto.light.panel.placement.origin,
                normal: dto.light.panel.placement.normal,
                up: dto.light.panel.placement.up,
              },
              replaces: dto.light.panel.replaces ?? null,
            }
          : null,
      } as unknown as Prisma.InputJsonObject)
    : Prisma.DbNull,
});

const lightFilamentRows = (dto: SaveProductDto) =>
  (dto.light?.filaments ?? []).map((f) => ({
    role: f.role,
    stockItemId: f.stockItemId,
  }));

const printFileRow = (f: ProductPrintFileView, sortOrder: number) => ({
  fileKey: f.fileKey,
  name: f.name,
  grams: f.grams,
  printHours: f.printHours,
  // The API's own snapshot of the file: plain data.
  details: {
    colours: f.colours,
    setup: { ...f.setup },
  } as unknown as Prisma.InputJsonObject,
  sortOrder,
});

const colourRow = (
  c: SaveProductDto['colours'][number],
  sortOrder: number,
) => ({
  colour: c.colour,
  hex: c.hex,
  grams: c.grams,
  part: c.part || null,
  // Only a part starts somewhere.
  startsAs: (c.part && c.startsAs) || null,
  choices: (c.part && c.choices) || [],
  shownOption: (c.part && c.shownFor?.option) || null,
  shownValues: (c.part && c.shownFor?.values) || [],
  stockItemId: c.stockItemId ?? null,
  sortOrder,
});

/**
 * A size as saved: a variant also with its print file read by the API and its colours linked
 * to reels (`ProductsService.variantsOf`).
 */
export type VariantSize = SaveProductDto['sizes'][number] & {
  printFile?: PrintFile | null;
  colours?: readonly {
    colour: string;
    hex: string;
    grams: string;
    stockItemId: string | null;
  }[];
};

const sizeRow = (s: VariantSize, sortOrder: number) => ({
  label: s.label,
  sizeXcm: s.sizeXcm,
  sizeYcm: s.sizeYcm,
  sizeZcm: s.sizeZcm,
  grams: s.grams,
  printHours: s.printHours,
  isDefault: s.isDefault,
  sortOrder,
  materialId: s.materialId ?? null,
  finish: s.finish ?? null,
  finishColour: s.finish === 'ONE_COLOUR' ? (s.finishColour ?? null) : null,
  printFile: s.printFile
    ? (s.printFile as unknown as Prisma.InputJsonValue)
    : Prisma.DbNull,
});

const sizeColourRows = (s: VariantSize) =>
  (s.colours ?? []).map((c, sortOrder) => ({
    colour: c.colour,
    hex: c.hex,
    grams: c.grams,
    stockItemId: c.stockItemId,
    sortOrder,
  }));

const optionRows = (dto: SaveProductDto) => ({
  optionGroups: {
    create: dto.options.map((o, sortOrder) => ({
      groupId: o.groupId,
      required: o.required,
      sortOrder,
    })),
  },
  optionValues: {
    create: dto.options.flatMap((o) =>
      o.valueIds.map((valueId) => ({
        valueId,
        isDefault: valueId === o.defaultValueId,
      })),
    ),
  },
});

/** Name keychains and pieces designed freely offer logos (the studio's, or the customer's). */
function takesLogos(style: TextStyle | undefined): boolean {
  return (
    style === 'KEYCHAIN' ||
    (style !== undefined && BOARD_STYLES.includes(style))
  );
}
