import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { StoreSettingsModule } from '../store-settings/store-settings.module.js';
import { DocumentsController } from './documents.controller.js';
import { DocumentsRepository } from './documents.repository.js';
import { DocumentSettingsService } from './document-settings.service.js';
import { PrintDocuments } from './print-documents.service.js';

/** Printed forms: invoices, receipts, delivery notes and parcel labels, as the owner set them. */
@Module({
  imports: [DatabaseModule, AccountingModule, StoreSettingsModule],
  controllers: [DocumentsController],
  providers: [DocumentsRepository, DocumentSettingsService, PrintDocuments],
  // Order money emails an invoice as it prints.
  exports: [PrintDocuments],
})
export class DocumentsModule {}
