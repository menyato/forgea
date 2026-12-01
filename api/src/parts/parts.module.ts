import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { PartsController } from './parts.controller.js';
import { PartsRepository } from './parts.repository.js';
import { PartsService } from './parts.service.js';

/** What is bought, not printed (screws, cables, boxes): its stock and what it costs. */
@Module({
  imports: [DatabaseModule, AccountingModule],
  controllers: [PartsController],
  providers: [PartsService, PartsRepository],
  // Orders take their parts when they go into production; an order's own costs take some too.
  exports: [PartsRepository, PartsService],
})
export class PartsModule {}
