import { useT } from '~/features/language/use-t';
import { draggedTo, type Region, STRETCH_LIMITS } from '@forgea/text3d/design';
import { useEffect, useRef, useState } from 'react';
import { boxOf, mmAt, pathOf, round1 } from './flat';
import { ResizeHandles } from './resize-handles';

/** Within this many mm of the middle of its place, it snaps to it (and a line shows). */
const SNAP_MM = 1;

const SMALL_BUTTON =
  'rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm hover:border-accent disabled:opacity-50';
/** A face of a colour we aren't told: a grey that black and white both show on, in either theme. */
const UNKNOWN = '#9ca3a8';

interface Painted {
  hex: string | undefined;
  regions: Region[];
}

/**
 * A logo or text on its place, seen flat: dragged where the customer wants it (mouse, finger or arrow
 * keys) and sized by its corners, the slider or + and −. It can't leave `room`, worked out by
 * the same code the piece is printed from, so where it is here is where it prints.
 */
export function PlaceLogo({
  id,
  label,
  what = 'logo',
  piece,
  place,
  around,
  shape,
  at: made,
  room,
  reach = [],
  half = Infinity,
  size: madeSize,
  stretch: madeStretch = 1,
  min,
  max,
  unitLabel = 'mm',
  stays = 'It stays inside its place.',
  moved,
  onPlace,
  onReset,
}: {
  id: string;
  label: string;
  /** What is moved, in the customer's words. */
  what?: 'text' | 'logo';
  /** The piece as last made: a new one shows where the logo really is. */
  piece: object;
  /** What it sits on. */
  place: Painted;
  /** What else is there. */
  around: readonly Painted[];
  /** The logo, around 0, 0 at its size. */
  shape: readonly Painted[];
  at: { x: number; y: number };
  room: readonly Region[];
  /** Where a smaller one fits, and how far it slides before it is made smaller (`draggedTo`). */
  reach?: readonly Region[];
  half?: number;
  size: number;
  /** How many times as wide as it is drawn. */
  stretch?: number | undefined;
  min: number;
  max: number;
  unitLabel?: string;
  /** What keeps it in, in the customer's words. */
  stays?: string;
  /** The customer already moved or sized it. */
  moved: boolean;
  onPlace: (p: {
    x: number;
    y: number;
    size: number;
    stretch?: number;
  }) => void;
  onReset: () => void;
}) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  // Asked for and not made yet: shown at once (nothing jumps back while the piece is made).
  const [asked, setAsked] = useState<{
    x: number;
    y: number;
    size: number;
    stretch: number;
  } | null>(null);
  useEffect(() => setAsked(null), [piece]);
  const at = asked ?? made;
  const size = asked?.size ?? madeSize;
  const stretch = asked?.stretch ?? madeStretch;
  const grown = size / madeSize;
  // As it is drawn, until it is made again.
  const widened = stretch / madeStretch;
  const [drag, setDrag] = useState<{
    x: number;
    y: number;
    dx: number;
    dy: number;
  } | null>(null);
  const [pulled, setScale] = useState(1);
  const scale = pulled * grown;
  const bounds = boxOf([...place.regions, ...around.flatMap((a) => a.regions)]);
  const drawnBox = boxOf(shape.flatMap((s) => s.regions));
  const box = {
    ...drawnBox,
    minX: drawnBox.minX * widened,
    maxX: drawnBox.maxX * widened,
  };
  const pad = Math.max(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
  const view = {
    x: bounds.minX - pad * 0.06,
    y: -bounds.maxY - pad * 0.06,
    w: bounds.maxX - bounds.minX + pad * 0.12,
    h: bounds.maxY - bounds.minY + pad * 0.12,
  };
  // Lines and corners keep their size on screen however big the place is.
  const unit = Math.max(view.w / 420, view.h / 300);
  const middle = (bounds.minX + bounds.maxX) / 2;
  // While it is sized (and until it is made), what is drawn stays inside its place too.
  const drawn = (c: { x: number; y: number }) => {
    if (place.hex) return c;
    const inside = (v: number, lo: number, hi: number, a: number, b: number) =>
      lo - a > hi - b ? (lo + hi - a - b) / 2 : clamp(v, lo - a, hi - b);
    return {
      x: inside(
        c.x,
        bounds.minX,
        bounds.maxX,
        box.minX * scale,
        box.maxX * scale,
      ),
      y: inside(
        c.y,
        bounds.minY,
        bounds.maxY,
        box.minY * scale,
        box.maxY * scale,
      ),
    };
  };
  const now = drawn(drag ?? at);

  const kept = (x: number, y: number) => {
    const snapped = Math.abs(x - middle) < SNAP_MM ? middle : x;
    const p = draggedTo([snapped, y], room, reach, half);
    return p ? { x: p[0], y: p[1] } : at;
  };
  const send = (p: { x: number; y: number }, s = size, wide = stretch) => {
    const next = {
      x: round2(p.x),
      y: round2(p.y),
      size: round1(Math.min(max, Math.max(min, s))),
      stretch: round2(clamp(wide, STRETCH_LIMITS.min, STRETCH_LIMITS.max)),
    };
    setAsked(next);
    const { stretch: w, ...rest } = next;
    onPlace(w === 1 ? rest : next);
  };
  const nudge = (dx: number, dy: number) => {
    const p = draggedTo([at.x + dx, at.y + dy], room, reach, half);
    if (p) send({ x: p[0], y: p[1] });
  };

  return (
    <div className="grid gap-2" data-place-logo={id}>
      <svg
        ref={svg}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        role="application"
        aria-label={t(
          '{0}: drag the {1} where you want it, or use the arrow keys; + and − size it',
          label,
          what,
        )}
        tabIndex={0}
        className="max-h-72 w-full touch-pan-y rounded-md border border-border bg-surface select-none focus-visible:outline-2 focus-visible:outline-focus-ring"
        onKeyDown={(e) => {
          const step = e.shiftKey ? 5 : 1;
          const move = {
            ArrowLeft: [-step, 0],
            ArrowRight: [step, 0],
            ArrowUp: [0, step],
            ArrowDown: [0, -step],
          }[e.key];
          if (move) {
            e.preventDefault();
            nudge(move[0]!, move[1]!);
          } else if (e.key === '+' || e.key === '=' || e.key === '-') {
            e.preventDefault();
            send(at, size * (e.key === '-' ? 1 / 1.05 : 1.05));
          }
        }}
      >
        <g transform="scale(1,-1)">
          <path
            d={pathOf(place.regions)}
            fill={place.hex ?? UNKNOWN}
            fillRule="evenodd"
            className="stroke-border"
            strokeWidth={unit}
            pointerEvents="none"
          />
          {around.map((a, i) => (
            <path
              key={i}
              d={pathOf(a.regions)}
              fill={a.hex}
              fillRule="evenodd"
              stroke="rgba(0,0,0,0.35)"
              strokeWidth={unit * 0.5}
              pointerEvents="none"
            />
          ))}
          {drag && drag.x === middle && (
            <line
              x1={middle}
              x2={middle}
              y1={bounds.minY}
              y2={bounds.maxY}
              className="stroke-accent"
              strokeWidth={unit}
              strokeDasharray={`${unit * 5} ${unit * 5}`}
            />
          )}
          <g
            transform={`translate(${now.x} ${now.y})`}
            className="cursor-grab active:cursor-grabbing"
            style={{ touchAction: 'none' }}
          >
            <g
              data-logo
              onPointerDown={(e) => {
                const m = mmAt(svg.current, e);
                if (!m) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDrag({ ...at, dx: m.x - at.x, dy: m.y - at.y });
              }}
              onPointerMove={(e) => {
                const m = drag && mmAt(svg.current, e);
                if (!drag || !m) return;
                setDrag({ ...drag, ...kept(m.x - drag.dx, m.y - drag.dy) });
              }}
              onPointerUp={() => {
                if (drag && (drag.x !== at.x || drag.y !== at.y)) send(drag);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              <rect
                x={box.minX * scale}
                y={box.minY * scale}
                width={(box.maxX - box.minX) * scale}
                height={(box.maxY - box.minY) * scale}
                fill="transparent"
                className="stroke-accent"
                strokeWidth={unit * 1.2}
                strokeDasharray={`${unit * 4} ${unit * 3}`}
              />
              {shape.map((s, i) => (
                <path
                  key={i}
                  d={pathOf(s.regions)}
                  transform={`scale(${scale * widened} ${scale})`}
                  fill={s.hex}
                  fillRule="evenodd"
                  stroke="rgba(0,0,0,0.35)"
                  strokeWidth={(unit * 0.5) / scale}
                />
              ))}
            </g>
            <ResizeHandles
              box={box}
              scale={scale}
              unit={unit}
              at={at}
              pointer={(e) => mmAt(svg.current, e)}
              onScale={(k, done) => {
                const s = clamp(k, min / size, max / size);
                setScale(done ? 1 : s);
                if (done && s !== 1) send(at, size * s);
              }}
            />
          </g>
        </g>
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex min-w-48 flex-1 items-center gap-2">
          <span className="whitespace-nowrap">
            {t('Size:')}{' '}
            <strong>
              {round1(size)} {unitLabel}
            </strong>
          </span>
          <input
            type="range"
            id={`${id}-size`}
            name={`${id}-size`}
            autoComplete="off"
            aria-label={t('{0}: size', label)}
            min={min}
            max={Math.max(max, size)}
            step={0.1}
            value={size}
            onChange={(e) => send(at, Number(e.currentTarget.value))}
            className="min-w-0 flex-1 accent-accent"
          />
        </label>
        <label className="flex min-w-48 flex-1 items-center gap-2">
          <span className="whitespace-nowrap">
            {t('Stretch:')} <strong>{Math.round(stretch * 100)}%</strong>
          </span>
          <input
            type="range"
            id={`${id}-stretch`}
            name={`${id}-stretch`}
            autoComplete="off"
            aria-label={t('{0}: stretch', label)}
            min={STRETCH_LIMITS.min}
            max={STRETCH_LIMITS.max}
            step={0.05}
            value={stretch}
            onChange={(e) => send(at, size, Number(e.currentTarget.value))}
            className="min-w-0 flex-1 accent-accent"
          />
        </label>
        <button
          type="button"
          className={SMALL_BUTTON}
          disabled={!moved}
          onClick={onReset}
        >
          {t('Back to where it was')}
        </button>
      </div>
      <p className="text-sm text-text-muted">
        {what === 'text'
          ? t(
              'Drag the text to move it, a corner to size it; stretch makes it wider or narrower.',
            )
          : t(
              'Drag the logo to move it, a corner to size it; stretch makes it wider or narrower.',
            )}{' '}
        {t(stays)}
      </p>
    </div>
  );
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));
const round2 = (n: number) => Math.round(n * 100) / 100;
