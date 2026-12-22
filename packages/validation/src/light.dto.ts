import {
  FLAT_PLACE_LIMITS,
  LIGHT_MODES,
  LIGHT_ROLES,
  type LightMode,
  type LightRole,
  PANEL_SHAPE_LIMITS,
} from '@forgea/text3d/light';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import { HEX_COLOR_PATTERN } from './constants.js';
import { SlotPlacementDto } from './text-studio.dto.js';

const NUMBER = { allowNaN: false, allowInfinity: false } as const;
/** A part of the model by its name there (node or material). */
const PART_NAME = /^[\p{L}\p{N} ._:#()-]{1,60}$/u;

/** A part of the model that glows when the light is on. */
export class LightGlowDto {
  @Matches(PART_NAME, { message: 'Name the glowing part as the model does' })
  part!: string;

  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour it glows' })
  colour!: string;
}

/** Where a product takes its customer's own panel, and how it is made (ProductLightPanel). */
export class ProductLightPanelDto {
  @ValidateNested()
  @Type(() => SlotPlacementDto)
  placement!: SlotPlacementDto;

  @IsIn(['OVAL', 'RECTANGLE'])
  shape!: 'OVAL' | 'RECTANGLE';

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.sideMm.min)
  @Max(PANEL_SHAPE_LIMITS.sideMm.max)
  widthMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.sideMm.min)
  @Max(PANEL_SHAPE_LIMITS.sideMm.max)
  heightMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.rimMm.min)
  @Max(PANEL_SHAPE_LIMITS.rimMm.max)
  rimMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.thicknessMm.min)
  @Max(PANEL_SHAPE_LIMITS.thicknessMm.max)
  thicknessMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.coverMm.min)
  @Max(PANEL_SHAPE_LIMITS.coverMm.max)
  coverMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.ledBehindMm.min)
  @Max(PANEL_SHAPE_LIMITS.ledBehindMm.max)
  ledBehindMm!: number;

  @IsNumber(NUMBER)
  @Min(PANEL_SHAPE_LIMITS.ledInsetMm.min)
  @Max(PANEL_SHAPE_LIMITS.ledInsetMm.max)
  ledInsetMm!: number;

  /** The model's parts the customer's panel stands in for. */
  @IsArray()
  @ArrayMaxSize(20)
  @Matches(PART_NAME, {
    each: true,
    message: 'Name the parts as the model does',
  })
  hides: string[] = [];

  /** The product's print part it prints instead of. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  replaces?: string | null;

  @IsArray()
  @ArrayMinSize(1, { message: 'Offer at least one way to make the panel' })
  @ArrayUnique()
  @IsIn(LIGHT_MODES, { each: true })
  modes!: LightMode[];

  @IsNumber(NUMBER)
  @Min(1)
  @Max(200)
  photoGramsPerHour!: number;

  @IsNumber(NUMBER)
  @Min(1)
  @Max(200)
  flatGramsPerHour!: number;
}

/** The reel a colour role prints from. */
export class LightFilamentDto {
  @IsIn(LIGHT_ROLES)
  role!: LightRole;

  @IsUUID('all', { message: 'Choose the filament' })
  stockItemId!: string;
}

/** A product that lights up: what glows, its customer's panel and the panel's reels. */
export class ProductLightDto {
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => LightGlowDto)
  glow: LightGlowDto[] = [];

  @IsOptional()
  @ValidateNested()
  @Type(() => ProductLightPanelDto)
  panel?: ProductLightPanelDto | null;

  @IsArray()
  @ArrayMaxSize(LIGHT_ROLES.length)
  @ValidateNested({ each: true })
  @Type(() => LightFilamentDto)
  filaments: LightFilamentDto[] = [];
}

/** Where a logo sits on the panel (@forgea/text3d FlatPlace): mm from its centre. */
export class FlatPlaceDto {
  @IsNumber(NUMBER)
  @Min(-PANEL_SHAPE_LIMITS.sideMm.max)
  @Max(PANEL_SHAPE_LIMITS.sideMm.max)
  x!: number;

  @IsNumber(NUMBER)
  @Min(-PANEL_SHAPE_LIMITS.sideMm.max)
  @Max(PANEL_SHAPE_LIMITS.sideMm.max)
  y!: number;

  @IsNumber(NUMBER)
  @Min(FLAT_PLACE_LIMITS.sizeMm.min)
  @Max(FLAT_PLACE_LIMITS.sizeMm.max)
  size!: number;

  @IsOptional()
  @IsNumber(NUMBER)
  @Min(FLAT_PLACE_LIMITS.stretch.min)
  @Max(FLAT_PLACE_LIMITS.stretch.max)
  stretch?: number;
}

/** The colours a customer chose for their panel, by the role each prints as (PanelColours). */
export class PanelColoursDto {
  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour again' })
  MAGENTA?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour again' })
  GOLD?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour again' })
  BLACK?: string;
}

/** POST /light-panels/logo: a logo inlaid in flat colours. */
export class LightLogoPanelDto {
  @IsUUID()
  productId!: string;

  @IsUUID('all', { message: 'Bring your logo again' })
  logoId!: string;

  /** One colour role per ink of the logo (one for a logo of one colour). */
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(8)
  @IsIn(LIGHT_ROLES, { each: true })
  roles!: LightRole[];

  /** The colour of each role, as the customer chose; without, the product's own reels. */
  @IsOptional()
  @ValidateNested()
  @Type(() => PanelColoursDto)
  colours?: PanelColoursDto;

  @ValidateNested()
  @Type(() => FlatPlaceDto)
  place!: FlatPlaceDto;
}

/** POST /light-panels (with the gzipped layer map as `file`): a picture made into a panel. */
export class LightPicturePanelDto {
  @IsUUID()
  productId!: string;

  @IsIn(['WHITE', 'BLENDED'])
  mode!: 'WHITE' | 'BLENDED';

  /** Blended: the two colours it is mixed from (both, or the product's own reels). */
  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour again' })
  firstColour?: string;

  @IsOptional()
  @Matches(HEX_COLOR_PATTERN, { message: 'Choose the colour again' })
  secondColour?: string;
}

/** Filament volumes by role (mm³), as the browser measured its panel. */
export class LightVolumesDto {
  @IsOptional() @IsNumber(NUMBER) @Min(0) @Max(1_000_000) WHITE?: number;
  @IsOptional() @IsNumber(NUMBER) @Min(0) @Max(1_000_000) MAGENTA?: number;
  @IsOptional() @IsNumber(NUMBER) @Min(0) @Max(1_000_000) GOLD?: number;
  @IsOptional() @IsNumber(NUMBER) @Min(0) @Max(1_000_000) BLACK?: number;
}

/**
 * The customer's panel for a price check: one already made (`panelId`), or what the browser
 * measured while they design it (checked against the product's panel; never stored).
 */
export class LightChoiceDto {
  @IsOptional()
  @IsUUID()
  panelId?: string;

  @IsOptional()
  @IsIn(LIGHT_MODES)
  mode?: LightMode;

  @IsOptional()
  @ValidateNested()
  @Type(() => LightVolumesDto)
  volumes?: LightVolumesDto;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  @Max(500)
  swaps?: number;
}
