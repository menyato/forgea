/**
 * Plain values shared by the DTO classes, the API and the storefront's browser code.
 * No decorators or validation library here, so client bundles can import
 * `@forgea/validation/constants` without pulling in class-validator.
 */

/** NIST SP 800-63B: length matters more than composition rules. 128 caps hashing cost. */
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;
/** RFC 5321 limit for a full address. */
export const EMAIL_MAX_LENGTH = 254;

export const CART_QUANTITY_MAX = 999;
/** Lebanese and international numbers: digits, spaces, dashes, parentheses, optional leading +. */

/**
 * A positive decimal with up to 12 integer and 8 fractional digits, as a string so no
 * precision is lost in JSON (e.g. "89500", "0.92").
 */
export const POSITIVE_RATE = /^(?!0+(\.0+)?$)\d{1,12}(\.\d{1,8})?$/;

/** Budget choices on the custom-design form, in USD. */
export const BUDGET_RANGES = [
  'under-100',
  '100-500',
  '500-2500',
  'over-2500',
] as const;
export type BudgetRange = (typeof BUDGET_RANGES)[number];

export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 100;
export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

export const PRODUCT_SORTS = ['createdAt', 'name'] as const;
export const ORDER_SORTS = ['createdAt', 'total'] as const;
export const PRINT_JOB_SORTS = ['createdAt'] as const;
export const LEAD_SORTS = ['createdAt', 'name'] as const;
export const QUOTATION_SORTS = ['createdAt', 'number', 'validUntil'] as const;
export const CUSTOM_REQUEST_SORTS = ['createdAt', 'title'] as const;
export const AUDIT_LOG_SORTS = ['timestamp'] as const;
export const INVOICE_SORTS = ['date', 'number', 'total', 'residual'] as const;
/** The invoice list's filters: still owed, settled, credit notes (several add up). */
export const INVOICE_FILTERS = ['draft', 'unpaid', 'paid', 'credit'] as const;
export const ENTRY_SORTS = ['date', 'number'] as const;
export const STOCK_MOVEMENT_SORTS = ['createdAt', 'grams'] as const;
/** The "Where it is" list's sortable columns. */
export const PIECE_SORTS = ['printedAt', 'name'] as const;

/** "FG-" + 10 Crockford base-32 characters (no I, L, O or U). Also enforced by the database. */
/** "FG-2026-0001" (the year, then a running count); older orders kept a random one. */
export const ORDER_NUMBER_PATTERN =
  /^FG-([0-9]{4}-[0-9]{4,}|[0-9ABCDEFGHJKMNPQRSTVWXYZ]{10})$/;
export const STATUS_NOTE_MAX_LENGTH = 500;

// Catalog (dashboard). Decimals are strings, as in the database.
/** URL-safe lowercase words joined by dashes: "phone-stand". */
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
/** Zero or more, up to 2 decimals: prices and add-ons in USD. */
export const MONEY_PATTERN = /^\d{1,8}(\.\d{1,2})?$/;
/** Greater than zero, up to 2 decimals: a price the owner sets in place of the calculated one. */
export const POSITIVE_MONEY_PATTERN = /^(?!0+(\.0+)?$)\d{1,8}(\.\d{1,2})?$/;
/** Greater than zero, up to 3 decimals: option multipliers ("1.8"), grams, hours, density. */
export const POSITIVE_DECIMAL = /^(?!0+(\.0+)?$)\d{1,6}(\.\d{1,3})?$/;
/** Zero or more, up to 3 decimals: print hours may be 0 for bought-in parts. */
export const DECIMAL_PATTERN = /^\d{1,6}(\.\d{1,3})?$/;
/** Up to 4 decimals: price per gram ("0.0350"). */
export const PRICE_PER_GRAM_PATTERN = /^\d{1,6}(\.\d{1,4})?$/;
export const HEX_COLOR_PATTERN = /^#[0-9a-f]{6}$/;
/** Object keys of accepted uploads, as POST /uploads returns them. */
export const STORAGE_KEY_PATTERN = /^clean\/[0-9a-f-]{36}\.[a-z0-9]{2,5}$/;

/**
 * Compressed copies of an uploaded 3D model, made by the API: `view` keeps every detail (the
 * product page), `lite` is simplified (cards turned in 3D, the home page bed), `still` is its
 * picture (shop cards, and wherever a phone shows a product). The upload itself stays the
 * original, for printing and exact measuring.
 */
export type ModelVariant = 'view' | 'lite' | 'still';
/**
 * How each copy's file is named. Browsers and Cloudflare keep a copy by its name: when how one
 * is made changes, give it a new name, and every model gets the new copy.
 */
const MODEL_VARIANT_FILES: Readonly<Record<ModelVariant, string>> = {
  view: 'view3.glb',
  lite: 'lite.glb',
  still: 'still.webp',
};
export const MODEL_VARIANTS = Object.keys(
  MODEL_VARIANT_FILES,
) as readonly ModelVariant[];
const MODEL_VARIANT_KEY =
  /^(clean\/[0-9a-f-]{36})\.(view3\.glb|lite\.glb|still\.webp)$/;

/** The key of a model's compressed copy: clean/<id>.stl → clean/<id>.lite.glb. */
export function modelVariantKey(key: string, variant: ModelVariant): string {
  return key.replace(/\.[a-z0-9]{2,5}$/, `.${MODEL_VARIANT_FILES[variant]}`);
}

/** What /media serves: an accepted upload, or a compressed copy of a model. */
export function isMediaKey(key: string): boolean {
  return STORAGE_KEY_PATTERN.test(key) || MODEL_VARIANT_KEY.test(key);
}

/** For a compressed copy's key: the upload's id part ("clean/<id>") and which copy. */
export function parseModelVariantKey(
  key: string,
): { stem: string; variant: ModelVariant } | null {
  const match = MODEL_VARIANT_KEY.exec(key);
  const variant = MODEL_VARIANTS.find(
    (v) => MODEL_VARIANT_FILES[v] === match?.[2],
  );
  return match && variant ? { stem: match[1]!, variant } : null;
}
export const PRODUCT_IMAGES_MAX = 8;
/** Custom work shown to visitors: pictures of each kind, and how long its words may be. */
export const SHOWCASE_IMAGES_MAX = 8;
export const SHOWCASE_TITLE_MAX_LENGTH = 120;
export const SHOWCASE_STORY_MAX_LENGTH = 4000;
export const SHOWCASE_CLIENT_MAX_LENGTH = 80;
export const SHOWCASE_ORDER_MAX = 9999;
export const OPTION_TEXT_MAX_LENGTH = 200;
export const MATERIAL_CODE_PATTERN = /^[A-Z0-9]+(-[A-Z0-9]+)*$/;

// Dashboard (Phase 8b). Ranges match the database CHECK constraints.
/** A percentage from 0 to 100, up to two decimals. */
export const PERCENT_PATTERN = /^(100(\.0{1,2})?|\d{1,2}(\.\d{1,2})?)$/;
/** Custom request numbers, e.g. "CR-7K2M9QX4PB" (same alphabet as order numbers). */
export const REQUEST_NUMBER_PATTERN = /^CR-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{10}$/;
export const REQUEST_TITLE_MAX_LENGTH = 120;
export const REQUEST_DESCRIPTION_MAX_LENGTH = 4000;
export const REQUEST_QUANTITY_MAX = 1000;
/** The largest upload limit the owner can set for customer files, in MB. */
export const CUSTOM_UPLOAD_CEILING_MB = 100;

/** A printed size in cm: 0.1 to 9999.9, one decimal at most (quotations, product sizes). */
export const SIZE_CM_PATTERN = /^(?!0+(\.0)?$)\d{1,4}(\.\d)?$/;
/** Sizes a product can be sold in. */
export const PRODUCT_SIZES_MAX = 10;
/** Filament colours one product may print in (a multi-colour 3MF). */
export const PRODUCT_COLOURS_MAX = 16;
/** A family's, its group's and a style's name. */
export const PRODUCT_FAMILY_NAME_MAX_LENGTH = 40;
/** What customers call a part they recolour ("Body", "Ears"). */
export const PRODUCT_PART_NAME_MAX_LENGTH = 40;
/** The options a product may have, besides its sizes and its parts' colours. */
export const PRODUCT_OPTIONS_MAX = 20;
/** What one piece can be chosen by: every option, every part's colour, and its size. */
export const SELECTIONS_MAX = PRODUCT_OPTIONS_MAX + PRODUCT_COLOURS_MAX + 1;
/** The values of one option a product may offer (a figure's letters, in two alphabets). */
export const OPTION_VALUES_MAX = 100;
/** The colours one part may be limited to. */
export const PART_CHOICES_MAX = 100;
/** Sliced print files one product is printed from, and what each may be called. */
export const PRODUCT_PRINT_FILES_MAX = 12;
export const PRINT_FILE_NAME_MAX_LENGTH = 80;

/** Lines on one vendor's bill of filament. */
export const VENDOR_PURCHASE_LINES_MAX = 40;

/** Filament stock: a colour as the shop names it, and the most grams one movement may move. */
export const STOCK_COLOUR_MAX_LENGTH = 40;
export const STOCK_GRAMS_MAX = 1_000_000;
