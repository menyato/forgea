import type { SlotPlacement } from '@forgea/text3d/design';
import type {
  FlatPlace,
  LightMode,
  LightPanelShape,
  LightRole,
  PanelColours,
} from '@forgea/text3d/light';

/** A part of a product's model that glows when its light is on, by its name in the model. */
export interface LightGlow {
  /** A node or material name in the model (GLB), or one of its parents'. */
  part: string;
  /** The colour it glows (#rrggbb). */
  colour: string;
}

/** Where a product takes its customer's own panel, and how that panel is made. */
export interface ProductLightPanel extends LightPanelShape {
  /** The panel's centre, out of its face, and its up: the model file's frame (mm, Z up). */
  placement: Pick<SlotPlacement, 'origin' | 'normal' | 'up'>;
  /** The model's parts the customer's panel stands in for (hidden in the 3D view). */
  hides: string[];
  /** The product's print part the panel prints instead of (its grams and time come off). */
  replaces: string | null;
  /** The ways it is offered: White only, Blended colours, Logo in flat colours. */
  modes: LightMode[];
  /** Print speed for its time, grams an hour: photo panels (0.08 mm layers), logo panels (0.12). */
  photoGramsPerHour: number;
  flatGramsPerHour: number;
}

/** A product that lights up (`Product.light`): what glows, and its customer's panel, if any. */
export interface ProductLight {
  glow: LightGlow[];
  panel: ProductLightPanel | null;
}

/** The reel a colour role of the panel is printed from. */
export interface LightFilament {
  role: LightRole;
  stockItemId: string;
  /** The reel's name on the shelf ("Gold silk"). */
  name: string;
  /** How it looks (#rrggbb). */
  hex: string;
}

/** A product's light as the shop and the dashboard get it: with its panel's filaments. */
export interface ProductLightView extends ProductLight {
  filaments: LightFilament[];
}

/** A logo panel as the customer set it: the logo, each ink's role, where it sits. */
export interface LightLogoChoice {
  logoId: string;
  /** One per ink of the logo (its outline alone: one). */
  roles: LightRole[];
  /** The colour the customer chose for each role; without, the product's own reels. */
  colours?: PanelColours;
  place: FlatPlace;
}

/** What a panel takes to print, as the API measured it: an estimate. */
export interface LightPanelMeasure {
  mode: LightMode;
  /** Filament by colour role (grams, purges included). */
  filaments: { role: LightRole; grams: string }[];
  grams: string;
  printHours: string;
  /** Colour changes while it prints. */
  swaps: number;
}

/** POST /light-panels, /light-panels/logo: a customer's panel, stored for their cart. */
export interface LightPanelView {
  id: string;
  productId: string;
  mode: LightMode;
  measure: LightPanelMeasure;
  /** A logo panel: its logo and colours. */
  logo: LightLogoChoice | null;
}

/**
 * A colour of an ordered panel and its reel. One the customer chose (`wanted`) has none until
 * the team picks it (the order's Filaments panel), unless a reel of the product looks the same.
 */
export interface OrderedLightFilament extends Omit<
  LightFilament,
  'stockItemId'
> {
  stockItemId: string | null;
  grams: string;
  /** The colour the customer chose (#rrggbb). */
  wanted?: string;
}

/** The panel of an order line, as ordered (`OrderItem.light`). */
export interface OrderedLight {
  panelId: string;
  mode: LightMode;
  /** Each colour with the reel it prints from, and its grams for one piece. */
  filaments: OrderedLightFilament[];
  grams: string;
  printHours: string;
  swaps: number;
  /** The product's print part it prints instead of. */
  replaces: string | null;
  logo: LightLogoChoice | null;
}

/** A line's own panel, as the cart and orders show it. */
export interface LightSummary {
  panelId: string;
  mode: LightMode;
  /** Its colours in plain words and as they look (never the shelf's reels). */
  colours: { name: string; hex: string }[];
}
