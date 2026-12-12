import { Injectable } from '@nestjs/common';
import { PeriodicCleaner } from '../common/periodic-cleaner.js';
import { PrismaService } from '../database/prisma.service.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Once a day, deletes sign-in sessions that expired more than a day ago: every token renewal
 * adds a row, and an expired one can never be used again. Revoked sessions that have not
 * expired are kept: they are how a reused (stolen) refresh token is recognised.
 */
@Injectable()
export class ExpiredSessionsCleaner extends PeriodicCleaner {
  protected readonly everyMs = DAY_MS;

  constructor(private readonly prisma: PrismaService) {
    super();
  }

  /** One pass; returns how many sessions were deleted. */
  async run(now = new Date()): Promise<number> {
    const { count } = await this.prisma.session.deleteMany({
      where: { expiresAt: { lt: new Date(now.getTime() - DAY_MS) } },
    });
    return count;
  }
}
