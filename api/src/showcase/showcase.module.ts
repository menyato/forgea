import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module.js';
import { UploadsModule } from '../uploads/uploads.module.js';
import { ShowcaseController } from './showcase.controller.js';
import { ShowcaseRepository } from './showcase.repository.js';
import { ShowcaseService } from './showcase.service.js';

/** Custom work shown to visitors, set up in the dashboard. */
@Module({
  imports: [DatabaseModule, UploadsModule],
  controllers: [ShowcaseController],
  providers: [ShowcaseService, ShowcaseRepository],
})
export class ShowcaseModule {}
