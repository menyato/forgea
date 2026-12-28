import type { DrawnMark } from '@forgea/text3d/design';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BufferGeometry } from 'three';
import type { ModelExtra } from '~/features/model-viewer/model-viewer';

type Make = (mark: DrawnMark) => BufferGeometry;

/**
 * The marks as solids to show on the model, by the code the studio prints them with. Only the
 * mark being drawn is made again as the pointer moves; the rest are kept.
 */
export function useMarkExtras(
  marks: readonly DrawnMark[],
  hexOf: (colour: string) => string,
): ModelExtra[] {
  const [make, setMake] = useState<Make | null>(null);
  const kept = useRef(new Map<string, BufferGeometry>());
  const any = marks.length > 0;
  // three.js loads with the first mark, never on the server.
  useEffect(() => {
    if (!any || make) return;
    let off = false;
    void import('@forgea/text3d/drawing').then((m) => {
      if (!off) setMake(() => m.markGeometry);
    });
    return () => {
      off = true;
    };
  }, [any, make]);
  const made = useMemo(
    () =>
      make
        ? marks.map((mark) => {
            const key = JSON.stringify({ ...mark, colour: '' });
            const geometry = kept.current.get(key) ?? make(mark);
            kept.current.set(key, geometry);
            return { key, geometry, color: hexOf(mark.colour) };
          })
        : [],
    [make, marks, hexOf],
  );
  // What no longer shows is let go, once the view has the new ones.
  useEffect(() => {
    const now = new Set(made.map((m) => m.key));
    for (const [key, geometry] of kept.current)
      if (!now.has(key)) {
        geometry.dispose();
        kept.current.delete(key);
      }
  }, [made]);
  return useMemo(
    () => made.map(({ geometry, color }) => ({ geometry, color })),
    [made],
  );
}
