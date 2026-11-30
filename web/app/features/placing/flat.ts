import type { Region } from '@forgea/text3d/design';

/** Flat outlines drawn on screen: millimetres, y up (the drawing turns them over). */
export interface Box {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

/** Regions as an SVG path (even-odd). */
export function pathOf(regions: readonly Region[]): string {
  const ring = (c: readonly (readonly [number, number])[]) =>
    `M${c.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join('L')}Z`;
  return regions.map((r) => [r.outer, ...r.holes].map(ring).join('')).join('');
}

export function boxOf(regions: readonly Region[]): Box {
  const box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const r of regions)
    for (const [x, y] of r.outer) {
      box.minX = Math.min(box.minX, x);
      box.maxX = Math.max(box.maxX, x);
      box.minY = Math.min(box.minY, y);
      box.maxY = Math.max(box.maxY, y);
    }
  return box.minX <= box.maxX ? box : { minX: 0, minY: 0, maxX: 0, maxY: 0 };
}

/** A pointer's place on a drawing in mm, y up. */
export function mmAt(
  svg: SVGSVGElement | null,
  e: { clientX: number; clientY: number },
): { x: number; y: number } | null {
  const ctm = svg?.getScreenCTM();
  if (!ctm) return null;
  const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse());
  return { x: p.x, y: -p.y };
}
