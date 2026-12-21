import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { TextStudioModule } from '../text-studio/text-studio.module.js';
import { LightPanelFiles } from './light-panel-files.js';
import {
  LightPanelsController,
  OrderLightPanelsController,
} from './light-panels.controller.js';
import { LightPanelsRepository } from './light-panels.repository.js';
import { LightPanelsService } from './light-panels.service.js';
import { UnusedLightPanelsCleaner } from './unused-light-panels-cleaner.js';

/** Products that light up: customers' own panels, their prices and print files. */
@Module({
  imports: [DatabaseModule, TextStudioModule],
  controllers: [LightPanelsController, OrderLightPanelsController],
  providers: [
    LightPanelFiles,
    LightPanelsRepository,
    LightPanelsService,
    UnusedLightPanelsCleaner,
  ],
  exports: [LightPanelsService],
})
export class LightPanelsModule {}
