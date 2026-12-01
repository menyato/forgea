import { ExpenseEvery, ExpenseSource } from '@forgea/types';
import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { Trim } from './email.js';

const MONEY = /^\d{1,8}(\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const amount = { message: 'Enter an amount, e.g. 20.00' };
const some = { message: 'More than 0' };
const day = { message: 'Choose the day' };

/** Something the studio pays to run: how much, how often, and when next. */
export class SaveExpenseDto {
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Enter a name, e.g. Google Workspace' })
  @MaxLength(80)
  name!: string;

  @IsIn(Object.values(ExpenseEvery), { message: 'Choose how often' })
  every!: ExpenseEvery;

  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount!: string;

  @IsUUID('all', { message: 'Choose what kind of expense it is' })
  accountId!: string;

  @IsIn(Object.values(ExpenseSource), { message: 'Choose how it is paid' })
  paidFrom!: ExpenseSource;

  /** The next day it is due; none: nothing to come. */
  @IsOptional()
  @Matches(DAY, day)
  dueOn?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note: string = '';

  @IsBoolean()
  active!: boolean;
}

/** An expense paid: booked, and its next day moves on. */
export class PayExpenseDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount!: string;

  @IsIn(Object.values(ExpenseSource), { message: 'Choose how it was paid' })
  paidFrom!: ExpenseSource;

  @Matches(DAY, day)
  date!: string;
}
