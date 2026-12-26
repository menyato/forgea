import type {
  OptionKind,
  ProfitKind,
  SizeFinish,
} from './generated/prisma/enums.js';
import type { PriceLine } from './custom-requests.js';
import type { PriceBreakdown } from './dashboard.js';
import type { ShownColour } from './parts.js';
import type { ProductLook } from './product-looks.js';
import type { Money, ProductListItem } from './lists.js';
import type { DesignSlot } from '@forgea/text3d/design';
import type { ProductLightView } from './light.js';
import type {
  ProductSlotsOffer,
  ProductTextOffer,
  ProductTextSettings,
} from './text-studio.js';

// Everything the dashboard configures about the catalog, and what the shop shows of it.
// Decimal values travel as strings ("1.800"), exactly as the database stores them.

export interface CategoryView {
  id: string;
  slug: string;
  name: string;
  description: string | null;
  sortOrder: number;
  active: boolean;
}

export interface MaterialView {
  id: string;
  code: string;
  name: string;
  pricePerGram: string;
  /** One reel as bought; pricePerGram is its price ÷ its weight. */
  reelPrice: string | null;
  reelGrams: number | null;
  densityGPerCm3: string;
  gramsPerHour: string;
  stockGrams: number;
  lowStockThresholdGrams: number;
  active: boolean;
}

export interface OptionValueView {
  id: string;
  label: string;
  swatchHex: string | null;
  gramsMultiplier: string;
  hoursMultiplier: string;
  extraPrice: Money;
  /** Choosing this value prints in this material. */
  materialId: string | null;
  /** A colour printed from this filament on the shelf: orders take its grams there. */
  stockItemId: string | null;
  sortOrder: number;
  active: boolean;
}

export interface OptionGroupView {
  id: string;
  name: string;
  kind: OptionKind;
  maxLength: number | null;
  textExtraPrice: Money;
  sortOrder: number;
  active: boolean;
  values: OptionValueView[];
}

/**
 * The choice of a product's own sizes travels like an option, under this group id, so the
 * cart, checkout and order keep one shape for every choice.
 */
export const PRODUCT_SIZE_GROUP_ID = '00000000-0000-4000-8000-000000000051';

/** A printed size in cm: width × depth × height. */
export interface SizeCm {
  x: string;
  y: string;
  z: string;
}

/** One option a product offers, as the shop shows it (no price rules: those stay server-side). */
export interface ProductOption {
  groupId: string;
  name: string;
  /** 'SIZE': the product's own sizes, each choice its measurements ("13 × 13 × 26 cm"). */
  kind: OptionKind | 'SIZE';
  required: boolean;
  maxLength: number | null;
  choices: {
    id: string;
    label: string;
    swatchHex: string | null;
    /** A finish that prints the whole piece in one colour: that part colour's value. */
    allIn?: string;
  }[];
  defaultValueId: string | null;
  /** A small part (eyes, lips): it follows the other parts' colours when a print is full. */
  detail?: boolean;
  /**
   * A part of a multi-colour (3MF) product the customer recolours: the file's colour of that
   * part (#rrggbb), which the 3D view swaps for the chosen swatch.
   */
  recolours?: string;
  /**
   * A part only some choices show (a hat's colour): the option and its choices that show it.
   * With any other choice the part isn't there, and neither is this one.
   */
  shownFor?: { groupId: string; valueIds: string[] };
}

/** A customer's choice for one option, as sent with "add to cart" and the price check. */
export interface OptionSelection {
  groupId: string;
  valueId?: string;
  text?: string;
}

/** A choice by name, for display and for the order's snapshot. */
export interface ChosenOption {
  group: string;
  value: string;
}

/** GET /products/:slug */
export interface ProductDetail extends ProductListItem {
  isCustom: boolean;
  /** "Designed by …", when the product credits a designer. */
  designer: string | null;
  imageKeys: string[];
  options: ProductOption[];
  /** Its printed size when it comes in one size only (with sizes, each choice says its own). */
  size: SizeCm | null;
  /** Personalised: the customer designs their text (fonts, colours) and sees it in 3D. */
  text: ProductTextOffer | null;
  /** Text and logos on its model; null when it has none. */
  slots: ProductSlotsOffer | null;
  /** It lights up: what glows, and the customer's own panel when it takes one. */
  light: ProductLightView | null;
  /** Its parts' colours, when customers choose them: the file's, and how many one print takes. */
  colouring: ProductColouring | null;
  /** It can be made like someone the customer knows, from a photo (a custom request). */
  likeness: boolean;
  /** Ready-made looks: several options picked at once; empty when it has none. */
  looks: ProductLook[];
  /** The styles of its piece, this one among them; empty when it has none. */
  styles: ProductStyle[];
}

/** How a product with parts to recolour is coloured (see `fitColours`). */
export interface ProductColouring {
  /** Every colour of its file (#rrggbb), the parts' and those that never change. */
  file: string[];
  /** The part colours' values that are always in the print (the whites of the eyes). */
  fixed: string[];
  /** The most colours one print takes; null = any number. */
  max: number | null;
}

/** One style of a piece, as its pages offer it. */
export interface ProductStyle {
  slug: string;
  label: string;
}

/** What makes a product a style of a family ("Figure": "Woman", "Classic"). */
export interface ProductFamily {
  name: string;
  /** The piece of the family it is a style of; null = the family is one piece. */
  group: string | null;
  label: string;
}

/** How a product offers one option group (dashboard). */
export interface ProductOptionConfig {
  groupId: string;
  required: boolean;
  valueIds: string[];
  defaultValueId: string | null;
}

/** GET /products/manage/:id — everything the dashboard edits. */
export interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  description: string;
  categoryId: string | null;
  materialId: string;
  grams: string;
  printHours: string;
  isCustom: boolean;
  /** "Designed by …", when the product credits a designer. */
  designer: string | null;
  active: boolean;
  /** Never sold: studio prints and cost tracking only. */
  studioOnly: boolean;
  modelFileKey: string | null;
  imageKeys: string[];
  options: ProductOptionConfig[];
  /** The printed size grams and printHours are for, measured from the model. */
  size: SizeCm | null;
  sizes: ProductSizeView[];
  /** Personalised text: how its pieces are made; null = a regular product. */
  text: ProductTextSettings | null;
  /** Its own profit rule; null = the shop's (Pricing page). */
  profit: { kind: ProfitKind; value: string } | null;
  /** The owner's own price in place of the calculated one; null = calculated. */
  priceOverride: Money | null;
  /** What else one piece costs (a key ring, a lamp's wiring), added to its cost. */
  extraCosts: { label: string; amount: Money }[];
  /** What it is made of besides its print (costs only for whoever manages pricing). */
  components: import('./people.js').ProductComponentView[];
  /** The prints one piece is made in (empty: one). */
  printParts: ProductPart[];
  /** Printed here; false: bought or put together. */
  printed: boolean;
  /** The shop's price lines it leaves out (no packaging…); empty for those who don't price. */
  priceLinesOff: PriceLine[];
  /** Multi-colour (from its 3MF): grams per colour at its own size; empty = one colour. */
  colours: ProductColourView[];
  /** The colours customers recolour its named parts in (an option group); null = none. */
  partColourGroupId: string | null;
  /** The most colours one print takes, the unchanging ones counted; null = no limit. */
  maxColours: number | null;
  /** Customers may have it made like someone, from a photo. */
  likeness: boolean;
  /** The family it is a style of; null = none. */
  family: ProductFamily | null;
  /** Its grams and time are its sliced 3MF's own: purge, prime tower and supports included. */
  slicedFile: boolean;
  /** Its sliced print files, when it is printed from other files than its model. */
  printFiles: ProductPrintFileView[];
  /** Base price with default options, from the current pricing settings. */
  price: Money;
  /** Text and logos added to its model, and which ones customers may change. */
  slots: DesignSlot[];
  /** It lights up (null: it doesn't). */
  light: ProductLightView | null;
}

/** The option (a group's name) and the values (labels) that show a part. */
export interface PartShownFor {
  option: string;
  values: string[];
}

/** What one filament colour takes for one piece of a multi-colour product. */
export interface ProductColourView {
  /** The colour as the shop names it: its stock line. */
  colour: string;
  /** #rrggbb. */
  hex: string;
  grams: string;
  /** What customers call this part when they choose its colour; null = always `colour`. */
  part: string | null;
  /** The choice the part starts in on the product page (a label); null = automatic. */
  startsAs: string | null;
  /** The only choices customers get for this part (labels); empty = every one of the part colours. */
  choices: string[];
  /** Only these values of this option show the part (by name); null = always there. */
  shownFor: PartShownFor | null;
  /**
   * The filament on the shelf it is printed from (a stock line: its material, name and price);
   * null = the product's material in the colour named.
   */
  stockItemId: string | null;
}

/**
 * A piece made from a 3MF (a quotation line, a custom request, their order lines): the file
 * and what one piece takes, read by the API from the file itself. Stock takes each colour's
 * grams; staff download the file from the order.
 */
export interface PrintFile {
  /** The 3MF's object key. */
  fileKey: string;
  materialId: string;
  /** True when grams and time are the slicer's own; false: estimated from the volume. */
  sliced: boolean;
  grams: string;
  printHours: string;
  /**
   * Each colour as the shop names it (its stock line), the file's #rrggbb and its grams, and
   * the filament it was sliced for (PLA, PETG…) when the file says (files read since
   * 2026-11-27). `client`: the client sends this filament themselves (the owner's choice on a
   * quotation line or a request's price): it isn't charged and stock gives none of it.
   */
  colours: {
    colour: string;
    hex: string;
    grams: string;
    type?: string;
    client?: true;
  }[];
}

/**
 * GET /orders/:id/filaments: an order's lines made from a 3MF, each colour of the file and the
 * reel the team picked to print it from (null: not picked yet; the order can't go into
 * production until every colour has one); and lines with their own light panel (`panel`), each
 * colour the customer chose for it.
 */
export interface OrderFilaments {
  /** The reels may still change (until the order is ready). */
  editable: boolean;
  /** Every colour has its reel: the order may go into production. */
  complete: boolean;
  lines: {
    orderItemId: string;
    name: string;
    quantity: number;
    /** Its own light panel's colours, not a print file's. */
    panel?: true;
    colours: {
      colour: string;
      hex: string;
      /** All the line's pieces take this much of it. */
      grams: string;
      /** The filament the file was sliced for, when it says. */
      type: string | null;
      /** The client sends it themselves: nothing to pick, and stock gives none of it. */
      client?: true;
      stockItemId: string | null;
      /** A reel that matches by material and name (a panel's colour: by its look), offered first. */
      suggestedId: string | null;
    }[];
  }[];
}

/**
 * POST /products/model-info: what a 3MF says about printing it, with grams and hours worked
 * out in the chosen material. A sliced file (Bambu Studio "Export plate sliced file") gives
 * the slicer's own time and grams; otherwise they are estimated from the volume.
 */
export interface ModelFileInfo {
  /** Width × depth × height, cm. */
  size: SizeCm;
  /** True when the time and grams are the slicer's; false: estimated from the volume. */
  sliced: boolean;
  grams: string;
  printHours: string;
  colours: {
    /** #rrggbb, the file's filament colour. */
    hex: string;
    /** PLA, PETG…, as the file says. */
    type: string | null;
    grams: string;
    /** The closest colour the shop sells (a swatch's label), when there is one. */
    suggested: string | null;
  }[];
  setup: PrintSetup;
}

/** One of the prints a product is made in: its grams per colour of the file, and its time. */
export interface ProductPart {
  name: string;
  grams: string;
  printHours: string;
  colours: { hex: string; grams: string }[];
}

/** How a 3MF was set up to print, as its slicer says; each field only when the file has it. */
export interface PrintSetup {
  /** Sliced plates in the file (0: never sliced). */
  plates: number;
  supports: boolean;
  primeTower: boolean;
  /** "Bambu Lab X2D". */
  printer: string | null;
  nozzleMm: number | null;
  layerHeightMm: number | null;
  /** "15%". */
  infill: string | null;
  /** The print profile ("0.12mm Fine @BBL X2D"). */
  profile: string | null;
  /** The objects on its plates, by name. */
  objects: string[];
  /** Each sliced plate, when there are several. */
  plateList?: ProductPart[];
}

/**
 * A product's sliced print file (staff only): what the slicer says it takes, purge, prime tower
 * and supports included, and how it was set up. A product shown assembled is printed from one
 * or more of these; together they are its grams, time and colours.
 */
export interface ProductPrintFileView {
  fileKey: string;
  /** What the owner calls it ("Base", "Shade"). */
  name: string;
  grams: string;
  printHours: string;
  /** Each colour as the shop names it (else the file's #rrggbb), with its grams. */
  colours: {
    colour: string;
    hex: string;
    type: string | null;
    grams: string;
  }[];
  setup: PrintSetup;
}

/** POST /products/print-files: the files read, and what they take together. */
export interface PrintFilesTotal {
  files: ProductPrintFileView[];
  grams: string;
  printHours: string;
  /** Colours of the same name added up, in the order first met. */
  colours: { colour: string; hex: string; grams: string }[];
}

/**
 * POST /products/price-preview: what a product would sell at, from its grams, hours, material
 * and profit rule, while it is being edited. The breakdown only for whoever manages pricing.
 */
export interface PricePreview {
  /** What it sells at: the owner's price when set, else the calculated one. */
  unitPrice: Money;
  /** What the costs and profit rule work out to, whatever the owner's price. */
  calculatedPrice: Money;
  /** The grams and time are the sliced 3MF's own: no purge waste added on top. */
  wasteIncluded: boolean;
  /** Line by line, as everything is priced (`PriceBreakdown`); only to `pricing.manage`. */
  breakdown:
    | (PriceBreakdown & {
        /** The printer's price spread over its life, and the electricity it draws (both add
         *  up to the printer line); null when the hourly cost was typed in on the Pricing page. */
        printerWear: Money | null;
        electricity: Money | null;
      })
    | null;
}

/** A size a product is sold in (dashboard): its measurements and what it takes to print. */
export interface ProductSizeView {
  id?: string;
  label: string;
  size: SizeCm;
  grams: string;
  printHours: string;
  isDefault: boolean;
  /** A variant: its own material (null: the product's). */
  materialId?: string | null;
  /** A variant: its own sliced file, as the API read it (null: the product's files). */
  printFile?: PrintFile | null;
  /** A finish of the same piece: in the colours chosen, or all in `finishColour` (a label). */
  finish?: SizeFinish | null;
  finishColour?: string | null;
  /** A variant: its colours and the reel each prints from (its price per gram comes from them). */
  colours?: {
    colour: string;
    hex: string;
    grams: string;
    reel: string | null;
  }[];
}

export interface AdminProductListItem {
  id: string;
  slug: string;
  name: string;
  category: string | null;
  material: string;
  price: Money;
  active: boolean;
  hasModel: boolean;
  /** Its 3D model, and the colour a one-colour model is first shown in: as the shop shows it. */
  modelKey: string | null;
  previewColor: string | null;
  /** The colours it starts in (each part's starting choice), shown beside its model. */
  colours: ShownColour[];
  updatedAt: string;
}

/**
 * GET /products/quotable: a product a quotation line may be made from, launched in the shop or
 * not (a piece made for one client), with what it sells at.
 */
export interface QuotableProduct {
  id: string;
  slug: string;
  name: string;
  price: Money;
  /** False: hidden from the shop; only the studio can put it on a quotation. */
  active: boolean;
  /** Made to order (a custom piece, e.g. one client's design): listed first when quoting. */
  isCustom: boolean;
}

/** GET /products/quotable/:slug/sizes: one of its real sizes, with its price. */
export interface QuotableSize {
  id: string;
  /** "18 × 12 × 9 cm"; a variant "All silver · 36.3 × 15.7 × 5.3 cm". */
  label: string;
  x: string;
  y: string;
  z: string;
  unitPrice: Money;
  /** A variant with its own sliced file: the line prints from it (grams, time, colours). */
  printFile: PrintFile | null;
}

/** A file accepted by POST /uploads: reference it by `key` (never by URL). */
export interface UploadedFile {
  key: string;
  mimeType: string;
  sizeBytes: number;
  originalName: string;
}

/**
 * What customers call the piece a style belongs to: a family's group is one piece ("Boy" of
 * "Figure" is the "Boy figure"), a family without groups is one itself.
 */
export function pieceName(family: Pick<ProductFamily, 'name' | 'group'>) {
  if (!family.group) return family.name;
  // "Figure" → "figure", but "LED sign" stays.
  const name = /^\p{Lu}\p{Ll}/u.test(family.name)
    ? family.name[0]!.toLowerCase() + family.name.slice(1)
    : family.name;
  return `${family.group} ${name}`;
}
