import {
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';

/**
 * A clean-up the API runs by itself every `everyMs` (expired sessions, visitors' carts, files
 * never attached): started with the app and stopped with it; a pass that fails is logged and
 * tried again next time. Tests call `run` directly.
 */
export abstract class PeriodicCleaner
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  protected abstract readonly everyMs: number;
  private readonly logger = new Logger(this.constructor.name);
  private timer: NodeJS.Timeout | undefined;

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      this.run().catch((error: unknown) =>
        this.logger.error(`Clean-up failed: ${(error as Error).message}`),
      );
    }, this.everyMs);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** One pass; returns how many it deleted. */
  abstract run(now?: Date): Promise<number>;
}
