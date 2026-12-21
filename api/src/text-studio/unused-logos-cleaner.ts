import { Injectable } from '@nestjs/common';
import { PeriodicCleaner } from '../common/periodic-cleaner.js';
import { PrismaService } from '../database/prisma.service.js';

const HOUR_MS = 60 * 60 * 1000;
/** A logo no cart or order uses is kept this long: its customer may still be designing. */
const KEEP_UNUSED_HOURS = 24;

/**
 * Every six hours, deletes customers' own logos (`POST /logos/yours`) that no cart line and no
 * order line uses, a day after they were brought. Anyone may bring one, visitors included, and
 * each keeps its whole outline, so the unused ones must not pile up. Lines keep the logo's id
 * in their design and slot choices (JSON), which is where they are looked for, and light
 * panels keep theirs in their logo choice.
 */
@Injectable()
export class UnusedLogosCleaner extends PeriodicCleaner {
  protected readonly everyMs = 6 * HOUR_MS;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  /** One pass; returns how many logos were deleted. */
  run(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - KEEP_UNUSED_HOURS * HOUR_MS);
    return this.prisma.$executeRaw`
      DELETE FROM "customer_logos" l
      WHERE l."createdAt" < ${before}
        AND NOT EXISTS (
          SELECT 1 FROM "cart_items" c
          WHERE strpos(
            coalesce(c."design"::text, '') || coalesce(c."slotChoices"::text, ''),
            l."id"::text
          ) > 0
        )
        AND NOT EXISTS (
          SELECT 1 FROM "light_panels" p WHERE p."logo"->>'logoId' = l."id"::text
        )
        AND NOT EXISTS (
          SELECT 1 FROM "order_items" o
          WHERE strpos(
            coalesce(o."design"::text, '') || coalesce(o."slots"::text, ''),
            l."id"::text
          ) > 0
        )`;
  }
}
