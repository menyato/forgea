import { type ReactNode, useEffect, useRef, useState } from 'react';

/**
 * A board's columns side by side, each wide enough to read: more than fit scroll left and
 * right, by swiping, with the keys, or with the arrows shown while there is more on that side.
 */
export function ScrollingColumns({ children }: { children: ReactNode }) {
  const board = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });
  useEffect(() => {
    const el = board.current;
    if (!el) return;
    const look = () => {
      const left = el.scrollLeft > 2;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 2;
      setMore((m) =>
        m.left === left && m.right === right ? m : { left, right },
      );
    };
    look();
    el.addEventListener('scroll', look, { passive: true });
    const size = new ResizeObserver(look);
    size.observe(el);
    return () => {
      el.removeEventListener('scroll', look);
      size.disconnect();
    };
  }, [children]);
  const go = (side: 1 | -1) =>
    board.current?.scrollBy({
      left: side * Math.max(240, board.current.clientWidth * 0.7),
      behavior: 'smooth',
    });
  const arrow = (side: 1 | -1, shown: boolean, label: string, sign: string) => (
    <button
      type="button"
      aria-label={label}
      disabled={!shown}
      onClick={() => go(side)}
      className="grid size-9 place-items-center rounded-full border border-border bg-surface text-lg leading-none hover:border-accent disabled:opacity-30"
    >
      <span aria-hidden>{sign}</span>
    </button>
  );
  const scrolls = more.left || more.right;
  return (
    <div className="grid grid-cols-1 gap-2">
      {scrolls && (
        <div className="flex justify-end gap-2">
          {arrow(-1, more.left, 'Columns to the left', '‹')}
          {arrow(1, more.right, 'Columns to the right', '›')}
        </div>
      )}
      <div
        ref={board}
        // Scrolled with the arrow keys too, once there is something to scroll.
        {...(scrolls
          ? { tabIndex: 0, role: 'region', 'aria-label': 'Columns' }
          : {})}
        className="grid snap-x grid-flow-col auto-cols-[minmax(min(16rem,82vw),1fr)] gap-3 overflow-x-auto overscroll-x-contain pb-3"
      >
        {children}
      </div>
    </div>
  );
}
