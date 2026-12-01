import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  AdminShowcaseDetail,
  AdminShowcaseView,
  PrintFile,
  ShowcaseOfOrder,
  ShowcaseOrder,
  ShowcaseOrderModel,
  ShowcaseProduct,
  ShowcaseView,
} from '@forgea/types';
import {
  SHOWCASE_CLIENT_MAX_LENGTH,
  SHOWCASE_IMAGES_MAX,
  SHOWCASE_TITLE_MAX_LENGTH,
  type SaveShowcaseItemDto,
} from '@forgea/validation';
import { Prisma } from '../generated/prisma/client.js';
import { UploadPurpose } from '../generated/prisma/enums.js';
import { isModelKey } from '../uploads/model-variants.js';
import { UploadsService } from '../uploads/uploads.service.js';
import {
  type OrderToShow,
  ShowcaseRepository,
  type ShowcaseRow,
} from './showcase.repository.js';

/**
 * Custom work shown to visitors: what the client gave, the model made of it, the print. The
 * client's name leaves the API only when they agreed to it, and a product gives its model
 * without being shown: its name and address only when it is in the shop anyway.
 */
@Injectable()
export class ShowcaseService {
  constructor(
    private readonly showcase: ShowcaseRepository,
    private readonly uploads: UploadsService,
  ) {}

  async published(): Promise<ShowcaseView[]> {
    return (await this.showcase.published()).map(toPublicView);
  }

  async publishedBySlug(slug: string): Promise<ShowcaseView> {
    const row = await this.showcase.publishedBySlug(slug);
    if (!row) throw new NotFoundException('No such page');
    return toPublicView(row);
  }

  async list(): Promise<AdminShowcaseView[]> {
    return (await this.showcase.list()).map(toAdminView);
  }

  async get(id: string): Promise<AdminShowcaseDetail> {
    const row = await this.showcase.find(id);
    if (!row) throw new NotFoundException('No such page');
    const order = row.orderId ? await this.showcase.order(row.orderId) : null;
    return {
      ...toAdminView(row),
      order: order && {
        id: order.id,
        number: order.orderNumber,
        ...toShow(order),
      },
    };
  }

  /** The page an order has, if any. */
  async ofOrder(orderId: string): Promise<ShowcaseOfOrder> {
    const row = await this.showcase.ofOrder(orderId);
    return {
      item: row && { id: row.id, title: row.title, published: row.published },
    };
  }

  /**
   * An order's page: the one it has, or a new one with what the order holds (its title, its
   * customer as the hidden client, the best model of what was made). Not published, and it
   * can't be until its story is written. The customer's pictures are added in the browser,
   * which draws them again without their camera details.
   */
  async startFrom(
    orderId: string,
    actorId: string,
  ): Promise<AdminShowcaseView> {
    const had = await this.showcase.ofOrder(orderId);
    if (had) return toAdminView(had);
    const order = await this.showcase.order(orderId);
    if (!order) throw new NotFoundException('No such order');
    const title = (
      requestOf(order)?.title ??
      order.items[0]?.name ??
      'Custom work'
    ).slice(0, SHOWCASE_TITLE_MAX_LENGTH);
    const best = toShow(order).models[0];
    const modelFileKey =
      best && !best.productId
        ? await this.uploads.copyFor(
            best.key,
            UploadPurpose.SHOWCASE_MODEL,
            actorId,
          )
        : null;
    try {
      return toAdminView(
        await this.showcase.startFrom({
          orderId,
          title,
          slug: await this.freeSlug(title),
          clientName:
            order.customerName.slice(0, SHOWCASE_CLIENT_MAX_LENGTH) || null,
          modelFileKey,
          productId: best?.productId ?? null,
        }),
      );
    } catch (error) {
      // Pressed twice: the first one's page.
      const made =
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
          ? await this.showcase.ofOrder(orderId)
          : null;
      if (made) return toAdminView(made);
      throw error;
    }
  }

  /** Another of its order's models, as the page's own file (its key, to be saved). */
  async orderModel(
    id: string,
    key: string,
    actorId: string,
  ): Promise<{ key: string }> {
    const { order } = await this.get(id);
    if (!order?.models.some((m) => m.key === key && !m.productId))
      throw new BadRequestException('Choose one of the order’s models');
    return {
      key: await this.uploads.copyFor(
        key,
        UploadPurpose.SHOWCASE_MODEL,
        actorId,
      ),
    };
  }

  private async freeSlug(title: string): Promise<string> {
    const base =
      title
        .toLowerCase()
        .normalize('NFKD')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 80)
        .replace(/-+$/, '') || 'custom-work';
    const used = await this.showcase.slugsLike(base);
    let slug = base;
    for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /** The products whose model a page may show. */
  async products(): Promise<ShowcaseProduct[]> {
    return (await this.showcase.products()).flatMap((p) =>
      p.modelFileKey
        ? [
            {
              id: p.id,
              name: p.name,
              studioOnly: p.studioOnly,
              modelKey: p.modelFileKey,
            },
          ]
        : [],
    );
  }

  async create(dto: SaveShowcaseItemDto): Promise<AdminShowcaseView> {
    await this.check(dto);
    return toAdminView(await this.showcase.create(dto));
  }

  async update(
    id: string,
    dto: SaveShowcaseItemDto,
  ): Promise<AdminShowcaseView> {
    if (!(await this.showcase.find(id)))
      throw new NotFoundException('No such page');
    await this.check(dto);
    return toAdminView(await this.showcase.update(id, dto));
  }

  private async check(dto: SaveShowcaseItemDto): Promise<void> {
    if (dto.clientNameShown && !dto.clientName)
      throw new BadRequestException('Write the client’s name to show it');
    if (dto.modelFileKey && dto.productId)
      throw new BadRequestException(
        'Show a product’s model or a file of its own, not both',
      );
    await this.uploads.requireClean(
      [...dto.beforeImageKeys, ...dto.photoKeys],
      UploadPurpose.SHOWCASE_IMAGE,
    );
    if (dto.modelFileKey)
      await this.uploads.requireClean(
        [dto.modelFileKey],
        UploadPurpose.SHOWCASE_MODEL,
      );
    if (dto.productId) {
      const product = await this.showcase.productModel(dto.productId);
      if (!product) throw new BadRequestException('Choose the product');
      if (!product.modelFileKey)
        throw new BadRequestException('That product has no 3D model');
    }
    if (!dto.published) return;
    if (dto.beforeImageKeys.length === 0)
      throw new BadRequestException(
        'Add what the client gave before publishing it',
      );
    if (!dto.modelFileKey && !dto.productId && dto.photoKeys.length === 0)
      throw new BadRequestException(
        'Add its model or a photo of the print before publishing it',
      );
  }
}

const requestOf = (o: OrderToShow) =>
  o.customRequest ?? o.quotation?.customRequest ?? null;

const isPicture = (key: string) => /\.(png|jpg|webp)$/.test(key);

const fileOf = (printFile: unknown): string | null =>
  (printFile as PrintFile | null)?.fileKey ?? null;

/** What an order has to show: what its customer sent, and the models of what was made. */
function toShow(o: OrderToShow): Pick<ShowcaseOrder, 'pictures' | 'models'> {
  const request = requestOf(o);
  const pictures = [
    request?.fileKey,
    request?.lead?.referenceUpload?.storageKey,
    o.quotation?.lead?.referenceUpload?.storageKey,
  ].filter((k): k is string => !!k && isPicture(k));

  const models: ShowcaseOrderModel[] = [];
  const add = (
    label: string,
    key: string | null | undefined,
    productId: string | null = null,
  ) => {
    if (key && isModelKey(key) && !models.some((m) => m.key === key))
      models.push({ label, key, productId });
  };
  add('Our design', request?.designPreviewKey);
  add('Our design, as printed', fileOf(request?.designPrintFile));
  // A product's model (the look) before its file (the plates it prints from).
  for (const i of o.items)
    add(`${i.name} (its product)`, i.product?.modelFileKey, i.product?.id);
  for (const i of o.items) add(`${i.name} (its 3D file)`, fileOf(i.printFile));
  add('The file they sent', request?.fileKey);
  return {
    pictures: [...new Set(pictures)].slice(0, SHOWCASE_IMAGES_MAX),
    models,
  };
}

const modelKey = (r: ShowcaseRow) =>
  r.modelFileKey ?? r.product?.modelFileKey ?? null;

function toPublicView(r: ShowcaseRow): ShowcaseView {
  const inShop = r.product && r.product.active && !r.product.studioOnly;
  return {
    slug: r.slug,
    title: r.title,
    story: r.story,
    clientName: r.clientNameShown ? r.clientName : null,
    beforeImageKeys: r.beforeImageKeys,
    photoKeys: r.photoKeys,
    modelKey: modelKey(r),
    product: inShop ? { slug: r.product!.slug, name: r.product!.name } : null,
  };
}

function toAdminView(r: ShowcaseRow): AdminShowcaseView {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    story: r.story,
    clientName: r.clientName,
    clientNameShown: r.clientNameShown,
    beforeImageKeys: r.beforeImageKeys,
    photoKeys: r.photoKeys,
    modelFileKey: r.modelFileKey,
    productId: r.productId,
    productName: r.product?.name ?? null,
    modelKey: modelKey(r),
    sortOrder: r.sortOrder,
    published: r.published,
  };
}
