import { type Paper, PAPERS } from '@forgea/types';
import { type ReactNode, useEffect, useRef, useState } from 'react';

/** CSS pixels in a millimetre. */
const PX = 96 / 25.4;

/** A sheet shown as large as its column allows (its real size at most). */
export function Fitted({
  paper,
  children,
}: {
  paper: Paper;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.5);
  const width = PAPERS[paper].width * PX;
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 2) / width));
    const seen = new ResizeObserver(fit);
    seen.observe(el);
    fit();
    return () => seen.disconnect();
  }, [width]);
  return (
    <div
      ref={box}
      className="max-h-[75dvh] overflow-x-hidden overflow-y-auto rounded-lg border border-border"
    >
      <div style={{ zoom }}>{children}</div>
    </div>
  );
}
