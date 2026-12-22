import { mainInk } from '@forgea/text3d/trace';
import {
  adviseFor,
  LIGHT_PRINT,
  type LightPanelShape,
  lightGrid,
  type PictureAdvice,
} from '@forgea/text3d/light';

/** Pixels across a picture's longer side kept in memory: more than a panel's cells need. */
const KEPT_SIDE = 1600;
/** Pixels across the copy a picture is judged on (its colours, not its detail). */
const ADVICE_SIDE = 96;

/** Where a picture lies on the panel: its centre (mm from the panel's, y up) and zoom. */
export interface PicturePlace {
  x: number;
  y: number;
  /** 1: it just covers the panel; larger shows less of it, bigger. */
  zoom: number;
}

export const PICTURE_ZOOM = { min: 0.5, max: 4 } as const;
export const STARTING_PLACE: PicturePlace = { x: 0, y: 0, zoom: 1 };

/** A customer's picture, read once in their browser (never sent anywhere). */
export interface PanelPicture {
  bitmap: ImageBitmap;
  /** To draw it on the page (revoked by `dropPicture`). */
  url: string;
  advice: PictureAdvice;
  /** The colour it has most of on its background: a logo in one colour's own. */
  ink: string | null;
  name: string;
}

/** Lets go of a picture no longer shown. */
export function dropPicture(p: PanelPicture): void {
  p.bitmap.close();
  URL.revokeObjectURL(p.url);
}

/** Reads a picture (turned as the camera meant it), no larger than it needs to be, and judges it. */
export async function readPicture(file: File): Promise<PanelPicture> {
  const whole = await createImageBitmap(file);
  const k = Math.min(1, KEPT_SIDE / Math.max(whole.width, whole.height));
  const bitmap =
    k < 1
      ? await createImageBitmap(whole, {
          resizeWidth: Math.max(1, Math.round(whole.width * k)),
          resizeHeight: Math.max(1, Math.round(whole.height * k)),
          resizeQuality: 'high',
        })
      : whole;
  if (bitmap !== whole) whole.close();
  const a = Math.min(1, ADVICE_SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * a));
  const h = Math.max(1, Math.round(bitmap.height * a));
  const small = pixels(w, h, (ctx) => ctx.drawImage(bitmap, 0, 0, w, h));
  return {
    bitmap,
    url: URL.createObjectURL(file),
    advice: adviseFor(small, w, h),
    ink: mainInk(small, w, h),
    name: file.name,
  };
}

/** The main colour of a drawing (SVG), read as the browser draws it; null when it can't. */
export async function drawingInk(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const side = ADVICE_SIDE;
    return mainInk(
      pixels(side, side, (ctx) => ctx.drawImage(img, 0, 0, side, side)),
      side,
      side,
    );
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** The picture's size on the panel at a place (mm). */
export function pictureSize(
  picture: { width: number; height: number },
  shape: LightPanelShape,
  zoom: number,
): { w: number; h: number } {
  const cover = Math.max(
    shape.widthMm / picture.width,
    shape.heightMm / picture.height,
  );
  return { w: picture.width * cover * zoom, h: picture.height * cover * zoom };
}

/**
 * The picture as it lies on the panel's cells, one pixel a cell (RGBA, top row first): moved
 * and zoomed as the customer placed it, white where it doesn't reach.
 */
export function pictureCells(
  bitmap: ImageBitmap,
  place: PicturePlace,
  shape: LightPanelShape,
): Uint8ClampedArray {
  const { cols, rows } = lightGrid(shape);
  const cell = LIGHT_PRINT.cellMm;
  const { w, h } = pictureSize(bitmap, shape, place.zoom);
  return pixels(cols, rows, (ctx) => {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, cols, rows);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      bitmap,
      (place.x - w / 2 + shape.widthMm / 2) / cell,
      (shape.heightMm / 2 - place.y - h / 2) / cell,
      w / cell,
      h / cell,
    );
  });
}

let canvas: HTMLCanvasElement | null = null;

/** Draws on one reused canvas and reads its pixels back. */
function pixels(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Uint8ClampedArray {
  canvas ??= document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('This browser cannot read pictures');
  draw(ctx);
  return ctx.getImageData(0, 0, w, h).data;
}
