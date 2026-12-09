import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import type { MoneyReceived, OrderMoney, Permission } from '@forgea/types';
import {
  AddOrderCostDto,
  GiveDiscountDto,
  GiveShareDto,
  ReceiveMoneyDto,
} from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import {
  CallerPermissions,
  CurrentUser,
  RequirePermission,
} from '../authorization/decorators.js';
import { OrderMoneyService } from './order-money.service.js';

/** One order's money: received, extra, costs, and who got what. */
@Controller('orders/:orderId')
export class OrderMoneyController {
  constructor(private readonly money: OrderMoneyService) {}

  @RequirePermission('people.view')
  @Get('money')
  get(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CallerPermissions() permissions: Permission[],
  ): Promise<OrderMoney> {
    return this.money.forOrder(orderId, permissions.includes('books.view'));
  }

  /** What they paid: the open invoices first, anything above charged on top. */
  @RequirePermission('payments.record')
  @Audit({
    action: 'order.receive',
    targetType: 'Order',
    targetParam: 'orderId',
  })
  @HttpCode(200)
  @Post('receive')
  receive(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ReceiveMoneyDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<MoneyReceived> {
    return this.money.receive(orderId, dto, user.id);
  }

  /** Taken off what they still owe (a credit note): a discount, or the rest forgiven. */
  @RequirePermission('books.manage')
  @Audit({
    action: 'order.discount',
    targetType: 'Order',
    targetParam: 'orderId',
  })
  @HttpCode(204)
  @Post('discount')
  discount(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: GiveDiscountDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.money.discount(orderId, dto, user.id);
  }

  @RequirePermission('people.manage')
  @Audit({ action: 'order.cost', targetType: 'Order', targetParam: 'orderId' })
  @HttpCode(204)
  @Post('costs')
  addCost(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: AddOrderCostDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.money.addCost(orderId, dto, user.id);
  }

  @RequirePermission('people.manage')
  @Audit({
    action: 'order.cost.remove',
    targetType: 'Order',
    targetParam: 'orderId',
  })
  @HttpCode(204)
  @Delete('costs/:id')
  removeCost(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.money.removeCost(orderId, id, user.id);
  }

  @RequirePermission('people.manage')
  @Audit({ action: 'order.share', targetType: 'Order', targetParam: 'orderId' })
  @HttpCode(204)
  @Post('shares')
  give(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: GiveShareDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.money.give(orderId, dto, user.id);
  }

  @RequirePermission('people.manage')
  @Audit({
    action: 'order.share.remove',
    targetType: 'Order',
    targetParam: 'orderId',
  })
  @HttpCode(204)
  @Delete('shares/:id')
  takeBack(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<void> {
    return this.money.takeBack(orderId, id);
  }
}
