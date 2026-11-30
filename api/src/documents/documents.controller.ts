import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Put,
} from '@nestjs/common';
import type {
  DocumentSettings,
  Printable,
  PrintDelivery,
  PrintInvoice,
  PrintReceipt,
} from '@forgea/types';
import { SaveDocumentSettingsDto } from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import { CurrentUser, RequirePermission } from '../authorization/decorators.js';
import { DocumentSettingsService } from './document-settings.service.js';
import { PrintDocuments } from './print-documents.service.js';

/** What the studio prints: the documents themselves, and how the owner wants them. */
@Controller('documents')
export class DocumentsController {
  constructor(
    private readonly settings: DocumentSettingsService,
    private readonly documents: PrintDocuments,
  ) {}

  @RequirePermission('store.manage')
  @Get('settings')
  get(): Promise<DocumentSettings> {
    return this.settings.get();
  }

  @RequirePermission('store.manage')
  @Audit({
    action: 'documents.settings',
    targetType: 'DocumentSettings',
    targetId: 'documents',
  })
  @Put('settings')
  save(
    @Body() dto: SaveDocumentSettingsDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<DocumentSettings> {
    return this.settings.save(dto, user.id);
  }

  /** Back to the standard forms. */
  @RequirePermission('store.manage')
  @Audit({
    action: 'documents.settings.reset',
    targetType: 'DocumentSettings',
    targetId: 'documents',
  })
  @Delete('settings')
  reset(): Promise<DocumentSettings> {
    return this.settings.reset();
  }

  /** An invoice or credit note (a draft says so). */
  @RequirePermission('invoices.view')
  @Get('invoices/:id')
  invoice(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Printable<PrintInvoice>> {
    return this.documents.invoice(id);
  }

  /** An order as a proforma invoice, before it has one. */
  @RequirePermission('invoices.view')
  @Get('proforma/:orderId')
  proforma(
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<Printable<PrintInvoice>> {
    return this.documents.proforma(orderId);
  }

  /** A payment's receipt (or a refund's). */
  @RequirePermission('invoices.view')
  @Get('receipts/:id')
  receipt(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<Printable<PrintReceipt>> {
    return this.documents.receipt(id);
  }

  /** What goes with an order: its delivery note and parcel label. */
  @RequirePermission('orders.view')
  @Get('deliveries/:orderId')
  delivery(
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<Printable<PrintDelivery>> {
    return this.documents.delivery(orderId);
  }
}
