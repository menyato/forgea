import { createHash } from 'node:crypto';
import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import type {
  CatalogAsset,
  AdminProduct,
  CatalogFile,
  CatalogProduct,
  CatalogReel,
  CatalogImportReport,
  OptionGroupView,
  ProductFamily,
} from '@forgea/types';
import {
  SaveCategoryDto,
  SaveMaterialDto,
  SaveOptionGroupDto,
  SaveOptionValueDto,
  SavePartDto,
  SaveFontDto,
  SaveProductDto,
  UpdateFontDto,
} from '@forgea/validation';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CategoriesService } from '../categories/categories.service.js';
import { UploadPurpose, UploadStatus } from '../generated/prisma/enums.js';
import { MaterialsService } from '../materials/materials.service.js';
import { StockService } from '../stock/stock.service.js';
import { studioDay } from '../common/studio-day.js';
import { PartsService } from '../parts/parts.service.js';
import { ProductOptionsService } from '../product-options/product-options.service.js';
import { ProductsService } from '../products/products.service.js';
import { FontsService } from '../text-studio/fonts.service.js';
import { UploadsService } from '../uploads/uploads.service.js';

/** "add": create what is missing, leave everything else. "update": also overwrite matches. */
export type ImportMode = 'add' | 'update';

const KINDS = [
  'materials',
  'categories',
  'optionGroups',
  'optionValues',
  'fonts',
  'parts',
  'products',
] as const;
type Kind = (typeof KINDS)[number];

/**
 * Loads a catalog file (docs/CATALOG_IMPORT.md) through the very services the dashboard uses,
 * each entry checked with the dashboard's own DTO, so imported data meets every rule a
 * hand-made product does. Entries are matched by natural key, never by id; files go through
 * the upload quarantine and are stored once (matched by their SHA-256). Nothing is deleted.
 *
 * Entries are applied in order; the first invalid one stops the import with its position in
 * the file. What came before it stays — importing the corrected file again is safe.
 */
@Injectable()
export class CatalogImporter {
  constructor(
    private readonly materials: MaterialsService,
    private readonly categories: CategoriesService,
    private readonly options: ProductOptionsService,
    private readonly products: ProductsService,
    private readonly uploads: UploadsService,
    private readonly fonts: FontsService,
    private readonly parts: PartsService,
    private readonly stock: StockService,
  ) {}

  async import(
    input: unknown,
    mode: ImportMode,
    actorId: string | null,
  ): Promise<CatalogImportReport> {
    const catalog = parseCatalogFile(input);
    const report: CatalogImportReport = {
      created: zero(),
      updated: zero(),
      skipped: 0,
    };
    const count = (kind: Kind, existed: boolean) => {
      report[existed ? 'updated' : 'created'][kind]++;
    };

    // Materials: stock is this installation's own inventory, never taken from a file.
    const materials = new Map(
      (await this.materials.list()).map((m) => [m.code, m]),
    );
    for (const [i, m] of catalog.materials.entries()) {
      await at(`materials[${i}] "${m.code}"`, async () => {
        const found = materials.get(String(m.code).toUpperCase());
        if (found && mode === 'add') return void report.skipped++;
        const dto = await valid(SaveMaterialDto, {
          ...pick(m, [
            'code',
            'name',
            'pricePerGram',
            'densityGPerCm3',
            'gramsPerHour',
            'active',
          ]),
          ...(m.reel
            ? { reelPrice: m.reel.price, reelGrams: m.reel.grams }
            : {}),
          stockGrams: found?.stockGrams ?? 0,
          lowStockThresholdGrams: found?.lowStockThresholdGrams ?? 100,
        });
        const saved = found
          ? await this.materials.update(found.id, dto)
          : await this.materials.create(dto);
        materials.set(saved.code, saved);
        count('materials', !!found);
      });
    }
    const materialId = (code: string | null, path: string) => {
      if (code === null) return undefined;
      const m = materials.get(code.toUpperCase());
      if (!m)
        throw new BadRequestException(`${path}: unknown material "${code}"`);
      return m.id;
    };

    const categories = new Map(
      (await this.categories.list(false)).map((c) => [c.slug, c]),
    );
    for (const [i, c] of catalog.categories.entries()) {
      await at(`categories[${i}] "${c.slug}"`, async () => {
        const found = categories.get(c.slug);
        if (found && mode === 'add') return void report.skipped++;
        const dto = await valid(SaveCategoryDto, {
          ...pick(c, ['slug', 'name', 'sortOrder', 'active']),
          ...(c.description ? { description: c.description } : {}),
        });
        const saved = found
          ? await this.categories.update(found.id, dto)
          : await this.categories.create(dto);
        categories.set(saved.slug, saved);
        count('categories', !!found);
      });
    }

    // The shelf's filaments, for the colours printed from one (never made by a file).
    const reels = new Map(
      (await this.stock.filaments(studioDay())).map((f) => [
        reelKey({ material: f.material, colour: f.colour }),
        f.id,
      ]),
    );
    const reelId = (r: CatalogReel | undefined, kept?: string | null) =>
      (r && reels.get(reelKey(r))) ?? kept ?? undefined;

    const groups = new Map((await this.options.list()).map((g) => [g.name, g]));
    for (const [i, g] of catalog.optionGroups.entries()) {
      const path = `optionGroups[${i}] "${g.name}"`;
      await at(path, async () => {
        let group = groups.get(g.name);
        if (!group || mode === 'update') {
          const dto = await valid(SaveOptionGroupDto, {
            ...pick(g, [
              'name',
              'kind',
              'textExtraPrice',
              'sortOrder',
              'active',
            ]),
            ...(g.maxLength === null ? {} : { maxLength: g.maxLength }),
          });
          const existed = !!group;
          group = group
            ? await this.options.updateGroup(group.id, dto)
            : await this.options.createGroup(dto);
          count('optionGroups', existed);
        } else report.skipped++;
        for (const [j, v] of (g.values ?? []).entries()) {
          await at(`${path} values[${j}] "${v.label}"`, async () => {
            const found = group!.values.find((x) => x.label === v.label);
            if (found && mode === 'add') return void report.skipped++;
            const material = materialId(v.material, 'material');
            const stockItemId = reelId(v.reel, found?.stockItemId);
            const dto = await valid(SaveOptionValueDto, {
              ...pick(v, [
                'label',
                'gramsMultiplier',
                'hoursMultiplier',
                'extraPrice',
                'sortOrder',
                'active',
              ]),
              ...(v.swatchHex ? { swatchHex: v.swatchHex } : {}),
              ...(material ? { materialId: material } : {}),
              ...(stockItemId ? { stockItemId } : {}),
            });
            group = found
              ? await this.options.updateValue(group!.id, found.id, dto)
              : await this.options.addValue(group!.id, dto);
            count('optionValues', !!found);
          });
        }
        groups.set(group.name, group);
      });
    }

    // Fonts: each file through the upload checks (once per content), read in the worker.
    const fonts = new Map((await this.fonts.list()).map((f) => [f.name, f]));
    for (const [i, f] of (catalog.fonts ?? []).entries()) {
      await at(`fonts[${i}] "${f.name}"`, async () => {
        const found = fonts.get(f.name);
        if (found && mode === 'add') return void report.skipped++;
        const dto = await valid(
          UpdateFontDto,
          pick(f, ['name', 'active', 'sortOrder']),
        );
        const saved = found
          ? await this.fonts.update(found.id, dto)
          : await this.fonts.update(
              (
                await this.fonts.create(
                  await valid(SaveFontDto, {
                    fileKey: await this.asset(
                      f.file,
                      UploadPurpose.FONT,
                      actorId,
                    ),
                    name: f.name,
                  }),
                )
              ).id,
              dto,
            );
        fonts.set(saved.name, saved);
        count('fonts', !!found);
      });
    }

    // Parts: how many there are is this installation's own.
    const parts = new Map((await this.parts.list()).map((x) => [x.name, x]));
    for (const [i, x] of (catalog.parts ?? []).entries()) {
      await at(`parts[${i}] "${x.name}"`, async () => {
        const found = parts.get(x.name);
        if (found && mode === 'add') return void report.skipped++;
        const dto = await valid(SavePartDto, {
          ...pick(x, ['name', 'unit', 'unitCost', 'note', 'active']),
          ...(x.lowStock ? { lowStock: x.lowStock } : {}),
        });
        const saved = found
          ? await this.parts.update(found.id, dto)
          : await this.parts.create(dto);
        parts.set(saved.name, saved);
        count('parts', !!found);
      });
    }

    const groupId = (name: string) => {
      const g = groups.get(name);
      if (!g) throw new BadRequestException(`unknown option group "${name}"`);
      return g.id;
    };

    // A personalised product's starting colours, from their labels in its colour group.
    const colourIds = (t: {
      colourGroup: string;
      defaultColour?: string | null;
      defaultBaseColour?: string | null;
      defaultAccentColour?: string | null;
    }) => {
      const values = groups.get(t.colourGroup)?.values ?? [];
      const id = (label: string | null | undefined) => {
        if (!label) return undefined;
        const v = values.find((x) => x.label === label);
        if (!v)
          throw new BadRequestException(
            `unknown colour "${label}" in "${t.colourGroup}"`,
          );
        return v.id;
      };
      const colour = id(t.defaultColour);
      const base = id(t.defaultBaseColour);
      const accent = id(t.defaultAccentColour);
      return {
        ...(colour ? { defaultColourId: colour } : {}),
        ...(base ? { defaultBaseColourId: base } : {}),
        ...(accent ? { defaultAccentColourId: accent } : {}),
      };
    };

    // Products made of other products come after them.
    const madeOfProducts = (p: CatalogProduct) =>
      (p.components ?? []).some((c) => c.product) ? 1 : 0;
    const ordered = [...catalog.products.entries()].sort(
      ([, a], [, b]) => madeOfProducts(a) - madeOfProducts(b),
    );
    const component = async (
      c: NonNullable<CatalogProduct['components']>[number],
    ) => {
      const part = c.part === undefined ? null : parts.get(c.part);
      if (part) return { partId: part.id, quantity: c.quantity };
      const product =
        c.part === undefined && c.product !== undefined
          ? await this.products.manageBySlug(c.product)
          : null;
      if (!product)
        throw new BadRequestException(
          `components: unknown ${c.part === undefined ? 'product' : 'part'} "${c.part ?? c.product}"`,
        );
      return { componentId: product.id, quantity: c.quantity };
    };
    for (const [i, p] of ordered) {
      await at(`products[${i}] "${p.slug}"`, async () => {
        const found = await this.products.manageBySlug(p.slug);
        if (found && mode === 'add') return void report.skipped++;
        const category =
          p.category === null ? undefined : categories.get(p.category);
        if (p.category !== null && !category) {
          throw new BadRequestException(`unknown category "${p.category}"`);
        }
        const model = p.model
          ? await this.asset(p.model, UploadPurpose.PRODUCT_MODEL, actorId)
          : undefined;
        const images = [];
        for (const image of p.images ?? []) {
          images.push(
            await this.asset(image, UploadPurpose.PRODUCT_IMAGE, actorId),
          );
        }
        const printFiles = [];
        for (const f of p.printFiles ?? [])
          printFiles.push({
            name: f.name,
            key: await this.asset(f.file, UploadPurpose.PRODUCT_MODEL, actorId),
          });
        // A size's own sliced file, when the file carries it (by the size's name).
        const sizeFiles = new Map<string, string>();
        for (const s of p.sizes ?? [])
          if (s.printFile)
            sizeFiles.set(
              s.label,
              await this.asset(
                s.printFile,
                UploadPurpose.PRODUCT_MODEL,
                actorId,
              ),
            );
        const components = [];
        for (const c of p.components ?? []) components.push(await component(c));
        // What the file doesn't carry (an older one, or made without its print files) stays
        // as it is here: never wiped by an update.
        const kept = keptFrom(found);
        const dto = await valid(SaveProductDto, {
          ...kept,
          ...(p.printed === undefined ? {} : { printed: p.printed }),
          ...(p.printParts ? { printParts: p.printParts } : {}),
          ...(p.components ? { components } : {}),
          ...(p.extraCosts ? { extraCosts: p.extraCosts } : {}),
          ...(p.priceLinesOff ? { priceLinesOff: p.priceLinesOff } : {}),
          ...(p.printFiles ? { printFiles } : {}),
          ...pick(p, [
            'slug',
            'name',
            'description',
            'grams',
            'printHours',
            'isCustom',
            'active',
          ]),
          studioOnly: p.studioOnly ?? false,
          ...(category ? { categoryId: category.id } : {}),
          materialId: materialId(p.material, 'material'),
          ...(p.designer ? { designer: p.designer } : {}),
          ...(model ? { modelFileKey: model } : {}),
          imageKeys: images,
          options: (p.options ?? []).map((o) => productOption(groups, o)),
          ...(p.size
            ? { sizeXcm: p.size.x, sizeYcm: p.size.y, sizeZcm: p.size.z }
            : {}),
          ...(p.profit
            ? { profitKind: p.profit.kind, profitValue: p.profit.value }
            : {}),
          ...(p.priceOverride ? { priceOverride: p.priceOverride } : {}),
          colours: (p.colours ?? []).map((c) => {
            const had = found?.colours.find(
              (x) => x.colour === c.colour && x.hex === c.hex,
            );
            const stockItemId = reelId(c.reel, had?.stockItemId);
            return {
              colour: c.colour,
              hex: c.hex,
              grams: c.grams,
              ...(stockItemId ? { stockItemId } : {}),
              ...(c.part ? { part: c.part } : {}),
              ...(c.part && c.startsAs ? { startsAs: c.startsAs } : {}),
              ...(c.part && c.choices ? { choices: c.choices } : {}),
              ...(c.part && c.shownFor ? { shownFor: c.shownFor } : {}),
            };
          }),
          ...(p.partColourGroup
            ? { partColourGroupId: groupId(p.partColourGroup) }
            : {}),
          ...(p.maxColours === undefined
            ? {}
            : { maxColours: p.maxColours ?? undefined }),
          ...(p.likeness === undefined ? {} : { likeness: p.likeness }),
          ...(p.printProfile ? { printProfile: p.printProfile } : {}),
          ...(p.looks ? { looks: p.looks } : {}),
          ...(p.slots
            ? {
                slots: await this.slotsOf(
                  p,
                  groups.get(p.partColourGroup ?? ''),
                ),
              }
            : {}),
          ...(p.family === undefined ? {} : { family: familyOf(p.family) }),
          ...(p.text
            ? {
                text: {
                  ...pick(p.text, [
                    'style',
                    'maxChars',
                    'letterHeightMm',
                    'letterDepthMm',
                    'baseDepthMm',
                    'maxWidthMm',
                    'extraColourPrice',
                  ]),
                  colourGroupId: groupId(p.text.colourGroup),
                  sizesMm: p.text.sizesMm ?? [],
                  // Its shapes, logos and example text are this installation's own.
                  ...(found?.text
                    ? {
                        shapes: found.text.shapes,
                        logoIds: found.text.logoIds,
                        ownLogo: found.text.ownLogo,
                        ...(found.text.sample
                          ? { sample: found.text.sample }
                          : {}),
                      }
                    : {}),
                  ...(p.text.decor ? { decor: p.text.decor } : {}),
                  ...colourIds(p.text),
                },
              }
            : {}),
          sizes: (p.sizes ?? []).map((s) => {
            // A variant keeps its sliced file and its material here, unless the file
            // carries one.
            const had = found?.sizes.find((x) => x.label === s.label);
            const material = s.material
              ? materialId(s.material, `size "${s.label}"`)
              : (had?.materialId ?? undefined);
            const printFileKey =
              sizeFiles.get(s.label) ?? had?.printFile?.fileKey;
            return {
              label: s.label,
              sizeXcm: s.size?.x,
              sizeYcm: s.size?.y,
              sizeZcm: s.size?.z,
              grams: s.grams,
              printHours: s.printHours,
              isDefault: s.default === true,
              ...(material ? { materialId: material } : {}),
              ...(s.finish ? { finish: s.finish } : {}),
              ...(s.finishColour ? { finishColour: s.finishColour } : {}),
              ...(printFileKey ? { printFileKey } : {}),
            };
          }),
        });
        // The owner's own catalog (importing needs catalog.transfer): its profit rules come along.
        if (found) await this.products.update(found.id, dto, true);
        else await this.products.create(dto, true);
        count('products', !!found);
      });
    }
    return report;
  }

  /** A product's text and logo places with this installation's own fonts and colours. */
  private async slotsOf(p: CatalogProduct, group: OptionGroupView | undefined) {
    const fonts = (await this.fonts.list()).filter((f) => f.active);
    return p.slots!.map(({ colour, font, ...slot }) => {
      const value = group?.values.find((v) => v.label === colour);
      if (!value)
        throw new BadRequestException(
          `slots: "${slot.label}" is in a colour the product doesn't come in ("${colour}")`,
        );
      return {
        ...slot,
        colour: value.id,
        ...(slot.kind === 'TEXT'
          ? {
              defaultFontId: (fonts.find((f) => f.name === font) ?? fonts[0])
                ?.id,
            }
          : {}),
      };
    });
  }

  /** Stores a file from the catalog through quarantine and inspection, once per content. */
  private async asset(
    a: CatalogAsset,
    purpose: UploadPurpose,
    actorId: string | null,
  ): Promise<string> {
    if (typeof a?.base64 !== 'string' || typeof a.name !== 'string') {
      throw new BadRequestException('a file needs "name" and "base64"');
    }
    const data = Buffer.from(a.base64, 'base64');
    const sha256 = createHash('sha256').update(data).digest('hex');
    const known = await this.uploads.findCleanBySha256(sha256, purpose);
    if (known) return known;
    const upload = await this.uploads.receive(
      { data, originalName: a.name },
      purpose,
      actorId,
    );
    if (upload.status !== UploadStatus.CLEAN) {
      throw new BadRequestException(
        `"${a.name}": ${upload.rejectionReason ?? 'file refused'}`,
      );
    }
    return upload.storageKey;
  }
}

/** The format and version, and that each list is a list; entries are checked one by one. */
function parseCatalogFile(input: unknown): CatalogFile {
  const file = input as Partial<CatalogFile> | null;
  if (
    typeof file !== 'object' ||
    file === null ||
    file.format !== 'forgea-catalog'
  ) {
    throw new BadRequestException('This is not a Forgea catalog file');
  }
  if (file.version !== 1) {
    throw new BadRequestException(
      `Catalog version ${String(file.version)} is not supported`,
    );
  }
  for (const list of [
    'materials',
    'categories',
    'optionGroups',
    'fonts',
    'parts',
    'products',
  ] as const) {
    if (file[list] !== undefined && !Array.isArray(file[list])) {
      throw new BadRequestException(`"${list}" must be a list`);
    }
  }
  return {
    format: 'forgea-catalog',
    version: 1,
    materials: file.materials ?? [],
    categories: file.categories ?? [],
    optionGroups: file.optionGroups ?? [],
    fonts: file.fonts ?? [],
    parts: file.parts ?? [],
    products: file.products ?? [],
  };
}

/** A product's own settings a catalog file may not carry, as they are. */
function keptFrom(p: AdminProduct | null) {
  if (!p) return {};
  return {
    printed: p.printed,
    printParts: p.printParts,
    components: p.components.map((c) => ({
      ...(c.partId ? { partId: c.partId } : {}),
      ...(c.componentId ? { componentId: c.componentId } : {}),
      quantity: c.quantity,
    })),
    extraCosts: p.extraCosts,
    priceLinesOff: p.priceLinesOff,
    printFiles: p.printFiles.map((f) => ({ key: f.fileKey, name: f.name })),
    slots: p.slots,
    ...(p.maxColours ? { maxColours: p.maxColours } : {}),
    likeness: p.likeness,
    family: familyOf(p.family),
    // Its light (what glows, its customers' panel, the reels it prints from) stays as set here.
    ...(p.light
      ? {
          light: {
            glow: p.light.glow,
            panel: p.light.panel,
            filaments: p.light.filaments.map((f) => ({
              role: f.role,
              stockItemId: f.stockItemId,
            })),
          },
        }
      : {}),
  };
}

/** A product's family as the form sends it (a style without a group leaves it out). */
const familyOf = (f: ProductFamily | null) =>
  f && { name: f.name, label: f.label, ...(f.group ? { group: f.group } : {}) };

const reelKey = (r: CatalogReel) =>
  `${r.material}\u0000${r.colour}`.toLowerCase();

function productOption(
  groups: ReadonlyMap<string, OptionGroupView>,
  o: CatalogFile['products'][number]['options'][number],
) {
  const group = groups.get(o.group);
  if (!group)
    throw new BadRequestException(`unknown option group "${o.group}"`);
  const valueId = (label: string) => {
    const v = group.values.find((x) => x.label === label);
    if (!v)
      throw new BadRequestException(`"${o.group}" has no value "${label}"`);
    return v.id;
  };
  return {
    groupId: group.id,
    required: o.required,
    valueIds: (o.values ?? []).map(valueId),
    ...(o.default ? { defaultValueId: valueId(o.default) } : {}),
  };
}

/** Checks a value with the dashboard's DTO; the first problem is the error. */
async function valid<T extends object>(
  dto: new () => T,
  value: object,
): Promise<T> {
  const instance = plainToInstance(dto, value);
  const errors = await validate(instance, {
    whitelist: true,
    forbidNonWhitelisted: true,
  });
  const first = firstMessage(errors);
  if (first) throw new BadRequestException(first);
  return instance;
}

function firstMessage(
  errors: {
    constraints?: Record<string, string>;
    children?: unknown[];
    property: string;
  }[],
): string | undefined {
  for (const e of errors) {
    const message = e.constraints && Object.values(e.constraints)[0];
    if (message) return `${e.property}: ${message}`;
    const nested = firstMessage((e.children ?? []) as typeof errors);
    if (nested) return nested;
  }
  return undefined;
}

/** Runs one entry; any refusal is reported with where it is in the file. */
async function at(path: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
  } catch (error) {
    if (error instanceof HttpException) {
      const response = error.getResponse();
      const message =
        typeof response === 'object' &&
        response !== null &&
        'message' in response
          ? String((response as { message: unknown }).message)
          : error.message;
      throw new BadRequestException(
        message.startsWith(path) ? message : `${path}: ${message}`,
      );
    }
    throw error;
  }
}

const pick = <T extends object, K extends keyof T>(o: T, keys: readonly K[]) =>
  Object.fromEntries(keys.map((k) => [k, o[k]])) as Pick<T, K>;

const zero = () =>
  Object.fromEntries(KINDS.map((k) => [k, 0])) as Record<Kind, number>;
