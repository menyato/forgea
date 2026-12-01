import { Injectable } from '@nestjs/common';
import type { SaveShowcaseItemDto } from '@forgea/validation';
import { PrismaService } from '../database/prisma.service.js';
import type { Prisma } from '../generated/prisma/client.js';

const WITH_PRODUCT = {
  product: {
    select: {
      name: true,
      slug: true,
      active: true,
      studioOnly: true,
      modelFileKey: true,
    },
  },
} as const;

export type ShowcaseRow = Prisma.ShowcaseItemGetPayload<{
  include: typeof WITH_PRODUCT;
}>;

const REQUEST = {
  select: {
    title: true,
    fileKey: true,
    designPreviewKey: true,
    designPrintFile: true,
    lead: { select: { referenceUpload: { select: { storageKey: true } } } },
  },
} as const;

/** What an order holds that a page may show. */
const FROM_ORDER = {
  id: true,
  orderNumber: true,
  customerName: true,
  customRequest: REQUEST,
  quotation: {
    select: {
      customRequest: REQUEST,
      lead: { select: { referenceUpload: { select: { storageKey: true } } } },
    },
  },
  items: {
    select: {
      name: true,
      printFile: true,
      product: { select: { id: true, name: true, modelFileKey: true } },
    },
    orderBy: { id: 'asc' },
  },
} as const satisfies Prisma.OrderSelect;

export type OrderToShow = Prisma.OrderGetPayload<{ select: typeof FROM_ORDER }>;

/** The owner's order; the newest first among equals. */
const ORDER: Prisma.ShowcaseItemOrderByWithRelationInput[] = [
  { sortOrder: 'asc' },
  { createdAt: 'desc' },
  { id: 'desc' },
];

@Injectable()
export class ShowcaseRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(): Promise<ShowcaseRow[]> {
    return this.prisma.showcaseItem.findMany({
      include: WITH_PRODUCT,
      orderBy: ORDER,
    });
  }

  find(id: string): Promise<ShowcaseRow | null> {
    return this.prisma.showcaseItem.findUnique({
      where: { id },
      include: WITH_PRODUCT,
    });
  }

  published(): Promise<ShowcaseRow[]> {
    return this.prisma.showcaseItem.findMany({
      where: { published: true },
      include: WITH_PRODUCT,
      orderBy: ORDER,
    });
  }

  publishedBySlug(slug: string): Promise<ShowcaseRow | null> {
    return this.prisma.showcaseItem.findFirst({
      where: { slug, published: true },
      include: WITH_PRODUCT,
    });
  }

  /** The products with a model, by name, the hidden and studio-only ones too. */
  products() {
    return this.prisma.product.findMany({
      where: { modelFileKey: { not: null } },
      select: { id: true, name: true, studioOnly: true, modelFileKey: true },
      orderBy: { name: 'asc' },
    });
  }

  order(id: string): Promise<OrderToShow | null> {
    return this.prisma.order.findUnique({
      where: { id },
      select: FROM_ORDER,
    });
  }

  ofOrder(orderId: string): Promise<ShowcaseRow | null> {
    return this.prisma.showcaseItem.findUnique({
      where: { orderId },
      include: WITH_PRODUCT,
    });
  }

  /** The addresses already used that start like this one. */
  async slugsLike(slug: string): Promise<Set<string>> {
    const rows = await this.prisma.showcaseItem.findMany({
      where: { slug: { startsWith: slug } },
      select: { slug: true },
    });
    return new Set(rows.map((x) => x.slug));
  }

  /** A page started from an order: not published, its story still to write. */
  startFrom(data: {
    orderId: string;
    slug: string;
    title: string;
    clientName: string | null;
    modelFileKey: string | null;
    productId: string | null;
  }): Promise<ShowcaseRow> {
    return this.prisma.showcaseItem.create({
      data: { ...data, story: '' },
      include: WITH_PRODUCT,
    });
  }

  productModel(id: string): Promise<{ modelFileKey: string | null } | null> {
    return this.prisma.product.findUnique({
      where: { id },
      select: { modelFileKey: true },
    });
  }

  create(dto: SaveShowcaseItemDto): Promise<ShowcaseRow> {
    return this.prisma.showcaseItem.create({
      data: fields(dto),
      include: WITH_PRODUCT,
    });
  }

  update(id: string, dto: SaveShowcaseItemDto): Promise<ShowcaseRow> {
    return this.prisma.showcaseItem.update({
      where: { id },
      data: fields(dto),
      include: WITH_PRODUCT,
    });
  }
}

const fields = (dto: SaveShowcaseItemDto) => ({
  slug: dto.slug,
  title: dto.title,
  story: dto.story,
  clientName: dto.clientName || null,
  clientNameShown: dto.clientNameShown,
  beforeImageKeys: dto.beforeImageKeys,
  photoKeys: dto.photoKeys,
  modelFileKey: dto.modelFileKey ?? null,
  productId: dto.productId ?? null,
  sortOrder: dto.sortOrder,
  published: dto.published,
});
