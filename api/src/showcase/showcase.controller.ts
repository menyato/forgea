import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import type {
  AdminShowcaseDetail,
  AdminShowcaseView,
  ShowcaseOfOrder,
  ShowcaseProduct,
  ShowcaseView,
} from '@forgea/types';
import { SaveShowcaseItemDto, ShowcaseModelDto } from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import {
  CurrentUser,
  Public,
  RequirePermission,
} from '../authorization/decorators.js';
import { ShowcaseService } from './showcase.service.js';

/** Custom work shown to visitors: the public pages read it; the owner sets it up. */
@Controller('showcase')
export class ShowcaseController {
  constructor(private readonly showcase: ShowcaseService) {}

  /** Public: the published pages, in the owner's order. */
  @Public()
  @Get('published')
  published(): Promise<ShowcaseView[]> {
    return this.showcase.published();
  }

  @Public()
  @Get('published/:slug')
  publishedBySlug(@Param('slug') slug: string): Promise<ShowcaseView> {
    return this.showcase.publishedBySlug(slug);
  }

  @RequirePermission('showcase.manage')
  @Get()
  list(): Promise<AdminShowcaseView[]> {
    return this.showcase.list();
  }

  @RequirePermission('showcase.manage')
  @Get('products')
  products(): Promise<ShowcaseProduct[]> {
    return this.showcase.products();
  }

  @RequirePermission('showcase.manage')
  @Get('orders/:orderId')
  ofOrder(
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<ShowcaseOfOrder> {
    return this.showcase.ofOrder(orderId);
  }

  /** The order's page: the one it has, or a new one filled in from it. */
  @RequirePermission('showcase.manage')
  @Audit({
    action: 'showcase.start',
    targetType: 'Order',
    targetParam: 'orderId',
  })
  @Post('orders/:orderId')
  startFrom(
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<AdminShowcaseView> {
    return this.showcase.startFrom(orderId, user.id);
  }

  /** Another of its order's models, copied for the page. */
  @RequirePermission('showcase.manage')
  @Audit({ action: 'showcase.model', targetType: 'ShowcaseItem' })
  @Post(':id/model')
  orderModel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ShowcaseModelDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<{ key: string }> {
    return this.showcase.orderModel(id, dto.key, user.id);
  }

  @RequirePermission('showcase.manage')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<AdminShowcaseDetail> {
    return this.showcase.get(id);
  }

  @RequirePermission('showcase.manage')
  @Audit({ action: 'showcase.create', targetType: 'ShowcaseItem' })
  @Post()
  create(@Body() dto: SaveShowcaseItemDto): Promise<AdminShowcaseView> {
    return this.showcase.create(dto);
  }

  @RequirePermission('showcase.manage')
  @Audit({ action: 'showcase.update', targetType: 'ShowcaseItem' })
  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveShowcaseItemDto,
  ): Promise<AdminShowcaseView> {
    return this.showcase.update(id, dto);
  }
}
