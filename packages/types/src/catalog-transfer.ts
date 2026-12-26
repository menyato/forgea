import type { DesignSlot } from '@forgea/text3d/design';
import type { PrintProfile } from './print-profile.js';
import type { ProductLook } from './product-looks.js';
import type { PriceLine } from './custom-requests.js';
import type { PartShownFor, ProductFamily, ProductPart } from './catalog.js';
import type {
  OptionKind,
  ProfitKind,
  SizeFinish,
  TextDecor,
  TextStyle,
} from './generated/prisma/enums.js';

/**
 * A whole catalog in one JSON file, to move it between installations (local → deployed) or
 * to load the examples. Everything is matched by its natural key — material code, category
 * slug, option group name, value label, product slug — never by database id, so the same file
 * imports anywhere and importing it twice changes nothing.
 */
export interface CatalogFile {
  format: 'forgea-catalog';
  version: 1;
  exportedAt?: string;
  materials: CatalogMaterial[];
  categories: CatalogCategory[];
  optionGroups: CatalogOptionGroup[];
  /** Fonts for personalised text (optional in older files). */
  fonts?: CatalogFont[];
  /** Parts bought, not printed (optional in older files). Their stock is never in the file. */
  parts?: CatalogPart[];
  products: CatalogProduct[];
}

/** A part products are made of. Matched by name. */
export interface CatalogPart {
  name: string;
  unit: string;
  unitCost: string;
  lowStock: string | null;
  note: string;
  active: boolean;
}

/** A font customers write in, its file inside the catalog. Matched by name. */
export interface CatalogFont {
  name: string;
  active: boolean;
  sortOrder: number;
  file: CatalogAsset;
}

export interface CatalogMaterial {
  code: string;
  name: string;
  pricePerGram: string;
  /** One reel as bought (optional in older files): the price per gram comes from it. */
  reel?: { price: string; grams: number } | null;
  densityGPerCm3: string;
  gramsPerHour: string;
  active: boolean;
}

export interface CatalogCategory {
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  active: boolean;
}

export interface CatalogOptionGroup {
  name: string;
  kind: OptionKind;
  maxLength: number | null;
  textExtraPrice: string;
  sortOrder: number;
  active: boolean;
  values: {
    label: string;
    swatchHex: string | null;
    gramsMultiplier: string;
    hoursMultiplier: string;
    extraPrice: string;
    /** Material code the value switches to (e.g. "PETG"), if any. */
    material: string | null;
    /** The filament it is printed from (absent: kept, or none). */
    reel?: CatalogReel;
    sortOrder: number;
    active: boolean;
  }[];
}

/** A filament on the shelf, by what it is called there; left out where it isn't on one. */
export interface CatalogReel {
  /** Material code. */
  material: string;
  colour: string;
}

/** A file carried inside the catalog: its bytes, base64-encoded. */
export interface CatalogAsset {
  name: string;
  base64: string;
}

export interface CatalogProduct {
  slug: string;
  name: string;
  description: string;
  /** Category slug. */
  category: string | null;
  /** Material code. */
  material: string;
  grams: string;
  printHours: string;
  isCustom: boolean;
  designer: string | null;
  active: boolean;
  /** Never sold (absent in older files: false). */
  studioOnly?: boolean;
  model: CatalogAsset | null;
  images: CatalogAsset[];
  options: {
    /** Option group name. */
    group: string;
    required: boolean;
    /** Value labels offered. */
    values: string[];
    default: string | null;
  }[];
  /** Personalised text: how its pieces are made (optional; none = a regular product). */
  text?: {
    style: TextStyle;
    maxChars: number;
    letterHeightMm: string;
    letterDepthMm: string;
    baseDepthMm: string;
    maxWidthMm: string;
    /** The option group customers choose colours from, by name. */
    colourGroup: string;
    extraColourPrice: string;
    /** More letter heights customers may choose (optional). */
    sizesMm?: string[];
    /** The colours a design starts with, by label (optional). */
    defaultColour?: string | null;
    defaultBaseColour?: string | null;
    defaultAccentColour?: string | null;
    /** Big initial pieces: their decorations. */
    decor?: TextDecor | null;
  } | null;
  /** Its own profit rule (optional; none = the importing shop's own). */
  profit?: { kind: ProfitKind; value: string } | null;
  /** The owner's own price in place of the calculated one (optional; none = calculated). */
  priceOverride?: string | null;
  /**
   * Multi-colour: grams per colour at its own size (optional; none = one colour). A `part`
   * customers recolour from `partColourGroup`, starting in its `colour`.
   */
  colours?: {
    colour: string;
    hex: string;
    grams: string;
    part?: string | null;
    /** The part colours' choice it starts in (a label); none = automatic. */
    startsAs?: string | null;
    /** The only choices customers get for this part (labels); none = every one. */
    choices?: string[];
    /** Only these values of this option show the part; none = always there. */
    shownFor?: PartShownFor | null;
    /** The filament it is printed from (absent: kept, or none). */
    reel?: CatalogReel;
  }[];
  /** The option group customers recolour named parts from (by name). */
  partColourGroup?: string | null;
  /** The most colours one print takes (absent: kept, or no limit). */
  maxColours?: number | null;
  /** What it takes in every shape and colour (absent: kept while its model is, or none). */
  printProfile?: PrintProfile | null;
  /** Ready-made looks of its options (absent: kept while its model is, or none). */
  looks?: ProductLook[] | null;
  /**
   * Places for text and logos on its model, their colour by its label in `partColourGroup`; text
   * starts in `font` when it is here, else in the first one (absent: kept, or none).
   */
  slots?: (Omit<
    DesignSlot,
    'colour' | 'defaultFontId' | 'logoId' | 'logoChoices'
  > & { colour: string; font?: string })[];
  /** Customers may have it made like someone, from a photo (absent: kept, or no). */
  likeness?: boolean;
  /** The family it is a style of (absent: kept, or none). */
  family?: ProductFamily | null;
  /** Printed here; false: bought or put together (absent in older files: true). */
  printed?: boolean;
  /** The prints one piece is made in (absent: kept, or none). */
  printParts?: ProductPart[];
  /** What one piece is made of: a part (by name) or another product (by slug). */
  components?: { part?: string; product?: string; quantity: string }[];
  /** What else one piece costs, and the price lines it leaves out. */
  extraCosts?: { label: string; amount: string }[];
  priceLinesOff?: PriceLine[];
  /** Its sliced print files, only when the file was made with them. */
  printFiles?: { name: string; file: CatalogAsset }[];
  /** The printed size grams and printHours are for (optional in older files). */
  size?: { x: string; y: string; z: string } | null;
  /** The real sizes it is sold in (optional in older files). */
  sizes?: {
    label: string;
    size: { x: string; y: string; z: string };
    grams: string;
    printHours: string;
    default: boolean;
    /** A variant's own material, by code (optional; its sliced file stays as it is here). */
    material?: string | null;
    /** A finish of the same piece; `finishColour` (a part colour's label) for ONE_COLOUR. */
    finish?: SizeFinish | null;
    finishColour?: string | null;
    /** Its own sliced file: only when the export was asked for the print files. */
    printFile?: CatalogAsset;
  }[];
}

/** What an import did, per kind of entry. */
export interface CatalogImportReport {
  created: Record<
    | 'materials'
    | 'categories'
    | 'optionGroups'
    | 'optionValues'
    | 'fonts'
    | 'parts'
    | 'products',
    number
  >;
  updated: Record<
    | 'materials'
    | 'categories'
    | 'optionGroups'
    | 'optionValues'
    | 'fonts'
    | 'parts'
    | 'products',
    number
  >;
  /** Already there and left alone (adding mode), or unchanged files reused. */
  skipped: number;
}
