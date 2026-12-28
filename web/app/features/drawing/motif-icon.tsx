import type { BoardMotif } from '@forgea/text3d/design';

const PATHS: Readonly<Record<BoardMotif, string>> = {
  HEART:
    'M12 20.5C5.5 15.8 3 12.6 3 9.2A4.7 4.7 0 0 1 12 7a4.7 4.7 0 0 1 9 2.2c0 3.4-2.5 6.6-9 11.3Z',
  STAR: 'm12 3 2.7 5.9 6.3.7-4.7 4.3 1.3 6.3L12 17l-5.6 3.2 1.3-6.3L3 9.6l6.3-.7Z',
  FLOWER:
    'M12 9.2a3.4 3.4 0 1 1 2.7 2 3.4 3.4 0 1 1-1.1 3.2 3.4 3.4 0 1 1-3.2 0 3.4 3.4 0 1 1-1.1-3.2 3.4 3.4 0 1 1 2.7-2Z',
  MOON: 'M19.5 15.2A8.5 8.5 0 1 1 11 3.6a7 7 0 0 0 8.5 11.6Z',
  CROWN: 'M4 19h16l1.5-11-5 4L12 5l-4.5 7-5-4Z',
  BUTTERFLY:
    'M12 9C10 5 4 3.500 3 6.500s1.500 6 5.500 6.500C5 14 5.500 19.500 8.500 19.500S11.500 16 12 14c.5 2 .5 5.500 3.500 5.500S19 14 15.500 13c4-.5 6.500-3.500 5.500-6.500S14 5 12 9Z',
};

/** A sticker as a small picture on its button. */
export const MotifIcon = ({ motif }: { motif: BoardMotif }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className="size-full">
    <path d={PATHS[motif]} fill="currentColor" />
  </svg>
);
