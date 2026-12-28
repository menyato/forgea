import { TextDecor, TextStyle } from '@forgea/types';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { MONEY_PATTERN, STORAGE_KEY_PATTERN } from './constants.js';
import {
  BOARD_ITEM_KINDS,
  BOARD_LIMITS,
  BOARD_MOTIFS,
  type BoardItemKind,
  type BoardMotif,
  DRAWING,
  KEYCHAIN_SHAPES,
  type KeychainShape,
  LOGO_PLACE_LIMITS,
  MAX_LOGO_INKS,
  SLOT_LIMITS,
  STRETCH_LIMITS,
  SLOT_RELIEFS,
  type SlotRelief,
  SUBTITLE_MAX_CHARS,
} from '@forgea/text3d/design';
import { Trim } from './email.js';
import { OptionalText } from './rules.js';

/** The most characters any personalised text may have (a product may allow fewer). */
export const TEXT_MAX_CHARS = 24;

/** A millimetre measure with at most one decimal, e.g. 12 or 2.5. */
const MM_PATTERN = /^\d{1,3}(\.\d)?$/;
const mm = { message: 'Enter millimetres, e.g. 12 or 2.5' };

/** One letter's own font and colour (curved initials, single letters). */
export class DesignLetterDto {
  @IsOptional()
  @IsUUID()
  fontId?: string;

  @IsOptional()
  @IsUUID()
  colour?: string;
}

/** One thing on a standing initial's or a trophy's face, where the customer put it. */
export class BoardItemDto {
  @IsString()
  @MaxLength(40)
  id!: string;

  @IsIn(BOARD_ITEM_KINDS)
  kind!: BoardItemKind;

  @OptionalText(BOARD_LIMITS.maxTextChars * 2)
  text?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Choose one of the fonts offered' })
  fontId?: string;

  @IsOptional()
  @IsIn(BOARD_MOTIFS, { message: 'Choose a decoration' })
  motif?: BoardMotif;

  @IsOptional()
  @IsUUID('all', { message: 'Choose one of the logos offered' })
  logoId?: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1000)
  @Max(1000)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1000)
  @Max(1000)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(BOARD_LIMITS.minSizeMm)
  @Max(BOARD_LIMITS.maxSizeMm)
  size!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-360)
  @Max(360)
  rotation!: number;

  /** How many times as wide as it is drawn. */
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(STRETCH_LIMITS.min)
  @Max(STRETCH_LIMITS.max)
  stretch?: number;

  @IsUUID('all', { message: 'Choose one of the colours offered' })
  colour!: string;
}

/** A keychain's logo as moved (letter heights from its usual place) and sized (times usual). */
export class LogoPlaceDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-LOGO_PLACE_LIMITS.reach)
  @Max(LOGO_PLACE_LIMITS.reach)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-LOGO_PLACE_LIMITS.reach)
  @Max(LOGO_PLACE_LIMITS.reach)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(LOGO_PLACE_LIMITS.minScale)
  @Max(LOGO_PLACE_LIMITS.maxScale)
  scale!: number;

  /** How many times as wide as it is drawn. */
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(STRETCH_LIMITS.min)
  @Max(STRETCH_LIMITS.max)
  stretch?: number;
}

/** A couple's pieces as moved and sized: the first and second names, the heart, the line. */
export class CouplePlacesDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LogoPlaceDto)
  first?: LogoPlaceDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LogoPlaceDto)
  second?: LogoPlaceDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LogoPlaceDto)
  heart?: LogoPlaceDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => LogoPlaceDto)
  line?: LogoPlaceDto;
}

/** A logo slot as moved (mm from its own place on its face) and sized (its height, mm). */
export class SlotPlaceDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1000)
  @Max(1000)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(-1000)
  @Max(1000)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(SLOT_LIMITS.minHeightMm)
  @Max(SLOT_LIMITS.maxHeightMm)
  size!: number;

  /** How many times as wide as it is drawn. */
  @IsOptional()
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(STRETCH_LIMITS.min)
  @Max(STRETCH_LIMITS.max)
  stretch?: number;
}

/**
 * The customer's design for a personalised product. The API checks the rest against the
 * product: its length, the font having every letter, the colours being offered.
 */
export class TextDesignDto {
  /** May be empty only on a keychain carrying a logo (`designProblem` says so). */
  @Trim()
  @IsString()
  @MaxLength(TEXT_MAX_CHARS * 2)
  text!: string;

  @IsUUID('all', { message: 'Choose a font' })
  fontId!: string;

  @IsUUID('all', { message: 'Choose a colour' })
  textColour!: string;

  @IsOptional()
  @IsUUID()
  baseColour?: string;

  /** Big initial: the initial and decorations' colour; couple: the heart's. */
  @IsOptional()
  @IsUUID()
  accentColour?: string;

  /** Big initial: the initial's own font. */
  @IsOptional()
  @IsUUID()
  accentFontId?: string;

  /** Big initial: the decorations chosen (none: the product's own). */
  @IsOptional()
  @IsIn(Object.values(TextDecor), { message: 'Choose the decorations' })
  decor?: TextDecor;

  /** Big initial: the decorations' own colour. */
  @IsOptional()
  @IsUUID()
  decorColour?: string;

  /** Big initial and couple: a smaller line under the name (weight, birth date, a date). */
  @OptionalText(SUBTITLE_MAX_CHARS * 2)
  subtitle?: string;

  /** The size: a letter height the product offers (mm). */
  @IsOptional()
  @Matches(MM_PATTERN, mm)
  heightMm?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(TEXT_MAX_CHARS)
  @ValidateNested({ each: true })
  @Type(() => DesignLetterDto)
  letters?: DesignLetterDto[];

  /** A name keychain's plate shape (one the product offers). */
  @IsOptional()
  @IsIn(KEYCHAIN_SHAPES, { message: 'Choose one of the shapes offered' })
  shape?: KeychainShape;

  /** A name keychain's logo beside the name: one the product offers, or the customer's own. */
  @IsOptional()
  @IsUUID('all', { message: 'Choose one of the logos offered' })
  logoId?: string;

  /** The logo in its own colours: an offered colour for each of the logo's, in its order. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LOGO_INKS)
  @IsUUID('all', { each: true, message: 'Choose one of the colours offered' })
  logoColours?: string[];

  /** The keychain's logo, or the big initial's name, moved and sized by the customer. */
  @IsOptional()
  @ValidateNested()
  @Type(() => LogoPlaceDto)
  logoPlace?: LogoPlaceDto;

  /** The couple's names, heart and line, moved and sized by the customer. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CouplePlacesDto)
  couplePlaces?: CouplePlacesDto;

  /** Standing initials and trophies: what is on its face, where the customer put it. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(BOARD_LIMITS.maxItems)
  @ValidateNested({ each: true })
  @Type(() => BoardItemDto)
  items?: BoardItemDto[];
}

/** One colour's solid, as the browser measured it. */
export class MeasuredPartDto {
  @IsUUID()
  colour!: string;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(10_000_000)
  volumeMm3!: number;
}

/** The piece's size as the browser measured it (mm). */
export class MeasuredSizeDto {
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(2000)
  x!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(2000)
  y!: number;

  @IsNumber({ allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(2000)
  z!: number;
}

/**
 * The browser's measurement of the design it built for the preview: lets the live price and
 * the cart skip building it again on the server. Checkout always builds it on the server.
 */
export class DesignMeasurementDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(TEXT_MAX_CHARS + 4)
  @ValidateNested({ each: true })
  @Type(() => MeasuredPartDto)
  parts!: MeasuredPartDto[];

  @ValidateNested()
  @Type(() => MeasuredSizeDto)
  size!: MeasuredSizeDto;
}

/** A personalised product's settings (Dashboard → product → Personalised text). */
export class ProductTextDto {
  @IsIn(Object.values(TextStyle), { message: 'Choose how the pieces are made' })
  style!: TextStyle;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(TEXT_MAX_CHARS)
  maxChars!: number;

  @Matches(MM_PATTERN, mm)
  letterHeightMm!: string;

  @Matches(MM_PATTERN, mm)
  letterDepthMm!: string;

  @Matches(MM_PATTERN, mm)
  baseDepthMm!: string;

  @Matches(MM_PATTERN, mm)
  maxWidthMm!: string;

  @IsUUID('all', { message: 'Choose the colours customers pick from' })
  colourGroupId!: string;

  @Matches(MONEY_PATTERN, { message: 'Enter an amount, e.g. 1.50' })
  extraColourPrice: string = '0';

  /** More letter heights customers may choose (mm), besides letterHeightMm. */
  @IsArray()
  @ArrayMaxSize(6, { message: 'At most 6 more sizes' })
  @Matches(MM_PATTERN, {
    each: true,
    message: 'Sizes are millimetres, e.g. 15',
  })
  sizesMm: string[] = [];

  /** The colours a design starts with: option values of the colour group. */
  @IsOptional()
  @IsUUID()
  defaultColourId?: string;

  @IsOptional()
  @IsUUID()
  defaultBaseColourId?: string;

  @IsOptional()
  @IsUUID()
  defaultAccentColourId?: string;

  /** Big initial pieces: the decorations (required for them, the API checks). */
  @IsOptional()
  @IsIn(Object.values(TextDecor), { message: 'Choose the decorations' })
  decor?: TextDecor;

  /** Name keychains: the plate shapes customers choose from (none: it follows the letters). */
  @IsArray()
  @ArrayMaxSize(4)
  @IsIn(KEYCHAIN_SHAPES, { each: true, message: 'Choose the shapes offered' })
  shapes: KeychainShape[] = [];

  /** Name keychains: the studio's logos customers may add beside their name. */
  @IsArray()
  @ArrayMaxSize(12, { message: 'At most 12 logos' })
  @IsUUID('all', { each: true, message: 'Choose the logos offered' })
  logoIds: string[] = [];

  /** Name keychains: customers may bring their own logo (beside their name or alone). */
  @IsOptional()
  @IsBoolean()
  ownLogo?: boolean;

  /** The example name the shop shows (the sample, its looks, its 3D card); none: the shop's. */
  @OptionalText(40)
  sample?: string;
}

/** A new font, from an uploaded file (POST /uploads/font). */
export class SaveFontDto {
  @Matches(STORAGE_KEY_PATTERN, { message: 'Upload the font again' })
  fileKey!: string;

  /** As customers see it; empty = the font's own name. */
  @OptionalText(60)
  name?: string;
}

export class UpdateFontDto {
  @Trim()
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name!: string;

  @IsBoolean()
  active!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder!: number;
}

/** A point or direction in the model file's millimetres (x, y, z). */
const COORD = { message: 'Place it on the model' };

/** Where a slot sits on the model (see @forgea/text3d SlotPlacement). */
export class SlotPlacementDto {
  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsNumber({ allowNaN: false, allowInfinity: false }, { each: true, ...COORD })
  @Min(-5000, { each: true, ...COORD })
  @Max(5000, { each: true, ...COORD })
  origin!: [number, number, number];

  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsNumber({ allowNaN: false, allowInfinity: false }, { each: true, ...COORD })
  @Min(-1, { each: true, ...COORD })
  @Max(1, { each: true, ...COORD })
  normal!: [number, number, number];

  @IsArray()
  @ArrayMinSize(3)
  @ArrayMaxSize(3)
  @IsNumber({ allowNaN: false, allowInfinity: false }, { each: true, ...COORD })
  @Min(-1, { each: true, ...COORD })
  @Max(1, { each: true, ...COORD })
  up!: [number, number, number];

  /** The flat area under it (@forgea/text3d `faceAround`); its numbers are checked by the API. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @IsArray({ each: true })
  face?: number[][];

  /** What stands in front of that area (@forgea/text3d `inFrontAround`); checked by the API. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @IsArray({ each: true })
  blocked?: number[][];
}

/** Text or a logo added to a product's model (see @forgea/text3d DesignSlot). */
export class DesignSlotDto {
  @Matches(/^[a-z0-9-]{1,40}$/, { message: 'Add the slot again' })
  id!: string;

  @IsIn(['TEXT', 'LOGO'])
  kind!: 'TEXT' | 'LOGO';

  @Trim()
  @IsString()
  @MinLength(1, { message: 'Name it, e.g. Name or Logo' })
  @MaxLength(40)
  label!: string;

  @IsBoolean()
  editable!: boolean;

  @ValidateNested()
  @Type(() => SlotPlacementDto)
  placement!: SlotPlacementDto;

  @Type(() => Number)
  @IsNumber({}, mm)
  @Min(3, mm)
  @Max(200, mm)
  heightMm!: number;

  @Type(() => Number)
  @IsNumber({}, mm)
  @Min(3, mm)
  @Max(400, mm)
  maxWidthMm!: number;

  @Type(() => Number)
  @IsNumber({}, mm)
  @Min(0.4, mm)
  @Max(10, mm)
  depthMm!: number;

  /** The colour it prints in: one of the product's colour choices. */
  @IsUUID('all', { message: 'Choose its colour' })
  colour!: string;

  @OptionalText(40)
  defaultText?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(40)
  maxChars?: number;

  @IsOptional()
  @IsUUID('all', { message: 'Choose its font' })
  defaultFontId?: string;

  @IsOptional()
  @IsUUID('all', { message: 'Choose the logo' })
  logoId?: string;

  @IsOptional()
  @IsBoolean()
  defaultOn?: boolean;

  /** Raised out of the surface (default) or flush with it, an inlay. */
  @IsOptional()
  @IsIn(SLOT_RELIEFS)
  relief?: SlotRelief;

  /** How far inside the edge of the place it sits on it keeps (inside a border line). */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, mm)
  @Min(0, mm)
  @Max(30, mm)
  edgeMm?: number;

  /** Centred across the free part of its row on the face. */
  @IsOptional()
  @IsBoolean()
  centred?: boolean;

  /** The gap it keeps from the slots before it and from what stands in front of it. */
  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, mm)
  @Min(0, mm)
  @Max(30, mm)
  gapMm?: number;

  /** Logo: the studio's logos customers may pick from. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @IsUUID('all', {
    each: true,
    message: 'Choose the logos from the Logos page',
  })
  logoChoices?: string[];
}

/** A line or a sticker drawn on the model (`drawingProblem` checks its spots). */
export class DrawnMarkDto {
  @IsUUID('all', { message: 'Choose one of the colours offered' })
  colour!: string;

  @IsNumber()
  width!: number;

  @IsArray()
  @ArrayMaxSize(DRAWING.maxSpots * 6)
  @IsInt({ each: true })
  points!: number[];

  @IsOptional()
  @IsIn(BOARD_MOTIFS)
  motif?: BoardMotif;

  @IsOptional()
  @IsNumber()
  turn?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DRAWING.reliefSide ** 2)
  @IsInt({ each: true })
  relief?: number[];
}

/** What a customer chose for one of a product's slots. */
export class SlotChoiceDto {
  @Matches(/^[a-z0-9-]{1,40}$/)
  slotId!: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  text?: string;

  @IsOptional()
  @IsUUID()
  fontId?: string;

  @IsOptional()
  @IsBoolean()
  on?: boolean;

  @IsOptional()
  @IsUUID()
  colour?: string;

  /** An editable logo slot: the customer's own logo (POST /logos/yours). */
  @IsOptional()
  @IsUUID()
  logoId?: string;

  /** A logo in its own colours: an offered colour for each of the logo's. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_LOGO_INKS)
  @IsUUID('all', { each: true, message: 'Choose one of the colours offered' })
  logoColours?: string[];

  /** Where the customer moved it on its face, and how tall they made it. */
  @IsOptional()
  @ValidateNested()
  @Type(() => SlotPlaceDto)
  place?: SlotPlaceDto;

  /** Moved to the face another of the product's places is on. */
  @IsOptional()
  @Matches(/^[a-z0-9-]{1,40}$/)
  face?: string;

  /** What the customer drew on the model. */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(DRAWING.maxMarks)
  @ValidateNested({ each: true })
  @Type(() => DrawnMarkDto)
  marks?: DrawnMarkDto[];
}

/** A logo's name and order, or switched off (a logo is never deleted once used). */
export class UpdateLogoDto {
  @Trim()
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name!: string;

  @IsBoolean()
  active!: boolean;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder: number = 0;
}

/** A new logo's name (its SVG file comes with it, POST /logos). */
export class NewLogoDto {
  @Trim()
  @IsString()
  @MinLength(1, { message: 'Enter a name' })
  @MaxLength(60)
  name!: string;
}
