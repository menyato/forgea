import { Injectable, type OnModuleInit } from '@nestjs/common';
import { printProgress } from '@forgea/types';
import { OrderStatus } from '../generated/prisma/enums.js';
import {
  type PrintRunChange,
  PrintRunEvents,
} from '../print-jobs/print-run-events.js';
import { StoreSettingsService } from '../store-settings/store-settings.service.js';
import { OrderStatusService } from './order-status.service.js';
import { OrdersRepository } from './orders.repository.js';

/**
 * Orders follow their print runs (the owner's setting): a confirmed order goes into production
 * when a run of it prints, and one in production is ready when everything is printed, exactly
 * as if the person at the printer had pressed the order's own button.
 */
@Injectable()
export class OrderFollowsPrints implements OnModuleInit {
  constructor(
    private readonly events: PrintRunEvents,
    private readonly store: StoreSettingsService,
    private readonly orders: OrdersRepository,
    private readonly statuses: OrderStatusService,
  ) {}

  onModuleInit(): void {
    this.events.onChange((change) => this.follow(change));
  }

  private async follow({ orderId, actorId }: PrintRunChange): Promise<void> {
    if (!(await this.store.orderRules()).ordersFollowPrints) return;
    const step = async (from: OrderStatus, to: OrderStatus) => {
      await this.statuses.change(orderId, to, actorId, undefined, {
        expected: from,
      });
    };
    let order = await this.orders.printsOf(orderId);
    if (
      order?.status === OrderStatus.CONFIRMED &&
      printProgress(order.lines, order.runs).started
    ) {
      await step(OrderStatus.CONFIRMED, OrderStatus.IN_PRODUCTION);
      // Read again: going into production plans a run for each line that had none.
      order = await this.orders.printsOf(orderId);
    }
    if (
      order?.status === OrderStatus.IN_PRODUCTION &&
      printProgress(order.lines, order.runs).complete
    )
      await step(OrderStatus.IN_PRODUCTION, OrderStatus.READY);
  }
}
