/** Custom work as visitors see it (GET /showcase/published, /showcase/published/:slug). */
export interface ShowcaseView {
  slug: string;
  title: string;
  story: string;
  /** Null unless the client agreed to be named. */
  clientName: string | null;
  beforeImageKeys: string[];
  photoKeys: string[];
  /** The model's key (its own, or its product's); visitors load its compressed copies only. */
  modelKey: string | null;
  /** The product, only when it is in the shop (never a studio-only or hidden one). */
  product: { slug: string; name: string } | null;
}

/** Custom work as the dashboard sees it (GET /showcase, /showcase/:id). */
export interface AdminShowcaseView {
  id: string;
  slug: string;
  title: string;
  story: string;
  clientName: string | null;
  clientNameShown: boolean;
  beforeImageKeys: string[];
  photoKeys: string[];
  modelFileKey: string | null;
  productId: string | null;
  productName: string | null;
  /** The model shown: its own file, or its product's. */
  modelKey: string | null;
  sortOrder: number;
  published: boolean;
}

/** One page with what the order it was started from holds (GET /showcase/:id). */
export interface AdminShowcaseDetail extends AdminShowcaseView {
  order: ShowcaseOrder | null;
}

/** What an order has to show: the customer's pictures, and the models of what was made. */
export interface ShowcaseOrder {
  id: string;
  number: string;
  /** What the customer sent with their request or first message (object keys of pictures). */
  pictures: string[];
  /** The best one to show first. */
  models: ShowcaseOrderModel[];
}

export interface ShowcaseOrderModel {
  /** "Our design", "Youssof keychain (its 3D file)"… */
  label: string;
  key: string;
  /** A catalog product's model: the page follows the product instead of a copy of the file. */
  productId: string | null;
}

/** The page an order already has, for the order's own page (GET /showcase/orders/:orderId). */
export interface ShowcaseOfOrder {
  item: { id: string; title: string; published: boolean } | null;
}

/** A product whose model a showcase page may show (GET /showcase/products). */
export interface ShowcaseProduct {
  id: string;
  name: string;
  studioOnly: boolean;
  modelKey: string;
}
