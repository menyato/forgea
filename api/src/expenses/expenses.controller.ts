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
import type { ExpenseAccount, ExpenseDetail, ExpenseList } from '@forgea/types';
import { PayExpenseDto, SaveExpenseDto } from '@forgea/validation';
import { Audit } from '../audit-log/audit.interceptor.js';
import type { AuthenticatedUser } from '../authorization/authenticated-user.js';
import { CurrentUser, RequirePermission } from '../authorization/decorators.js';
import { ExpensesService } from './expenses.service.js';

/** What the studio pays to run (Dashboard → Expenses). */
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @RequirePermission('books.view')
  @Get()
  list(): Promise<ExpenseList> {
    return this.expenses.list();
  }

  @RequirePermission('books.view')
  @Get('accounts')
  accounts(): Promise<ExpenseAccount[]> {
    return this.expenses.accounts();
  }

  @RequirePermission('books.view')
  @Get(':id')
  one(@Param('id', ParseUUIDPipe) id: string): Promise<ExpenseDetail> {
    return this.expenses.one(id);
  }

  @RequirePermission('books.manage')
  @Audit({ action: 'expense.create', targetType: 'Expense' })
  @Post()
  create(@Body() dto: SaveExpenseDto): Promise<ExpenseDetail> {
    return this.expenses.create(dto);
  }

  @RequirePermission('books.manage')
  @Audit({ action: 'expense.update', targetType: 'Expense' })
  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SaveExpenseDto,
  ): Promise<ExpenseDetail> {
    return this.expenses.update(id, dto);
  }

  /** Paid: booked, and due again a period later. */
  @RequirePermission('books.manage')
  @Audit({ action: 'expense.pay', targetType: 'Expense' })
  @HttpCode(204)
  @Post(':id/payments')
  pay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PayExpenseDto,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.expenses.pay(id, dto, user.id);
  }

  /** A payment undone: the opposite entry, and due again. */
  @RequirePermission('books.manage')
  @Audit({ action: 'expense.unpay', targetType: 'Expense' })
  @HttpCode(204)
  @Delete(':id/payments/:paymentId')
  unpay(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('paymentId', ParseUUIDPipe) paymentId: string,
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<void> {
    return this.expenses.unpay(id, paymentId, user.id);
  }
}
