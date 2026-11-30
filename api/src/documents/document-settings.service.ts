import { Injectable } from '@nestjs/common';
import { type DocumentSettings, documentSettings } from '@forgea/types';
import type { SaveDocumentSettingsDto } from '@forgea/validation';
import { DocumentsRepository } from './documents.repository.js';

/** How the printed forms look and read: the owner's settings over the standard ones. */
@Injectable()
export class DocumentSettingsService {
  constructor(private readonly documents: DocumentsRepository) {}

  async get(): Promise<DocumentSettings> {
    return documentSettings(await this.documents.settings());
  }

  async save(
    dto: SaveDocumentSettingsDto,
    adminId: string,
  ): Promise<DocumentSettings> {
    const clean = documentSettings(dto);
    await this.documents.save(clean, adminId);
    return clean;
  }

  async reset(): Promise<DocumentSettings> {
    await this.documents.clear();
    return this.get();
  }
}
