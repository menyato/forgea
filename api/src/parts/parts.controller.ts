import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import type { PartDetail, PartView } from '@forgea/types';
import { MovePartsDto, ReceivePartsDto, SavePartDto } from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import { CurrentUser, RequirePermission } from '../authorization/decorators.js';
import { PartsService } from './parts.service.js';

/** Parts bought, not printed: kept, received, counted and used. */
@Controller('parts')
export class PartsController {
  constructor(private readonly parts: PartsService) {}

  @RequirePermission('materials.view')
  @Get()
  list(): Promise<PartView[]> {
    return this.parts.list();
  }

  @RequirePermission('materials.view')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PartDetail> {
    return this.parts.get(id);
  }

  @RequirePermission('stock.manage')
  @Audit({ action: 'part.create', targetType: 'Part' })
  @Post()
  create(@Body() dto: SavePartDto): Promise<PartDetail> {
    return this.parts.create(dto);
  }

  @RequirePermission('stock.manage')
  @Audit({ action: 'part.update', targetType: 'Part' })
  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SavePartDto,
  ): Promise<PartDetail> {
    return this.parts.update(id, dto);
  }

  @RequirePermission('stock.manage')
  @Audit({ action: 'part.receive', targetType: 'Part' })
  @HttpCode(204)
  @Post(':id/deliveries')
  receive(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReceivePartsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.parts.receive(id, dto, user.id);
  }

  @RequirePermission('stock.manage')
  @Audit({ action: 'part.move', targetType: 'Part' })
  @HttpCode(204)
  @Post(':id/movements')
  move(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MovePartsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.parts.move(id, dto, user.id);
  }
}
