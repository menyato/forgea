import { OrderCollect, OrderStatus } from '@forgea/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { MONEY_PATTERN, STATUS_NOTE_MAX_LENGTH } from './constants.js';
import { Trim } from './email.js';
import { CursorPageQuery } from './pagination.dto.js';
import { OptionalText } from './rules.js';
import { ClientColours } from './client-colours.js';

/** Staff move an order to its next status; the note is shown to the customer. */
export class ChangeOrderStatusDto {
  @IsIn(Object.values(OrderStatus))
  status!: OrderStatus;

  @OptionalText(STATUS_NOTE_MAX_LENGTH)
  note?: string;

  /** The status the page showed: the change is refused if someone changed it since. */
  @IsOptional()
  @IsIn(Object.values(OrderStatus))
  expectedStatus?: OrderStatus;
}

/** What the courier does with an order's money, as the studio decides it. */
export class OrderCourierDto {
  @IsIn(Object.values(OrderCollect))
  collect!: OrderCollect;

  /** What to collect, with AMOUNT only. */
  @ValidateIf((o: OrderCourierDto) => o.collect === OrderCollect.AMOUNT)
  @Matches(MONEY_PATTERN, { message: 'Enter an amount, e.g. 25.00' })
  amount?: string;

  /** Whether the delivery company keeps the delivery fee; left out: the settings decide. */
  @IsOptional()
  @IsBoolean()
  keepsFee?: boolean;

  /** The studio delivers it itself. */
  @IsOptional()
  @IsBoolean()
  selfDelivery?: boolean;
}

/** "My Orders": newest first, paged. */
export class MyOrdersQuery extends CursorPageQuery {}

/** Removing a test order: its number typed again, as a confirmation. */
export class RemoveTestOrderDto {
  @Trim()
  @IsString()
  @MaxLength(40)
  confirm!: string;
}

/** A colour of a 3MF order line and the reel it prints from. */
export class OrderFilamentDto {
  @IsString()
  @MaxLength(80)
  colour!: string;

  @IsUUID()
  stockItemId!: string;
}

export class OrderLineFilamentsDto {
  @IsUUID()
  orderItemId!: string;

  @IsArray()
  @ArrayMaxSize(16)
  @ValidateNested({ each: true })
  @Type(() => OrderFilamentDto)
  colours!: OrderFilamentDto[];

  /**
   * The colours of the line's file the client sends themselves, exactly these (given: the line
   * is marked again). They need no reel, and stock gives none of them.
   */
  @ClientColours()
  clientColours?: string[];
}

/** PUT /orders/:id/filaments: the reels each 3MF line's colours print from. */
export class SaveOrderFilamentsDto {
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => OrderLineFilamentsDto)
  lines!: OrderLineFilamentsDto[];
}
