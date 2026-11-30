import { useRef } from 'react';
import type { Box } from './flat';

/**
 * The four corners of a chosen thing, dragged to size it: how many times its size it is as the
 * pointer moves, then when it is let go. Drawn inside the thing's own group (its centre 0, 0).
 */
export function ResizeHandles({
  box,
  scale,
  unit,
  at,
  pointer,
  onScale,
}: {
  /** The thing at its size, around 0, 0. */
  box: Box;
  /** What it is being scaled by now (1: not being sized). */
  scale: number;
  /** One screen pixel or so, in mm. */
  unit: number;
  /** Its centre on the drawing. */
  at: { x: number; y: number };
  pointer: (e: React.PointerEvent) => { x: number; y: number } | null;
  onScale: (scale: number, done: boolean) => void;
}) {
  const start = useRef<{ d: number; scale: number } | null>(null);
  const reach = (e: React.PointerEvent) => {
    const p = pointer(e);
    return p ? Math.hypot(p.x - at.x, p.y - at.y) : null;
  };
  const corners = [
    ['nw', box.minX, box.maxY],
    ['ne', box.maxX, box.maxY],
    ['sw', box.minX, box.minY],
    ['se', box.maxX, box.minY],
  ] as const;
  return corners.map(([name, x, y]) => (
    <g
      key={name}
      data-handle={name}
      transform={`translate(${x * scale} ${y * scale})`}
      // The drawing is turned over (y up): these point the other way round on screen.
      style={{
        touchAction: 'none',
        cursor: name === 'nw' || name === 'se' ? 'nwse-resize' : 'nesw-resize',
      }}
      onPointerDown={(e) => {
        const d = reach(e);
        if (!d) return;
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        start.current = { d, scale: 1 };
      }}
      onPointerMove={(e) => {
        const s = start.current;
        const d = s && reach(e);
        if (!s || !d) return;
        s.scale = d / s.d;
        onScale(s.scale, false);
      }}
      onPointerUp={() => {
        const s = start.current;
        start.current = null;
        if (s) onScale(s.scale, true);
      }}
      onPointerCancel={() => {
        start.current = null;
        onScale(1, false);
      }}
    >
      {/* Easy to press with a finger. */}
      <circle r={unit * 11} fill="transparent" />
      <circle
        r={unit * 4.5}
        className="fill-background stroke-accent"
        strokeWidth={unit * 1.5}
      />
    </g>
  ));
}
