import { Injectable, Logger } from '@nestjs/common';

/** A print run that just changed its status. */
export interface PrintRunChange {
  orderId: string;
  actorId: string;
}

type Listener = (change: PrintRunChange) => Promise<void>;

/**
 * Tells whoever listens (the orders) that a print run moved. Orders depend on the print runs,
 * never the other way round; a listener's failure is logged and never undoes the run's step.
 */
@Injectable()
export class PrintRunEvents {
  private readonly logger = new Logger(PrintRunEvents.name);
  private readonly listeners: Listener[] = [];

  onChange(listener: Listener): void {
    this.listeners.push(listener);
  }

  async changed(change: PrintRunChange): Promise<void> {
    for (const listener of this.listeners)
      try {
        await listener(change);
      } catch (error) {
        this.logger.warn(
          `After a print run of order ${change.orderId}: ${String(error)}`,
        );
      }
  }
}
