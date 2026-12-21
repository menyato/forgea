import { Injectable } from '@nestjs/common';
import { PeriodicCleaner } from '../common/periodic-cleaner.js';
import { PrismaService } from '../database/prisma.service.js';

const HOUR_MS = 60 * 60 * 1000;
/** A panel no cart or order uses is kept this long: its customer may still be designing. */
const KEEP_UNUSED_HOURS = 24;

/**
 * Every six hours, deletes customers' light panels (`POST /light-panels`) that no cart line
 * and no order line uses, a day after they were made. Anyone may make one, visitors included,
 * and a picture's panel keeps its layer map, so the unused ones must not pile up.
 */
@Injectable()
export class UnusedLightPanelsCleaner extends PeriodicCleaner {
  protected readonly everyMs = 6 * HOUR_MS;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  /** One pass; returns how many panels were deleted. */
  run(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - KEEP_UNUSED_HOURS * HOUR_MS);
    return this.prisma.$executeRaw`
      DELETE FROM "light_panels" p
      WHERE p."createdAt" < ${before}
        AND NOT EXISTS (SELECT 1 FROM "cart_items" c WHERE c."lightPanelId" = p."id")
        AND NOT EXISTS (SELECT 1 FROM "order_items" o WHERE o."lightPanelId" = p."id")`;
  }
}
