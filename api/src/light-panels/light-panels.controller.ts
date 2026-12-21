import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { LightPanelView } from '@forgea/types';
import { LightLogoPanelDto, LightPicturePanelDto } from '@forgea/validation';
import { Public, RequirePermission } from '../authorization/decorators.js';
import { THROTTLE } from '../security/throttle-policies.js';
import { UploadSlots } from '../uploads/upload-slots.interceptor.js';
import { LightPanelFiles } from './light-panel-files.js';
import {
  LIGHT_MAP_MAX_BYTES,
  LightPanelsService,
} from './light-panels.service.js';

@Controller('light-panels')
export class LightPanelsController {
  constructor(private readonly panels: LightPanelsService) {}

  /**
   * A customer's picture made into a panel: the layer map their browser made from it (the
   * picture itself is never sent), gzipped. Anyone may make one: visitors design first.
   */
  @Public()
  @Throttle(THROTTLE.upload)
  @Post()
  @UseInterceptors(
    UploadSlots,
    FileInterceptor('file', {
      limits: { fileSize: LIGHT_MAP_MAX_BYTES, files: 1, fields: 2 },
    }),
  )
  picture(
    @Body() dto: LightPicturePanelDto,
    @UploadedFile() file: Express.Multer.File | undefined,
  ): Promise<LightPanelView> {
    return this.panels.picture(dto, file?.buffer);
  }

  /** A logo inlaid in flat colours. */
  @Public()
  @Throttle(THROTTLE.upload)
  @Post('logo')
  logo(@Body() dto: LightLogoPanelDto): Promise<LightPanelView> {
    return this.panels.logo(dto);
  }
}

/** The panel of an order line, for the team. */
@Controller('orders')
export class OrderLightPanelsController {
  constructor(private readonly files: LightPanelFiles) {}

  /** Its print project (3MF): one body per filament, face down, with the panel's settings. */
  @RequirePermission('orders.view')
  @Get(':id/items/:itemId/light-panel')
  async project(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
  ): Promise<StreamableFile> {
    const file = await this.files.project(id, itemId);
    return new StreamableFile(file.bytes, {
      type: 'model/3mf',
      disposition: `attachment; filename="${file.name}"`,
      length: file.bytes.byteLength,
    });
  }
}
