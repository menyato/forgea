import type { ProductTextOffer } from '@forgea/types';
import { useEffect } from 'react';

/** The CSS family a shop font is registered under (its own name may clash with a system one). */
export const fontFamilyOf = (fontId: string) => `forgea-font-${fontId}`;

const added = new Set<string>();

/**
 * Registers the shop's fonts with the browser (FontFace), so the font picker shows each name
 * written in its own font. The browser downloads each only once something on the page is
 * written in it; until then, and if it can't be loaded, the page's own font shows.
 */
export function useFontFaces(
  fonts: readonly Pick<ProductTextOffer['fonts'][number], 'id' | 'fileKey'>[],
): void {
  useEffect(() => {
    for (const f of fonts) {
      if (added.has(f.id)) continue;
      added.add(f.id);
      document.fonts.add(
        new FontFace(fontFamilyOf(f.id), `url(/media/${f.fileKey})`, {
          display: 'swap',
        }),
      );
    }
  }, [fonts]);
}
