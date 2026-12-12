import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import {
  SHOWCASE_CLIENT_MAX_LENGTH,
  SHOWCASE_IMAGES_MAX,
  SHOWCASE_ORDER_MAX,
  SHOWCASE_STORY_MAX_LENGTH,
  SHOWCASE_TITLE_MAX_LENGTH,
  SLUG_PATTERN,
  STORAGE_KEY_PATTERN,
} from './constants.js';
import { Trim } from './email.js';
import { OptionalText } from './rules.js';

/** One of the order's models, copied for the page (POST /showcase/:id/model). */
export class ShowcaseModelDto {
  @Matches(STORAGE_KEY_PATTERN, { message: 'Choose one of the order’s models' })
  key!: string;
}

/** A showcase page as the dashboard saves it (the API checks the files and the product). */
export class SaveShowcaseItemDto {
  @Trim()
  @IsString()
  @MinLength(1, { message: 'Give it a title' })
  @MaxLength(SHOWCASE_TITLE_MAX_LENGTH)
  title!: string;

  @Trim()
  @MaxLength(100)
  @Matches(SLUG_PATTERN, {
    message: 'Use lowercase letters, numbers and dashes, e.g. smart-cane-stick',
  })
  slug!: string;

  @Trim()
  @IsString()
  @MinLength(1, { message: 'Write its story' })
  @MaxLength(SHOWCASE_STORY_MAX_LENGTH)
  story!: string;

  /** Who it was made for; visitors see it only with `clientNameShown`. */
  @OptionalText(SHOWCASE_CLIENT_MAX_LENGTH)
  clientName?: string;

  /** The client agreed to be named. */
  @IsBoolean()
  clientNameShown!: boolean;

  /** What the client gave. */
  @IsArray()
  @ArrayMaxSize(SHOWCASE_IMAGES_MAX)
  @ArrayUnique()
  @Matches(STORAGE_KEY_PATTERN, {
    each: true,
    message: 'Upload the pictures again',
  })
  beforeImageKeys: string[] = [];

  /** Photos of the print. */
  @IsArray()
  @ArrayMaxSize(SHOWCASE_IMAGES_MAX)
  @ArrayUnique()
  @Matches(STORAGE_KEY_PATTERN, {
    each: true,
    message: 'Upload the photos again',
  })
  photoKeys: string[] = [];

  /** A model of its own; or `productId`, never both. */
  @IsOptional()
  @Matches(STORAGE_KEY_PATTERN, { message: 'Upload the model again' })
  modelFileKey?: string;

  /** The product whose model it shows. */
  @IsOptional()
  @IsUUID('all', { message: 'Choose the product' })
  productId?: string;

  /** Its place on the page: lowest first. */
  @Type(() => Number)
  @IsInt({ message: 'A whole number' })
  @Min(0)
  @Max(SHOWCASE_ORDER_MAX)
  sortOrder!: number;

  @IsBoolean()
  published!: boolean;
}
