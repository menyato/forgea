import { useT } from '~/features/language/use-t';
import type { ReactNode } from 'react';

const CHIP =
  'inline-flex items-center gap-2 rounded-pill border border-border bg-surface px-3 py-1.5 text-sm font-medium text-text shadow-sm ' +
  'transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring';

/**
 * The light inside a piece, on or off: a switch for a 3D view's `controls` (beside the view,
 * never inside it, so screen readers reach it). Space or Enter flips it, as any button.
 */
export function LightSwitch({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={() => onChange(!on)}
      className={`${CHIP} aria-checked:border-accent aria-checked:bg-accent aria-checked:text-on-accent`}
    >
      <Bulb on={on} />
      {t('Light')}
    </button>
  );
}

/** A view's other on/off choice (a panel taken out to see its back): pressed or not. */
export function ViewToggle({
  pressed,
  onChange,
  children,
}: {
  pressed: boolean;
  onChange: (pressed: boolean) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={() => onChange(!pressed)}
      className={`${CHIP} aria-pressed:border-accent`}
    >
      {children}
    </button>
  );
}

function Bulb({ on }: { on: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="size-4"
      fill={on ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.6 10.8c.7.6 1.1 1.3 1.1 2.2h5c0-.9.4-1.6 1.1-2.2A6 6 0 0 0 12 3Z" />
    </svg>
  );
}
