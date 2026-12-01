import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
} from '@nestjs/common';
import type { PersonDetail, PersonView } from '@forgea/types';
import { PaySharesDto, SavePersonDto } from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import { CurrentUser, RequirePermission } from '../authorization/decorators.js';
import { PeopleService } from './people.service.js';

/** The people who work with the studio, what they got of orders and what is owed to them. */
@Controller('people')
export class PeopleController {
  constructor(private readonly people: PeopleService) {}

  @RequirePermission('people.view')
  @Get()
  list(): Promise<PersonView[]> {
    return this.people.list();
  }

  @RequirePermission('people.view')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string): Promise<PersonDetail> {
    return this.people.get(id);
  }

  @RequirePermission('people.manage')
  @Audit({ action: 'person.create', targetType: 'Person' })
  @Post()
  create(@Body() dto: SavePersonDto): Promise<PersonDetail> {
    return this.people.create(dto);
  }

  @RequirePermission('people.manage')
  @Audit({ action: 'person.update', targetType: 'Person' })
  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SavePersonDto,
  ): Promise<PersonDetail> {
    return this.people.update(id, dto);
  }

  /** Shares paid to them: one entry in the books for each. */
  @RequirePermission('people.manage')
  @Audit({ action: 'person.pay', targetType: 'Person' })
  @HttpCode(204)
  @Post(':id/payments')
  pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PaySharesDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.people.pay(id, dto, user.id);
  }

  /** A share paid by mistake: the opposite entry, and it is owed again. */
  @RequirePermission('people.manage')
  @Audit({ action: 'person.unpay', targetType: 'OrderShare' })
  @HttpCode(204)
  @Delete('shares/:id/payment')
  unpay(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.people.unpay(id, user.id);
  }
}
