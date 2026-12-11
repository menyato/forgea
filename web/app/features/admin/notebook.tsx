import {
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';

/**
 * A record form's notebook (as Odoo's): its fields in pages under tabs, one page shown at a
 * time. Hidden pages stay in the form (their fields are still saved). The page is kept in the
 * address (`#page=price`), so a reload or a shared link opens it; a link to anything inside a
 * hidden page (`#product-model`) opens that page; and a save refused for a field on another
 * page opens it at that field.
 */
export interface NotebookTab {
  key: string;
  label: string;
  /** A short count or state beside the label ("2", "on"). */
  badge?: string | null;
}

export function useNotebook(tabs: readonly NotebookTab[], start: string) {
  const id = useId();
  const keys = tabs.map((t) => t.key).join(' ');
  const [page, setPage] = useState(start);
  // The address says which page (and an anchor inside one opens it), once in the browser.
  useEffect(() => {
    const follow = () => {
      const hash = decodeURIComponent(window.location.hash.slice(1));
      const asked = /^page=(.+)$/.exec(hash)?.[1];
      if (asked && keys.split(' ').includes(asked)) {
        setPage(asked);
        return;
      }
      const inside = hash
        ? document
            .getElementById(hash)
            ?.closest<HTMLElement>('[data-notebook-page]')?.dataset.notebookPage
        : undefined;
      if (inside) {
        setPage(inside);
        // Shown first, then scrolled to.
        requestAnimationFrame(() =>
          document.getElementById(hash)?.scrollIntoView({ block: 'start' }),
        );
      }
    };
    follow();
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, [keys]);
  const open = useCallback((key: string) => {
    setPage(key);
    window.history.replaceState(window.history.state, '', `#page=${key}`);
  }, []);
  return { id, page, open, tabs };
}

type Notebook = ReturnType<typeof useNotebook>;

/** The tabs: arrow keys move between them, as a tab list does. */
export function NotebookTabs({
  notebook: nb,
  label,
}: {
  notebook: Notebook;
  label: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (e: KeyboardEvent, i: number) => {
    const last = nb.tabs.length - 1;
    const to =
      e.key === 'ArrowRight'
        ? i === last
          ? 0
          : i + 1
        : e.key === 'ArrowLeft'
          ? i === 0
            ? last
            : i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    if (to === null) return;
    e.preventDefault();
    nb.open(nb.tabs[to]!.key);
    refs.current[to]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      className="sticky top-0 z-10 -mx-1 flex gap-1 overflow-x-auto border-b border-border bg-background px-1"
    >
      {nb.tabs.map((t, i) => {
        const on = nb.page === t.key;
        return (
          <button
            key={t.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${nb.id}-tab-${t.key}`}
            aria-selected={on}
            aria-controls={`${nb.id}-page-${t.key}`}
            tabIndex={on ? 0 : -1}
            onClick={() => nb.open(t.key)}
            onKeyDown={(e) => move(e, i)}
            className={`-mb-px flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition-colors ${
              on
                ? 'border-accent text-text'
                : 'border-transparent text-text-muted hover:border-border hover:text-text'
            }`}
          >
            {t.label}
            {t.badge && (
              <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-text-muted tabular-nums">
                {t.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * One page's part of the form. A page may come in two parts (what has its own upload form
 * comes before the record's form, which cannot hold another form): `first` marks the one the
 * tab points at.
 */
export function NotebookPage({
  notebook: nb,
  name,
  first = true,
  children,
}: {
  notebook: Notebook;
  name: string;
  first?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role={first ? 'tabpanel' : undefined}
      id={first ? `${nb.id}-page-${name}` : undefined}
      aria-labelledby={first ? `${nb.id}-tab-${name}` : undefined}
      data-notebook-page={name}
      hidden={nb.page !== name}
      className="grid grid-cols-1 content-start gap-6"
    >
      {children}
    </div>
  );
}

/**
 * Opens the page holding the first field a save refused, at that field (the fields say so
 * with aria-invalid): call with the save's answer, so each refusal is looked at once.
 */
export function useOpenRefused(
  notebook: Notebook,
  form: { current: HTMLElement | null },
  answer: unknown,
) {
  const { open } = notebook;
  useEffect(() => {
    if (!answer || !form.current) return;
    const field = form.current.querySelector<HTMLElement>(
      '[aria-invalid="true"]',
    );
    const page = field?.closest<HTMLElement>('[data-notebook-page]')?.dataset
      .notebookPage;
    if (!field || !page) return;
    open(page);
    requestAnimationFrame(() => field.focus());
  }, [answer, form, open]);
}
