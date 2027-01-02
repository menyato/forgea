import { useSyncExternalStore } from 'react';

/** A mouse or trackpad: what it points at can turn. A finger only scrolls past. */
export const hasMouse = () =>
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

/** What the browser says of the line (Chrome, Android). */
const line = () =>
  (
    navigator as Navigator & {
      connection?: { saveData?: boolean; effectiveType?: string };
    }
  ).connection;

/** The visitor asked their browser to save data. */
export const savesData = () => !!line()?.saveData;

/** A slow mobile line, or a visitor saving data. */
const onSlowLine = () =>
  savesData() || /2g|3g/.test(line()?.effectiveType ?? '');

/** Whether this page shows 3D without being asked; on a slow line, from the first tap on. */
let wanted: boolean | undefined;
const hearing = new Set<() => void>();

function want(): void {
  wanted = true;
  window.removeEventListener('click', want, true);
  window.removeEventListener('input', want, true);
  for (const changed of hearing) changed();
}

function subscribe(changed: () => void): () => void {
  hearing.add(changed);
  return () => hearing.delete(changed);
}

function snapshot(): boolean {
  if (wanted === undefined) {
    wanted = !onSlowLine();
    if (!wanted) {
      // Choosing, typing or tapping the picture: now they want to see it change.
      window.addEventListener('click', want, true);
      window.addEventListener('input', want, true);
    }
  }
  return wanted;
}

/**
 * Whether to download 3D now: at once on a good line; on a slow one the picture stands in until
 * the visitor first taps or types something. False while the server renders.
 */
export const useWants3D = (): boolean =>
  useSyncExternalStore(subscribe, snapshot, () => false);
