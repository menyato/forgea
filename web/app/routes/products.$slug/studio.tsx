import { useT } from '~/features/language/use-t';
import { useEffect, useRef } from 'react';
import { Button } from '~/components/ui/button';

/** The editor's pages, in the order a figure is made. */
export const STUDIO_PAGES = {
  looks: 'Looks',
  shape: 'Shape',
  colours: 'Colours',
  draw: 'Draw',
  name: 'Name & logo',
} as const;
export type StudioPage = keyof typeof STUDIO_PAGES;

/**
 * The editor over the whole page, as in a game: the model large, everything to change it beside
 * it (under it on a phone), a page at a time. While it is open the rest of the site is out of
 * reach and the page behind doesn't scroll; Escape closes it.
 */
export function useStudio(open: boolean, onClose: () => void) {
  const ref = useRef<HTMLElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const main = ref.current;
    if (!open || !main) return;
    const behind: Element[] = [];
    for (let e: Element = main; e.parentElement; e = e.parentElement)
      for (const other of e.parentElement.children)
        if (other !== e && !other.hasAttribute('inert')) behind.push(other);
    for (const e of behind) e.setAttribute('inert', '');
    const { overflow } = document.documentElement.style;
    document.documentElement.style.overflow = 'hidden';
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', key);
    return () => {
      for (const e of behind) e.removeAttribute('inert');
      document.documentElement.style.overflow = overflow;
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return ref;
}

/**
 * The ways into the editor, on the product's page: a tile for each thing to change, saying what
 * is there (`about`), and one button to just begin.
 */
export function StudioTiles({
  pages,
  about,
  onOpen,
}: {
  pages: readonly StudioPage[];
  about: Partial<Record<StudioPage, string>>;
  onOpen: (page: StudioPage) => void;
}) {
  const t = useT();
  const first = pages[0];
  if (!first) return null;
  return (
    <section aria-labelledby="in-the-editor" className="grid gap-3">
      <h2 id="in-the-editor" className="text-lg font-semibold">
        {t('Design it in 3D')}
      </h2>
      <ul className="grid grid-cols-2 gap-2">
        {pages
          .filter((p) => about[p])
          .map((p) => (
            <li key={p}>
              <button
                type="button"
                onClick={() => onOpen(p)}
                className="grid h-full w-full content-start gap-1 rounded-md border border-border bg-surface p-3 text-start transition-colors hover:border-accent"
              >
                <span className="font-semibold">{t(STUDIO_PAGES[p])}</span>
                <span className="line-clamp-2 text-sm text-text-muted">
                  {about[p]}
                </span>
              </button>
            </li>
          ))}
      </ul>
      <Button
        onClick={() => onOpen(first)}
        className="w-full px-6 py-3 text-base"
      >
        {t('Design it full screen')}
      </Button>
    </section>
  );
}

/** The editor's top row: what is being made, its pages, and the way back. */
export function StudioHeader({
  name,
  pages,
  page,
  onPage,
  onClose,
}: {
  name: string;
  pages: readonly StudioPage[];
  page: StudioPage;
  onPage: (page: StudioPage) => void;
  onClose: () => void;
}) {
  const t = useT();
  return (
    <div className="grid gap-3 border-b border-border px-4 pt-3 sm:px-6">
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold">{name}</h1>
        <Button variant="secondary" onClick={onClose} autoFocus>
          {t('Done')}
        </Button>
      </div>
      <div
        role="tablist"
        aria-label={t('What to change')}
        className="-mx-4 flex overflow-x-auto px-4 [scrollbar-width:none] sm:-mx-6 sm:px-6"
      >
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={p === page}
            onClick={() => onPage(p)}
            className="min-h-11 shrink-0 border-b-2 border-transparent px-2.5 text-sm text-text-muted hover:text-text aria-selected:border-accent aria-selected:font-semibold aria-selected:text-text"
          >
            {t(STUDIO_PAGES[p])}
          </button>
        ))}
      </div>
    </div>
  );
}
