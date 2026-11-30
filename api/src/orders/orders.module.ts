import { Module } from '@nestjs/common';
import { CartModule } from '../cart/cart.module.js';
import { CurrenciesModule } from '../currencies/currencies.module.js';
import { AccountingModule } from '../accounting/accounting.module.js';
import { MailModule } from '../mail/mail.module.js';
import { StoreSettingsModule } from '../store-settings/store-settings.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { PrintJobsModule } from '../print-jobs/print-jobs.module.js';
import { StockModule } from '../stock/stock.module.js';
import { UsersModule } from '../users/users.module.js';
import { OffersModule } from '../offers/offers.module.js';
import { CheckoutService } from './checkout.service.js';
import { CustomerOrdersService } from './customer-orders.service.js';
import { OrderFollowsPrints } from './order-follows-prints.js';
import { OrderFilamentsService } from './order-filaments.service.js';
import { OrderRemoval } from './order-removal.service.js';
import { OrderStatusService } from './order-status.service.js';
import { OrdersController } from './orders.controller.js';
import { OrdersRepository } from './orders.repository.js';
import { OrdersService } from './orders.service.js';
import { ReorderService } from './reorder.service.js';

@Module({
  imports: [
    DatabaseModule,
    CartModule,
    PricingModule,
    CurrenciesModule,
    UsersModule,
    MailModule,
    StoreSettingsModule,
    AccountingModule,
    StockModule,
    PrintJobsModule,
    OffersModule,
  ],
  controllers: [OrdersController],
  providers: [
    OrdersService,
    OrdersRepository,
    CheckoutService,
    CustomerOrdersService,
    OrderStatusService,
    ReorderService,
    OrderRemoval,
    OrderFilamentsService,
    OrderFollowsPrints,
  ],
  // Custom requests place an order when their quote is accepted.
  // Quotations: a confirmed one cancelled cancels its order too.
  exports: [CheckoutService, OrderStatusService],
})
export class OrdersModule {}
