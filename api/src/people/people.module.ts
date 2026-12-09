import { Module } from '@nestjs/common';
import { AccountingModule } from '../accounting/accounting.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { InsightsModule } from '../insights/insights.module.js';
import { MailModule } from '../mail/mail.module.js';
import { PartsModule } from '../parts/parts.module.js';
import { StoreSettingsModule } from '../store-settings/store-settings.module.js';
import { OrderMoneyController } from './order-money.controller.js';
import { OrderMoneyService } from './order-money.service.js';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';

/** Who works with the studio, and everything that comes in and goes out of one order. */
@Module({
  imports: [
    DatabaseModule,
    AccountingModule,
    DocumentsModule,
    InsightsModule,
    MailModule,
    PartsModule,
    StoreSettingsModule,
  ],
  controllers: [PeopleController, OrderMoneyController],
  providers: [PeopleService, OrderMoneyService],
})
export class PeopleModule {}
