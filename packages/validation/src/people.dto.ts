import { ShareBase, ShareReason } from '@forgea/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { Trim } from './email.js';

const MONEY = /^\d{1,8}(\.\d{1,2})?$/;
const QUANTITY = /^\d{1,8}(\.\d{1,2})?$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const amount = { message: 'Enter an amount, e.g. 6.00' };
const quantity = { message: 'Enter how many, e.g. 4' };
const some = { message: 'More than 0' };

export class SavePersonDto {
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Enter a name' })
  @MaxLength(80)
  name!: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(80)
  role: string = '';

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(40)
  phone?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note: string = '';

  /** Suggested when they are given a share. */
  @IsOptional()
  @Matches(/^(100|\d{1,2})(\.\d{1,2})?$/, { message: 'A percentage, 0 to 100' })
  percent?: string;

  @ValidateIf((o: SavePersonDto) => o.percent !== undefined)
  @IsIn(Object.values(ShareBase), { message: 'Choose what it is a share of' })
  base?: ShareBase;

  @IsBoolean()
  active!: boolean;
}

/** A one-time form key, where the money came from or went, and the day. */
class PaidDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @IsOptional()
  @IsIn(['CASH', 'BANK'])
  paidFrom?: 'CASH' | 'BANK';

  @IsOptional()
  @Matches(DAY, { message: 'Choose the day' })
  date?: string;
}

/** Someone's share of an order: an amount, or a percentage of a base. Paid now, or owed. */
export class GiveShareDto extends PaidDto {
  @ValidateIf((o: GiveShareDto) => !o.newPerson)
  @IsUUID('all', { message: 'Choose who' })
  personId?: string;

  /** Someone not on the list yet. */
  @IsOptional()
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Enter a name' })
  @MaxLength(80)
  newPerson?: string;

  @IsIn(Object.values(ShareReason), { message: 'Choose what it is for' })
  reason!: ShareReason;

  @ValidateIf((o: GiveShareDto) => o.percent === undefined)
  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount?: string;

  @IsOptional()
  @Matches(/^(100|\d{1,2})(\.\d{1,2})?$/, { message: 'A percentage, 1 to 100' })
  @Matches(/[1-9]/, some)
  percent?: string;

  @ValidateIf((o: GiveShareDto) => o.percent !== undefined)
  @IsIn(Object.values(ShareBase), { message: 'Choose what it is a share of' })
  base?: ShareBase;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  note: string = '';
}

/** Shares paid to someone: the ones ticked. */
export class PaySharesDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Tick what you are paying' })
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  shareIds!: string[];

  @IsIn(['CASH', 'BANK'])
  paidFrom!: 'CASH' | 'BANK';

  @Matches(DAY, { message: 'Choose the day' })
  date!: string;
}

/** What an order cost besides making it: typed, or parts off the shelf. */
export class AddOrderCostDto extends PaidDto {
  @ValidateIf((o: AddOrderCostDto) => !o.partId)
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Say what it is, e.g. Screws' })
  @MaxLength(80)
  label?: string;

  @ValidateIf((o: AddOrderCostDto) => !o.partId)
  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount?: string;

  @IsOptional()
  @IsUUID()
  partId?: string;

  @ValidateIf((o: AddOrderCostDto) => o.partId !== undefined)
  @Matches(QUANTITY, quantity)
  @Matches(/[1-9]/, some)
  quantity?: string;

  @IsOptional()
  @IsBoolean()
  onInvoice?: boolean;
}

/** Money received on an order: its open invoices first; the rest is charged on top. */
export class ReceiveMoneyDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount!: string;

  @IsIn(['CASH', 'BANK'])
  method!: 'CASH' | 'BANK';

  @Matches(DAY, { message: 'Choose the day' })
  date!: string;

  /** What anything above the invoices is for. */
  @IsOptional()
  @IsIn(['DELIVERY', 'GOODS'])
  extraFor?: 'DELIVERY' | 'GOODS';

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(80)
  extraLabel?: string;

  /** Email the customer their invoice, with this payment on it, once it is recorded. */
  @IsOptional()
  @IsBoolean()
  emailInvoice?: boolean;
}

/** An amount taken off a posted invoice: a discount, or the rest forgiven. */
export class GiveDiscountDto {
  @IsOptional()
  @IsUUID()
  requestKey?: string;

  @Matches(MONEY, amount)
  @Matches(/[1-9]/, some)
  amount!: string;

  /** Said on the credit note. */
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Say why, e.g. Friends and family' })
  @MaxLength(80)
  reason!: string;

  @Matches(DAY, { message: 'Choose the day' })
  date!: string;
}

export class SavePartDto {
  @Trim()
  @IsString()
  @MinLength(2, { message: 'Enter a name, e.g. M3 screw 8 mm' })
  @MaxLength(80)
  name!: string;

  @Trim()
  @IsString()
  @MinLength(1, { message: 'How it is counted, e.g. piece' })
  @MaxLength(20)
  unit!: string;

  @Matches(/^\d{1,6}(\.\d{1,4})?$/, { message: 'What one costs, e.g. 0.05' })
  unitCost!: string;

  @IsOptional()
  @Matches(QUANTITY, quantity)
  lowStock?: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note: string = '';

  @IsBoolean()
  active!: boolean;
}

/** Parts bought: how many for how much; paid, it is booked. */
export class ReceivePartsDto extends PaidDto {
  @Matches(QUANTITY, quantity)
  @Matches(/[1-9]/, some)
  quantity!: string;

  /** For all of them, USD. */
  @Matches(MONEY, amount)
  total!: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  note: string = '';
}

/** Parts counted (what is there replaces what was shown), or used for something. */
export class MovePartsDto {
  @IsIn(['COUNTED', 'USED'])
  kind!: 'COUNTED' | 'USED';

  @Matches(QUANTITY, quantity)
  quantity!: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  note: string = '';
}

/** What one piece of a product is made of: a part, or another product. */
export class ProductComponentDto {
  @ValidateIf((o: ProductComponentDto) => !o.componentId)
  @IsUUID('all', { message: 'Choose a part or a product' })
  partId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Choose a part or a product' })
  componentId?: string;

  @Type(() => String)
  @Matches(QUANTITY, quantity)
  @Matches(/[1-9]/, some)
  quantity!: string;
}
