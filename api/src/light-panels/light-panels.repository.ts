import { Injectable } from '@nestjs/common';
import type {
  LightMode,
  LightPanelShape,
  PanelColours,
  PanelMeasure,
} from '@forgea/text3d/light';
import type { LightLogoChoice } from '@forgea/types';
import { PrismaService } from '../database/prisma.service.js';
import { LIGHT_FILAMENTS } from './product-light.js';

const PANEL_SELECT = {
  id: true,
  productId: true,
  mode: true,
  logo: true,
  colours: true,
  measure: true,
} as const;

/** Customers' light panels and the product settings they are made for. */
@Injectable()
export class LightPanelsRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** A product on sale with its light settings, print parts and panel reels. */
  productFor(productId: string) {
    return this.prisma.product.findFirst({
      where: { id: productId, active: true, studioOnly: false },
      select: {
        id: true,
        name: true,
        light: true,
        printParts: true,
        lightFilaments: LIGHT_FILAMENTS,
      },
    });
  }

  create(data: {
    productId: string;
    mode: LightMode;
    map: Uint8Array | null;
    logo: LightLogoChoice | null;
    colours: PanelColours | null;
    shape: LightPanelShape;
    measure: PanelMeasure;
  }) {
    return this.prisma.lightPanel.create({
      data: {
        productId: data.productId,
        mode: data.mode,
        map: data.map ? Uint8Array.from(data.map) : null,
        ...(data.logo
          ? { logo: { ...data.logo, place: { ...data.logo.place } } }
          : {}),
        ...(data.colours ? { colours: { ...data.colours } } : {}),
        shape: { ...data.shape },
        measure: { ...data.measure, volumes: { ...data.measure.volumes } },
      },
      select: PANEL_SELECT,
    });
  }

  find(id: string) {
    return this.prisma.lightPanel.findUnique({
      where: { id },
      select: PANEL_SELECT,
    });
  }

  /** The panel with its layer map and the shape it was made for (print files, previews). */
  findWhole(id: string) {
    return this.prisma.lightPanel.findUnique({
      where: { id },
      select: { ...PANEL_SELECT, map: true, shape: true },
    });
  }
}

export type StoredPanel = NonNullable<
  Awaited<ReturnType<LightPanelsRepository['find']>>
>;
