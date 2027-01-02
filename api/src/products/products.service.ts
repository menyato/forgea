import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { averagePricePerGram, PricingError, quoteWith } from '@forgea/pricing';
import type {
  AdminProduct,
  ComponentChoices,
  ProductPart,
  AdminProductListItem,
  HomePlate,
  OptionSelection,
  Page,
  PricePreview,
  PrintFile,
  PrintFilesTotal,
  PrintSetup,
  ProductDetail,
  ProductListItem,
  ProductPiece,
  ProductPrintFileView,
  QuotableProduct,
  QuotableSize,
  DesignMeasurement,
  TextDesignInput,
} from '@forgea/types';
import type {
  ReadPartsDto,
  PricePreviewDto,
  PrintFilesDto,
  ProductListQuery,
  LightChoiceDto,
  SaveProductDto,
  SlotChoiceDto,
} from '@forgea/validation';
import {
  PRODUCT_SIZE_GROUP_ID,
  coloursUsed,
  isProductLooks,
  pieceName,
  reelForColour,
  shownColours,
  startingChoice,
} from '@forgea/types';
import { toPage } from '../common/pagination/keyset.js';
import { Prisma } from '../generated/prisma/client.js';
import {
  OptionKind,
  ProfitKind,
  SizeFinish,
  UploadPurpose,
} from '../generated/prisma/enums.js';
import { PricingService } from '../pricing/pricing.service.js';
import { DesignSlots } from '../text-studio/design-slots.js';
import { TextStudio } from '../text-studio/text-studio.service.js';
import { UploadsService } from '../uploads/uploads.service.js';
import {
  type ConfigurableProduct,
  componentCost,
  type CostedComponent,
  extraCostOf,
  fixedChoice,
  priceLinesOffOf,
  ProductConfigurator,
  profitOf,
  sizeLabel,
  withExtra,
  shownForOf,
} from './product-configurator.js';
import { ModelFileInfoService } from './model-file-info.js';
import { ProductsRepository, type VariantSize } from './products.repository.js';
import { StockService } from '../stock/stock.service.js';
import { LightPanelsService } from '../light-panels/light-panels.service.js';
import { lightView } from '../light-panels/product-light.js';
import { studioDay } from '../common/studio-day.js';

/** The home page's bed: a centre and four corners. */
const PLATE_SIZE = 5;

type Styled = Pick<
  ConfigurableProduct,
  'family' | 'familyGroup' | 'familyLabel'
>;

const samePiece = (a: Styled, b: Styled) =>
  a.family !== null && a.family === b.family && a.familyGroup === b.familyGroup;

/** What several styles of one piece are together; one alone is a product like any other. */
const pieceOf = (styles: readonly Styled[]): ProductPiece | null => {
  const [first] = styles;
  return first?.family && styles.length > 1
    ? {
        name: pieceName({ name: first.family, group: first.familyGroup }),
        styles: styles.map((s) => s.familyLabel!),
      }
    : null;
};

@Injectable()
export class ProductsService {
  constructor(
    private readonly products: ProductsRepository,
    private readonly pricing: PricingService,
    private readonly configurator: ProductConfigurator,
    private readonly uploads: UploadsService,
    private readonly studio: TextStudio,
    private readonly files: ModelFileInfoService,
    private readonly slots: DesignSlots,
    private readonly stock: StockService,
    private readonly lightPanels: LightPanelsService,
  ) {}

  /** The public catalog, each product priced by the engine (cost inputs never leave the API). */
  async list(query: ProductListQuery): Promise<Page<ProductListItem>> {
    const [page, calculator] = await Promise.all([
      this.products.list(query, true),
      this.pricing.costCalculator(),
    ]);
    const styles = await this.products.styles(page.rows);
    const priceOf = (p: ConfigurableProduct) =>
      this.configurator.unitPrice(calculator, p, this.configurator.starting(p));
    return toPage(page, (p) => {
      const its = styles.filter((s) => samePiece(s, p));
      return {
        ...this.summary(p),
        piece: pieceOf(its),
        // A piece in several styles starts at the lowest of their prices.
        price: its
          .map(priceOf)
          .reduce((a, b) => (Number(b) < Number(a) ? b : a), priceOf(p)),
      };
    });
  }

  /** The home page's bed: the owner's choice, or the newest models until there is one. */
  async plate(): Promise<HomePlate> {
    const chosen = await this.products.plate();
    const products =
      chosen.length > 0
        ? chosen
        : await this.products.newestWithModels(PLATE_SIZE);
    const calculator = await this.pricing.costCalculator();
    return {
      chosen: chosen.length > 0,
      products: products.map((p) => ({
        ...this.summary(p),
        price: this.configurator.unitPrice(
          calculator,
          p,
          this.configurator.starting(p),
        ),
      })),
    };
  }

  /** Only products with a 3D model can stand on the bed. */
  async setPlate(productIds: readonly string[]): Promise<HomePlate> {
    for (const id of productIds) {
      const p = await this.products.findById(id);
      if (!p) throw new NotFoundException('Product not found');
      if (!p.modelFileKey) {
        throw new BadRequestException(
          `"${p.name}" has no 3D model to show on the bed`,
        );
      }
    }
    await this.products.setPlate(productIds);
    return this.plate();
  }

  /** A product page: the options to choose, the 3D model, the starting price. */
  async detail(slug: string): Promise<ProductDetail> {
    const p = await this.products.findActiveBySlug(slug);
    if (!p) throw new NotFoundException('Product not found');
    const [calculator, styles] = await Promise.all([
      this.pricing.costCalculator(),
      this.products.styles([p]),
    ]);
    return {
      ...this.summary(p),
      piece: pieceOf(styles),
      price: this.configurator.unitPrice(
        calculator,
        p,
        this.configurator.starting(p),
      ),
      isCustom: p.isCustom,
      designer: p.designer,
      imageKeys: p.imageKeys,
      options: this.configurator.offered(p),
      // One size only: show its measurements; with sizes, each choice shows its own.
      size: p.sizes.length === 0 ? productSize(p) : null,
      text: await this.studio.offer(p),
      slots: await this.slots.offer(p),
      light: lightView(p.light, p.lightFilaments),
      colouring: this.configurator.colouring(p),
      likeness: p.likeness,
      looks: isProductLooks(p.looks) ? p.looks : [],
      styles: styles.map((s) => ({ slug: s.slug, label: s.familyLabel! })),
    };
  }

  /** The unit price for exactly these choices, as the product page updates it live. */
  async price(
    slug: string,
    selections: readonly OptionSelection[],
    design?: TextDesignInput,
    measured?: DesignMeasurement,
    slotChoices: readonly SlotChoiceDto[] = [],
    light?: LightChoiceDto,
  ): Promise<{ unitPrice: string }> {
    const p = await this.products.findActiveBySlug(slug);
    if (!p) throw new NotFoundException('Product not found');
    // Like the cart: a design only for a product that has one.
    if (design && !p.textStyle)
      throw new BadRequestException('This product has no text to design');
    const configuration = withExtra(
      this.configurator.withSlots(
        p,
        this.configurator.configure(p, selections),
        await this.slots.measure(p, slotChoices),
      ),
      (await this.lightPanels.forLine(p, light, false))?.extra,
    );
    // A personalised piece: priced by what it takes, as the browser measured it (or, when it
    // sent no measurement, as the worker does).
    if (p.textStyle && design) {
      const measurement = await this.studio.measure(p, design, measured);
      return {
        unitPrice: this.studio.price(
          await this.pricing.costCalculator(),
          p,
          measurement,
        ),
      };
    }
    return {
      unitPrice: this.configurator.unitPrice(
        await this.pricing.costCalculator(),
        p,
        configuration,
      ),
    };
  }

  // Dashboard

  async manageCounts(): Promise<{ shownWithoutModel: number }> {
    return { shownWithoutModel: await this.products.countShownWithoutModel() };
  }

  async manageList(
    query: ProductListQuery,
  ): Promise<Page<AdminProductListItem>> {
    const [page, calculator] = await Promise.all([
      this.products.list(query, false),
      this.pricing.costCalculator(),
    ]);
    return toPage(page, (p) => ({
      id: p.id,
      slug: p.slug,
      name: p.name,
      category: p.category?.name ?? null,
      material: p.material.code,
      price: this.configurator.unitPrice(
        calculator,
        p,
        this.configurator.starting(p),
      ),
      active: p.active,
      hasModel: p.modelFileKey !== null,
      modelKey: p.modelFileKey,
      previewColor: this.summary(p).previewColor,
      colours: shownColours(
        p.colours,
        p.partColourGroup?.active ? p.partColourGroup.values : null,
      ),
      updatedAt: p.updatedAt.toISOString(),
    }));
  }

  /** `mayPrice`: the caller manages pricing; others don't get its profit, price or extra costs. */
  async manageOne(id: string, mayPrice: boolean): Promise<AdminProduct> {
    const p = await this.products.findById(id);
    if (!p) throw new NotFoundException('Product not found');
    return this.toAdmin(p, mayPrice);
  }

  /** Null when no product has this address (visible or not). */
  async manageBySlug(slug: string): Promise<AdminProduct | null> {
    const p = await this.products.findBySlug(slug);
    return p ? this.toAdmin(p) : null;
  }

  /** `mayPrice`: the caller manages pricing; only they may give a product its own profit. */
  async create(dto: SaveProductDto, mayPrice: boolean): Promise<AdminProduct> {
    if (
      !mayPrice &&
      (dto.profitKind !== undefined ||
        dto.priceOverride !== undefined ||
        dto.extraCosts.length > 0 ||
        dto.priceLinesOff.length > 0)
    )
      throw profitNotYours();
    dto = await this.variantsOf(
      await this.withParts(await this.checkSetup(dto)),
    );
    await this.checkComponents(dto, null);
    return this.saved(
      await this.products.create(
        dto,
        await this.slicedFile(dto),
        await this.printFilesOf(dto),
      ),
      mayPrice,
    );
  }

  /** What every save ends with: the example's model, its picture for the shop's cards. */
  private async saved(
    product: ConfigurableProduct,
    mayPrice: boolean,
  ): Promise<AdminProduct> {
    const p = await this.withSample(product);
    // A light's picture shows the parts it shines through, which are only known now.
    if (p.modelFileKey)
      this.uploads.pictureInBackground(p.modelFileKey, p.light !== null);
    return this.toAdmin(p, mayPrice);
  }

  async update(
    id: string,
    dto: SaveProductDto,
    mayPrice: boolean,
  ): Promise<AdminProduct> {
    if (!mayPrice) {
      // Anyone editing the catalog keeps the product's profit rule as it is. They are not
      // shown it, so a save that says nothing about it means "as it is".
      const current = await this.products.findById(id);
      if (!current) throw new NotFoundException('Product not found');
      const now = profitOf(current);
      if (
        dto.profitKind === undefined &&
        dto.priceOverride === undefined &&
        dto.extraCosts.length === 0 &&
        dto.priceLinesOff.length === 0
      ) {
        dto = {
          ...dto,
          ...(now ? { profitKind: now.kind, profitValue: now.value } : {}),
          ...(current.priceOverride
            ? { priceOverride: current.priceOverride.toFixed(2) }
            : {}),
          extraCosts: current.extraCosts.map((e) => ({
            label: e.label,
            amount: e.amount.toFixed(2),
          })),
          priceLinesOff: priceLinesOffOf(current),
        };
      }
      const asked =
        dto.profitKind !== undefined && dto.profitValue !== undefined
          ? { kind: dto.profitKind, value: dto.profitValue }
          : null;
      if (
        now?.kind !== asked?.kind ||
        (now && asked && !new Prisma.Decimal(now.value).eq(asked.value))
      ) {
        throw profitNotYours();
      }
      // Their own price too.
      const price = current.priceOverride;
      if (
        (price === null) !== (dto.priceOverride === undefined) ||
        (price !== null && !price.eq(dto.priceOverride!))
      ) {
        throw profitNotYours();
      }
      // And its extra costs.
      const same = (a: { label: string; amount: { toString(): string } }[]) =>
        a
          .map(
            (e) =>
              `${e.label}=${new Prisma.Decimal(e.amount.toString()).toFixed(2)}`,
          )
          .join('|');
      if (same(current.extraCosts) !== same(dto.extraCosts))
        throw profitNotYours();
      // And the lines it leaves out.
      const lines = (k: readonly string[]) => [...k].sort().join('|');
      if (lines(priceLinesOffOf(current)) !== lines(dto.priceLinesOff))
        throw profitNotYours();
    }
    dto = await this.variantsOf(
      await this.withParts(await this.checkSetup(dto)),
    );
    await this.checkComponents(dto, id);
    return this.saved(
      await this.products.update(
        id,
        dto,
        await this.slicedFile(dto),
        await this.printFilesOf(dto),
      ),
      mayPrice,
    );
  }

  /** Printed from several files and nobody listed its prints: they are its files'. */
  private async withParts(dto: SaveProductDto): Promise<SaveProductDto> {
    if (!dto.printed || dto.printParts.length > 0 || dto.printFiles.length < 2)
      return dto;
    return {
      ...dto,
      printParts: await this.files.parts(
        dto.printFiles,
        dto.modelFileKey,
        dto.materialId,
      ),
    };
  }

  /** The prints a product is made in, read from its files. */
  readParts(dto: ReadPartsDto): Promise<ProductPart[]> {
    return this.files.parts(dto.files, dto.modelFileKey, dto.materialId);
  }

  /** Every product without parts gets the ones its files say it has (its own stay as they are). */
  async fillParts(): Promise<{ products: string[] }> {
    const filled: string[] = [];
    for (const p of await this.products.withoutParts()) {
      try {
        const parts = await this.files.parts(
          p.printFiles.map((f) => ({ key: f.fileKey, name: f.name })),
          p.modelFileKey ?? undefined,
          p.materialId,
        );
        if (parts.length === 0) continue;
        await this.products.setParts(p.id, parts);
        filled.push(p.name);
      } catch {
        // A file that can't be read any more: that product stays as it is.
      }
    }
    return { products: filled };
  }

  /** Everything a product may be made of, with what one costs. */
  async componentChoices(): Promise<ComponentChoices> {
    const [{ parts, products }, calculator] = await Promise.all([
      this.products.componentChoices(),
      this.pricing.costCalculator(),
    ]);
    return {
      parts: parts.map((p) => ({ ...p, unitCost: p.unitCost.toString() })),
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        unitCost: componentCost(calculator, p),
      })),
    };
  }

  /**
   * What it is made of must exist; a product in it is a plain one (no products of its own, not
   * itself), so a piece is never made of itself. One that isn't printed has nothing to print.
   */
  private async checkComponents(
    dto: SaveProductDto,
    id: string | null,
  ): Promise<void> {
    if (
      !dto.printed &&
      (dto.colours.length > 0 ||
        dto.sizes.length > 0 ||
        dto.printFiles.length > 0 ||
        dto.text)
    )
      throw new BadRequestException(
        'A product that is not printed has no colours, sizes, print files or text',
      );
    if (dto.components.length === 0) return;
    const keys = dto.components.map((c) => c.partId ?? c.componentId);
    if (new Set(keys).size !== keys.length)
      throw new BadRequestException(
        'The same part is listed twice: put how many on one line',
      );
    const { parts, products } = await this.products.components(dto.components);
    for (const c of dto.components) {
      if (c.partId ? !parts.has(c.partId) : !products.has(c.componentId ?? ''))
        throw new BadRequestException('Choose its parts again');
      const p = c.componentId ? products.get(c.componentId) : undefined;
      if (!p) continue;
      if (p.id === id)
        throw new BadRequestException('A product cannot be made of itself');
      if (p.textStyle !== null)
        throw new BadRequestException(
          `${p.name} is made for each customer: it cannot be a part of another product`,
        );
      if (p.components.some((x) => x.componentId))
        throw new BadRequestException(
          `${p.name} is made of other products itself: list those instead`,
        );
    }
    if (
      id &&
      dto.components.some((c) => c.componentId) &&
      (await this.products.isComponent(id))
    )
      throw new BadRequestException(
        'Another product is made of this one: it can only have bought parts',
      );
  }

  /** The components as chosen on the form, costed. */
  private async costed(
    chosen: PricePreviewDto['components'],
  ): Promise<CostedComponent[]> {
    if (!chosen?.length) return [];
    const { parts, products } = await this.products.components(chosen);
    return chosen.map((c) => ({
      quantity: c.quantity,
      part: (c.partId && parts.get(c.partId)) || null,
      component: (c.componentId && products.get(c.componentId)) || null,
    }));
  }

  /** The product takes its sliced 3MF's own grams and time (purge, tower, supports in them). */
  private slicedFile(dto: {
    printed?: boolean;
    modelFileKey?: string | undefined;
    materialId: string;
    grams: string;
    printHours: string;
    printFiles?: { key: string }[];
    printFileKeys?: string[] | undefined;
  }): Promise<boolean> {
    if (dto.printed === false) return Promise.resolve(false);
    return this.files.slicedNumbers(
      dto.modelFileKey,
      dto.materialId,
      dto.grams,
      dto.printHours,
      dto.printFiles?.map((f) => f.key) ?? dto.printFileKeys ?? [],
    );
  }

  /** The filaments a product's colours are printed from; refuses one that isn't on the shelf. */
  private async filamentPrices(
    colours: readonly { stockItemId?: string | undefined }[],
  ): Promise<Map<string, { pricePerGram: string }>> {
    const ids = [
      ...new Set(
        colours.flatMap((c) => (c.stockItemId ? [c.stockItemId] : [])),
      ),
    ];
    if (ids.length === 0) return new Map();
    const found = await this.products.filaments(ids);
    if (found.size !== ids.length)
      throw new BadRequestException(
        "Choose each colour's filament from the stock again",
      );
    return found;
  }

  /**
   * Its sizes as they are kept: a variant with its own sliced file takes the file's grams and
   * time (read by the API, never from the page), and each of its colours is linked to the reel
   * that prints it, as the product editor links a product's colours (`reelForColour`): its
   * price and stock come from there.
   */
  private async variantsOf(dto: SaveProductDto): Promise<SaveProductDto> {
    const keys = dto.sizes.flatMap((s) =>
      s.printFileKey ? [s.printFileKey] : [],
    );
    if (keys.length === 0) return dto;
    await this.uploads.requireClean(keys, UploadPurpose.PRODUCT_MODEL);
    const shelf = await this.stock.filaments(studioDay());
    const sizes: VariantSize[] = [];
    for (const size of dto.sizes) {
      if (!size.printFileKey) {
        sizes.push(size);
        continue;
      }
      const materialId = size.materialId ?? dto.materialId;
      const material = await this.products.materialCode(materialId);
      if (!material) throw new BadRequestException('Choose a material');
      const file = await this.files.printFile(
        size.printFileKey,
        materialId,
        100,
      );
      if (!file.sliced)
        throw new BadRequestException(
          `${size.label}: its file is not sliced. In Bambu Studio, slice it and choose File → Export → Export plate sliced file, then upload that .gcode.3mf`,
        );
      // Colours printed from one reel count once.
      const byColour = new Map<
        string,
        {
          colour: string;
          hex: string;
          grams: Prisma.Decimal;
          stockItemId: string | null;
        }
      >();
      for (const c of file.colours) {
        const reel = reelForColour(c, shelf, material.code);
        const colour = (reel?.colour ?? c.colour).slice(0, 40);
        const had = byColour.get(colour);
        byColour.set(colour, {
          colour,
          hex: (had?.hex ?? c.hex).toLowerCase(),
          grams: (had?.grams ?? new Prisma.Decimal(0)).plus(c.grams),
          stockItemId: had?.stockItemId ?? reel?.id ?? null,
        });
      }
      sizes.push({
        ...size,
        grams: file.grams,
        printHours: file.printHours,
        printFile: file,
        colours: [...byColour.values()]
          .filter((c) => c.grams.gt(0))
          .map((c) => ({ ...c, grams: c.grams.toFixed(2) })),
      });
    }
    return { ...dto, sizes } as SaveProductDto;
  }

  /** The product's print files as they are kept: read from the files, never from the page. */
  private async printFilesOf(
    dto: SaveProductDto,
  ): Promise<ProductPrintFileView[]> {
    if (dto.printFiles.length === 0) return [];
    return (await this.files.printFiles(dto.printFiles, dto.materialId)).files;
  }

  /**
   * Every product a quotation line may be made from, hidden ones too: a piece made for one
   * client is priced and ordered like any other without being in the shop.
   */
  async quotable(): Promise<QuotableProduct[]> {
    const [all, calculator] = await Promise.all([
      this.products.all(),
      this.pricing.costCalculator(),
    ]);
    return all
      .filter((p) => p.textStyle === null && !p.studioOnly)
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        name: p.name,
        price: this.configurator.unitPrice(
          calculator,
          p,
          this.configurator.starting(p),
        ),
        active: p.active,
        isCustom: p.isCustom,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** A product's real sizes with their prices, for a quotation line (hidden products too). */
  async quotableSizes(slug: string): Promise<QuotableSize[]> {
    const p = await this.products.findBySlug(slug);
    if (!p) throw new NotFoundException('Product not found');
    const calculator = await this.pricing.costCalculator();
    return p.sizes.map((size) => ({
      id: size.id,
      label: sizeLabel(size),
      printFile: (size.printFile as unknown as PrintFile | null) ?? null,
      x: size.sizeXcm.toString(),
      y: size.sizeYcm.toString(),
      z: size.sizeZcm.toString(),
      unitPrice: this.configurator.unitPrice(
        calculator,
        p,
        this.configurator.configure(p, [
          { groupId: PRODUCT_SIZE_GROUP_ID, valueId: size.id },
          // Its other required options at their starting choices.
          ...this.configurator
            .starting(p)
            .selections.filter((x) => x.groupId !== PRODUCT_SIZE_GROUP_ID),
        ]),
      ),
    }));
  }

  /** The sliced print files read and added up, for the product being edited. */
  printFilesInfo(dto: PrintFilesDto): Promise<PrintFilesTotal> {
    return this.files.printFiles(dto.files, dto.materialId);
  }

  /**
   * What a product being edited would sell at. The cost breakdown only for whoever manages
   * pricing (it shows the studio's costs); everyone else sees the price.
   */
  async pricePreview(
    dto: PricePreviewDto,
    mayPrice: boolean,
  ): Promise<PricePreview> {
    const material = await this.products.material(dto.materialId);
    if (!material) throw new BadRequestException('Choose a material');
    const profit =
      dto.profitKind !== undefined && dto.profitValue !== undefined
        ? { kind: dto.profitKind, value: dto.profitValue }
        : null;
    const printed = dto.printed !== false;
    const wasteIncluded = printed && (await this.slicedFile(dto));
    const calculator = await this.pricing.costCalculator();
    const components = await this.costed(dto.components);
    // Colours printed from filaments on the shelf cost what those filaments cost.
    const filaments = await this.filamentPrices(dto.colours ?? []);
    const pricePerGram = averagePricePerGram(
      material.pricePerGram.toString(),
      (dto.colours ?? []).map((c) => ({
        grams: c.grams,
        pricePerGram: c.stockItemId
          ? (filaments.get(c.stockItemId)?.pricePerGram ?? null)
          : null,
      })),
    );
    // Priced as everything is (`quoteWith`): one piece, its lines off and extra parts, its own
    // profit rule, and the owner's own price as the shop rounds it with nothing chosen.
    let q;
    try {
      q = quoteWith(
        calculator,
        {
          grams: printed ? dto.grams : '0',
          printHours: printed ? dto.printHours : '0',
          pricePerGram,
          wasteIncluded,
          extraCost: extraCostOf(
            { extraCosts: dto.extraCosts ?? [], components },
            calculator,
          ),
          off: dto.priceLinesOff ?? [],
        },
        1,
        {
          profit,
          ownUnitPrice: dto.priceOverride
            ? calculator.shopPrice(dto.priceOverride)
            : null,
        },
      );
    } catch (error) {
      if (error instanceof PricingError)
        throw new BadRequestException(error.message);
      throw error;
    }
    const machine = q.lines.find((l) => l.key === 'machine')!;
    const printerParts = mayPrice
      ? await this.pricing.printerSplit(machine.amount)
      : null;
    return {
      unitPrice: q.unitPrice,
      calculatedPrice: q.calculatedUnitPrice,
      wasteIncluded,
      breakdown: mayPrice
        ? {
            ...q,
            printerWear: printerParts?.wear ?? null,
            electricity: printerParts?.electricity ?? null,
          }
        : null,
    };
  }

  /**
   * Refuses a set-up the shop couldn't sell: files that aren't accepted uploads, values from
   * another group, a default that isn't offered, a choice group with no choices, or two
   * options that would each switch the material.
   */
  /**
   * A personalised product without a model of its own shows "Forgea" made in its style (its
   * cards, thumbnails, the home page bed), made again when its settings change. A model the
   * owner uploaded is never replaced; a sample that can't be made leaves the product as it is.
   */
  private async withSample(
    p: ConfigurableProduct,
  ): Promise<ConfigurableProduct> {
    if (!p.textStyle) return p;
    if (p.modelFileKey && !(await this.products.isSampleModel(p.modelFileKey)))
      return p;
    const key = await this.studio.sampleModel(p).catch(() => null);
    if (!key || key === p.modelFileKey) return p;
    return this.products.setModel(p.id, key);
  }

  /** The product's set-up checked; its text and logo slots as they will be saved. */
  private async checkSetup(dto: SaveProductDto): Promise<SaveProductDto> {
    if (dto.studioOnly && dto.active)
      throw new BadRequestException(
        'A studio-only product is never sold: untick "Visible in the shop"',
      );
    if (dto.text) {
      if (dto.text.style === 'MONOGRAM' && dto.text.maxChars > 3)
        throw new BadRequestException('Curved initials take up to 3 letters');
      if (dto.text.style === 'INITIAL_NAME' && !dto.text.decor)
        throw new BadRequestException(
          'Choose the decorations around the initial',
        );
      const defaults = [
        ...new Set(
          [
            dto.text.defaultColourId,
            dto.text.defaultBaseColourId,
            dto.text.defaultAccentColourId,
          ].filter((id): id is string => typeof id === 'string'),
        ),
      ];
      if (
        defaults.length &&
        (await this.products.valuesInGroup(
          dto.text.colourGroupId,
          defaults,
        )) !== defaults.length
      )
        throw new BadRequestException(
          'The starting colours must come from the colour group chosen',
        );
      if ((await this.products.colourCount(dto.text.colourGroupId)) === 0)
        throw new BadRequestException(
          'Choose a colour group with at least one colour switched on',
        );
    }
    if (
      dto.profitKind === ProfitKind.PERCENT &&
      new Prisma.Decimal(dto.profitValue ?? '0').gt(1000)
    ) {
      throw new BadRequestException('A profit can be at most 1000%');
    }
    const measured = [dto.sizeXcm, dto.sizeYcm, dto.sizeZcm].filter(Boolean);
    if (measured.length % 3 !== 0) {
      throw new BadRequestException(
        'Give all three measurements (width, depth, height) or none',
      );
    }
    const labels = dto.sizes.map((s) => s.label.toLowerCase());
    if (new Set(labels).size !== labels.length) {
      throw new BadRequestException('Two sizes have the same name');
    }
    // Customers tell sizes apart by their measurements alone; variants (their own material or
    // file) and finishes by their name, so two of them may share a size.
    const measures = dto.sizes
      .filter((s) => !s.materialId && !s.printFileKey && !s.finish)
      .map(
        (s) => `${Number(s.sizeXcm)}×${Number(s.sizeYcm)}×${Number(s.sizeZcm)}`,
      );
    if (new Set(measures).size !== measures.length) {
      throw new BadRequestException('Two sizes have the same measurements');
    }
    if (dto.sizes.filter((s) => s.isDefault).length > 1) {
      throw new BadRequestException('Only one size can be the default');
    }
    // Two parts customers recolour may start in one colour; any other colour is listed once.
    const colours = dto.colours
      .filter((c) => !c.part)
      .map((c) => c.colour.toLowerCase());
    if (new Set(colours).size !== colours.length) {
      throw new BadRequestException('A colour is listed twice');
    }
    if (dto.colours.length > 0) {
      // They are the product's grams split by colour: they must add up (to a gram).
      const sum = dto.colours.reduce(
        (n, c) => n.plus(c.grams),
        new Prisma.Decimal(0),
      );
      if (sum.minus(dto.grams).abs().gt(1)) {
        throw new BadRequestException(
          `The colours add up to ${sum.toFixed(1)} g; the product takes ${dto.grams} g`,
        );
      }
    }
    await this.checkParts(dto);
    await this.filamentPrices(dto.colours);
    if (dto.modelFileKey) {
      await this.uploads.requireClean(
        [dto.modelFileKey],
        UploadPurpose.PRODUCT_MODEL,
      );
    }
    await this.uploads.requireClean(dto.imageKeys, UploadPurpose.PRODUCT_IMAGE);

    const ids = dto.options.map((o) => o.groupId);
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException('An option group is listed twice');
    }
    const groups = new Map(
      (await this.products.optionGroups(ids)).map((g) => [g.id, g]),
    );
    let materialGroups = 0;
    for (const o of dto.options) {
      const group = groups.get(o.groupId);
      if (!group) throw new BadRequestException('Unknown option group');
      if (group.kind === OptionKind.TEXT) {
        if (o.valueIds.length > 0 || o.defaultValueId) {
          throw new BadRequestException(`${group.name} is a text option`);
        }
        continue;
      }
      const own = new Map(group.values.map((v) => [v.id, v]));
      if (o.valueIds.length === 0) {
        throw new BadRequestException(`Pick at least one ${group.name}`);
      }
      if (o.valueIds.some((id) => !own.has(id))) {
        throw new BadRequestException(
          `A value does not belong to ${group.name}`,
        );
      }
      if (o.defaultValueId && !o.valueIds.includes(o.defaultValueId)) {
        throw new BadRequestException(
          `The default ${group.name} must be one of the offered values`,
        );
      }
      if (o.valueIds.some((id) => own.get(id)?.materialId)) materialGroups++;
    }
    if (materialGroups > 1) {
      throw new BadRequestException('Only one option can change the material');
    }
    if (dto.text?.style === 'KEYCHAIN')
      await this.slots.checkLogos(dto.text.logoIds);
    const slots = await this.slots.check(dto.slots, [
      dto.partColourGroupId,
      dto.text?.colourGroupId,
    ]);
    await this.checkLight(dto);
    return { ...dto, slots };
  }

  /**
   * A product that lights up: its panel's ways and print speeds set, each colour role on its
   * own reel (one each, a reel on the shelf with filament of its own look), the print part it
   * replaces one of the product's.
   */
  private async checkLight(dto: SaveProductDto): Promise<void> {
    const light = dto.light;
    if (!light) return;
    const roles = light.filaments.map((f) => f.role);
    if (new Set(roles).size !== roles.length)
      throw new BadRequestException(
        'Give each colour of the panel one filament',
      );
    const reels = light.filaments.map((f) => f.stockItemId);
    if (new Set(reels).size !== reels.length)
      throw new BadRequestException(
        'Each colour of the panel needs a filament of its own',
      );
    if ((await this.products.countStockItems(reels)) !== reels.length)
      throw new BadRequestException('Choose the panel\u2019s filaments again');
    const panel = light.panel;
    if (!panel) return;
    if (!roles.includes('WHITE'))
      throw new BadRequestException('A panel needs its white filament');
    if (
      panel.replaces &&
      !dto.printParts.some((part) => part.name === panel.replaces)
    )
      throw new BadRequestException(
        `The panel replaces "${panel.replaces}", which is not one of the product\u2019s prints`,
      );
    const [nx, ny, nz] = panel.placement.normal;
    if (Math.hypot(nx, ny, nz) < 0.5)
      throw new BadRequestException('Place the panel on the model again');
  }

  /**
   * Parts customers recolour: each named once (and not like another option), each a different
   * file colour, from a colour group the shop offers, starting in one of its colours.
   */
  private async checkParts(dto: SaveProductDto): Promise<void> {
    if (dto.colours.some((c) => c.part === ''))
      throw new BadRequestException(
        'Name each colour customers choose (e.g. Body)',
      );
    const parts = dto.colours.filter((c) => c.part);
    if (parts.length === 0) {
      if (dto.sizes.some((s) => s.finish))
        throw new BadRequestException(
          'A finish needs parts customers recolour: name one on the colours first',
        );
      return;
    }
    const names = parts.map((c) => c.part!.toLowerCase());
    if (new Set(names).size !== names.length)
      throw new BadRequestException('Two parts have the same name');
    if (new Set(parts.map((c) => c.hex.toLowerCase())).size !== parts.length)
      throw new BadRequestException(
        'Two parts customers recolour share a file colour',
      );
    if (!dto.partColourGroupId)
      throw new BadRequestException(
        'Choose the colours customers pick parts in',
      );
    const group = await this.products.partColours(dto.partColourGroupId);
    if (!group || group.values.length === 0)
      throw new BadRequestException(
        'Choose a colour group with colours switched on, each with a swatch',
      );
    const taken = new Set(
      [
        'size',
        ...(
          await this.products.optionGroups(dto.options.map((o) => o.groupId))
        ).map((g) => g.name),
      ].map((n) => n.toLowerCase()),
    );
    const clash = parts.find((c) => taken.has(c.part!.toLowerCase()));
    if (clash)
      throw new BadRequestException(
        `"${clash.part}" is already an option of this product: name the part differently`,
      );
    const offered = new Set(group.values.map((v) => v.label.toLowerCase()));
    const finish = dto.sizes.find(
      (s) =>
        s.finish === SizeFinish.ONE_COLOUR &&
        !group.values.some((v) => v.label === s.finishColour),
    );
    if (finish)
      throw new BadRequestException(
        `${finish.label}: ${finish.finishColour} isn't one of the colours customers pick from`,
      );
    for (const c of parts) {
      const unknown = c.choices?.find((l) => !offered.has(l.toLowerCase()));
      if (unknown)
        throw new BadRequestException(
          `${c.part} comes in ${unknown}, which isn't one of the colours customers pick from`,
        );
      if (
        c.startsAs &&
        c.choices?.length &&
        !c.choices.some((l) => l.toLowerCase() === c.startsAs!.toLowerCase())
      )
        throw new BadRequestException(
          `${c.part} starts as ${c.startsAs}, which isn't one of the colours it comes in`,
        );
    }
    this.checkStart(dto, group.values);
    // A part printed from a filament on the shelf goes by that filament's name: customers
    // then start at the first colour offered.
    const outside = parts.find(
      (c) => !c.stockItemId && !offered.has(c.colour.toLowerCase()),
    );
    if (outside)
      throw new BadRequestException(
        `${outside.part} starts in ${outside.colour}, which isn't one of the colours customers pick from`,
      );
  }

  /** The colours it starts in fit one print, so the page opens on one that can be ordered. */
  private checkStart(
    dto: SaveProductDto,
    values: readonly {
      label: string;
      swatchHex: string | null;
      stockItemId: string | null;
    }[],
  ): void {
    if (!dto.maxColours) return;
    const row = (c: SaveProductDto['colours'][number]) => ({
      ...c,
      stockItemId: c.stockItemId ?? null,
    });
    const used = coloursUsed(
      dto.colours
        .filter((c) => c.part)
        .map((c) => ({ value: startingChoice(values, row(c))!.label })),
      dto.colours
        .filter((c) => !c.part)
        .map((c) => fixedChoice(values, row(c))?.label ?? c.hex.toLowerCase()),
    );
    if (used > dto.maxColours)
      throw new BadRequestException(
        `It starts in ${used} colours; one print takes ${dto.maxColours}`,
      );
  }

  private async toAdmin(
    p: ConfigurableProduct,
    mayPrice = true,
  ): Promise<AdminProduct> {
    const calculator = await this.pricing.costCalculator();
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      categoryId: p.categoryId,
      materialId: p.materialId,
      grams: p.grams.toString(),
      printHours: p.printHours.toString(),
      isCustom: p.isCustom,
      designer: p.designer,
      active: p.active,
      studioOnly: p.studioOnly,
      modelFileKey: p.modelFileKey,
      imageKeys: p.imageKeys,
      text: this.studio.settingsView(p),
      // What the studio earns on it is for whoever manages pricing.
      profit: mayPrice ? profitOf(p) : null,
      priceOverride: mayPrice ? (p.priceOverride?.toFixed(2) ?? null) : null,
      extraCosts: mayPrice
        ? p.extraCosts.map((e) => ({
            label: e.label,
            amount: e.amount.toFixed(2),
          }))
        : [],
      priceLinesOff: mayPrice ? priceLinesOffOf(p) : [],
      printed: p.printed,
      printParts: p.printParts as unknown as ProductPart[],
      components: p.components.map((c) => ({
        partId: c.partId,
        componentId: c.componentId,
        name: c.part?.name ?? c.component?.name ?? '',
        unit: c.part?.unit ?? 'piece',
        quantity: c.quantity.toString(),
        unitCost: !mayPrice
          ? ''
          : c.part
            ? c.part.unitCost.toString()
            : c.component
              ? componentCost(calculator, c.component)
              : '0',
      })),
      colours: p.colours.map((c) => ({
        colour: c.colour,
        hex: c.hex,
        grams: c.grams.toString(),
        part: c.part,
        startsAs: c.startsAs,
        choices: c.choices,
        shownFor: shownForOf(c),
        stockItemId: c.stockItemId,
      })),
      partColourGroupId: p.partColourGroupId,
      maxColours: p.maxColours,
      likeness: p.likeness,
      family:
        p.family && p.familyLabel
          ? { name: p.family, group: p.familyGroup, label: p.familyLabel }
          : null,
      slicedFile: p.slicedFile,
      printFiles: p.printFiles.map(printFileView),
      size: productSize(p),
      sizes: p.sizes.map((s) => ({
        id: s.id,
        label: s.label,
        size: {
          x: s.sizeXcm.toString(),
          y: s.sizeYcm.toString(),
          z: s.sizeZcm.toString(),
        },
        grams: s.grams.toString(),
        printHours: s.printHours.toString(),
        isDefault: s.isDefault,
        materialId: s.materialId,
        printFile: (s.printFile as unknown as PrintFile | null) ?? null,
        finish: s.finish,
        finishColour: s.finishColour,
        colours: s.colours.map((c) => ({
          colour: c.colour,
          hex: c.hex,
          grams: c.grams.toString(),
          reel: c.stockItem ? c.colour : null,
        })),
      })),
      options: p.optionGroups.map((pg) => {
        const values = p.optionValues.filter(
          (v) => v.value.groupId === pg.groupId,
        );
        return {
          groupId: pg.groupId,
          required: pg.required,
          valueIds: values.map((v) => v.valueId),
          defaultValueId: values.find((v) => v.isDefault)?.valueId ?? null,
        };
      }),
      price: this.configurator.unitPrice(
        calculator,
        p,
        this.configurator.starting(p),
      ),
      slots: this.slots.of(p),
      light: lightView(p.light, p.lightFilaments),
    };
  }

  private summary(p: ConfigurableProduct) {
    // Designed on its page: a text studio piece, one with a text or logo place customers fill,
    // or a style of a family (a figure).
    const personalised =
      p.textStyle !== null ||
      p.family !== null ||
      this.slots.of(p).some((s) => s.editable);
    return {
      id: p.id,
      slug: p.slug,
      name: p.name,
      description: p.description,
      material: { code: p.material.code, name: p.material.name },
      category: p.category,
      hasOptions: this.configurator.offered(p).length > 0 || personalised,
      personalised,
      modelKey: p.modelFileKey,
      // A personalised piece shows in the colour its letters start in.
      previewColor: p.textStyle
        ? ((
            p.textColourGroup?.values.find(
              (v) => v.id === p.textDefaultColourId,
            ) ?? p.textColourGroup?.values[0]
          )?.swatchHex ?? null)
        : this.configurator.previewColor(p),
      piece: null,
      createdAt: p.createdAt.toISOString(),
    };
  }
}

/** A kept print file as the dashboard shows it (its details are the API's own snapshot). */
function printFileView(f: {
  fileKey: string;
  name: string;
  grams: { toFixed(digits: number): string };
  printHours: { toFixed(digits: number): string };
  details: unknown;
}): ProductPrintFileView {
  const details = f.details as {
    colours: ProductPrintFileView['colours'];
    setup: PrintSetup;
  };
  return {
    fileKey: f.fileKey,
    name: f.name,
    grams: f.grams.toFixed(2),
    printHours: f.printHours.toFixed(2),
    colours: details.colours,
    setup: details.setup,
  };
}

/** The size grams and printHours are for, when it was measured. */
function productSize(p: ConfigurableProduct) {
  return p.sizeXcm && p.sizeYcm && p.sizeZcm
    ? {
        x: p.sizeXcm.toString(),
        y: p.sizeYcm.toString(),
        z: p.sizeZcm.toString(),
      }
    : null;
}

const profitNotYours = () =>
  new ForbiddenException(
    "Only someone who manages pricing can change a product's profit or price",
  );
