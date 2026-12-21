import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../database/prisma.service.js';
import { LightPanelsService } from './light-panels.service.js';
import { orderedLightOf } from './product-light.js';

/** The files of an order line's own light panel, for the team. */
@Injectable()
export class LightPanelFiles {
  constructor(
    private readonly prisma: PrismaService,
    private readonly panels: LightPanelsService,
  ) {}

  /**
   * The panel's print project, named after the order and, when the order has more than one
   * panel, the line (ids are time-ordered: line 2 is the second added), so two downloads
   * never share a name.
   */
  async project(
    orderId: string,
    itemId: string,
  ): Promise<{ name: string; bytes: Uint8Array }> {
    const item = await this.prisma.orderItem.findFirst({
      where: { id: itemId, orderId },
      select: {
        light: true,
        order: {
          select: {
            orderNumber: true,
            items: {
              where: { light: { not: Prisma.AnyNull } },
              select: { id: true },
              orderBy: { id: 'asc' },
            },
          },
        },
      },
    });
    const light = item && orderedLightOf(item.light);
    if (!item || !light)
      throw new NotFoundException('This line has no panel of its own');
    const number = item.order.orderNumber;
    const panels = item.order.items;
    const line =
      panels.length > 1
        ? `-${panels.findIndex((i) => i.id === itemId) + 1}`
        : '';
    return {
      name: `${number}-light-panel${line}.3mf`,
      bytes: await this.panels.project(light, `${number} light panel`),
    };
  }
}
