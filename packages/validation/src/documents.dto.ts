import {
  DOCUMENT_ALIGNS,
  DOCUMENT_HEADERS,
  DOCUMENT_LIMITS,
  DOCUMENT_LOGOS,
  type DocumentAlign,
  type DocumentHeader,
  type DocumentLogo,
  type Paper,
  PAPER_KEYS,
} from '@forgea/types';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
  ValidateNested,
} from 'class-validator';
import { Trim } from './email.js';

/** An object whose values all pass: the forms' words and parts, by name. */
const Each = (
  name: string,
  message: string,
  ok: (value: unknown) => boolean,
): PropertyDecorator =>
  ((target: object, propertyName: string) => {
    registerDecorator({
      name,
      target: target.constructor,
      propertyName,
      options: { message },
      validator: {
        validate: (v: unknown) =>
          typeof v === 'object' &&
          v !== null &&
          Object.keys(v).length <= 60 &&
          Object.values(v).every(ok),
      },
    });
  }) as PropertyDecorator;

/** Who the papers come from. */
class DocumentBusinessDto {
  @Trim()
  @IsString()
  @MinLength(1, { message: 'Enter the name on the papers' })
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  name!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  tagline!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxText)
  address!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  phone!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  email!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  website!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxLine)
  taxNumber!: string;
}

/** How every form looks. */
class DocumentLookDto {
  @IsIn(DOCUMENT_LOGOS)
  logo!: DocumentLogo;

  @IsNumber()
  @Min(DOCUMENT_LIMITS.minLogoMm)
  @Max(DOCUMENT_LIMITS.maxLogoMm)
  logoWidthMm!: number;

  @IsIn(DOCUMENT_ALIGNS)
  logoAlign!: DocumentAlign;

  @IsIn(DOCUMENT_HEADERS)
  header!: DocumentHeader;

  /** Left out or null: the brand's own accent. */
  @IsOptional()
  @Matches(/^#[0-9a-fA-F]{6}$/, { message: 'Choose a colour' })
  accent?: string | null;

  @IsNumber()
  @Min(DOCUMENT_LIMITS.minTextPercent)
  @Max(DOCUMENT_LIMITS.maxTextPercent)
  textPercent!: number;
}

/** One form: its paper, its own text, and the words and parts the owner changed. */
class DocumentFormDto {
  @IsIn(PAPER_KEYS)
  paper!: Paper;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxText)
  intro!: string;

  @Trim()
  @IsString()
  @MaxLength(DOCUMENT_LIMITS.maxText)
  footer!: string;

  @IsObject()
  @Each(
    'words',
    `Words are at most ${DOCUMENT_LIMITS.maxLabel} characters`,
    (v) => typeof v === 'string' && v.length <= DOCUMENT_LIMITS.maxLabel,
  )
  words!: Record<string, string>;

  @IsObject()
  @Each('parts', 'Show it or not', (v) => typeof v === 'boolean')
  parts!: Record<string, boolean>;
}

class DocumentFormsDto {
  @ValidateNested()
  @Type(() => DocumentFormDto)
  INVOICE!: DocumentFormDto;

  @ValidateNested()
  @Type(() => DocumentFormDto)
  RECEIPT!: DocumentFormDto;

  @ValidateNested()
  @Type(() => DocumentFormDto)
  DELIVERY!: DocumentFormDto;

  @ValidateNested()
  @Type(() => DocumentFormDto)
  LABEL!: DocumentFormDto;
}

/** The printed forms as the owner set them (Dashboard → Printed forms). */
export class SaveDocumentSettingsDto {
  @IsObject()
  @ValidateNested()
  @Type(() => DocumentBusinessDto)
  business!: DocumentBusinessDto;

  @IsObject()
  @ValidateNested()
  @Type(() => DocumentLookDto)
  look!: DocumentLookDto;

  @IsObject()
  @ValidateNested()
  @Type(() => DocumentFormsDto)
  forms!: DocumentFormsDto;
}
