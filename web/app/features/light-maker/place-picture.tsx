import { useT } from '~/features/language/use-t';
import type { LightPanelShape } from '@forgea/text3d/light';
import { useEffect, useRef, useState } from 'react';
import { mmAt, round1 } from '~/features/placing/flat';
import {
  PICTURE_ZOOM,
  type PicturePlace,
  pictureSize,
} from './panel-picture.client';

/** While dragging, the panel is made again at most this often (the drawing follows at once). */
const SENT_EVERY_MS = 90;

const SMALL_BUTTON =
  'rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm hover:border-accent disabled:opacity-50';

const clamp = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/**
 * The customer's picture on the panel, seen flat: dragged (mouse, finger, arrow keys), zoomed
 * (wheel, two fingers, slider, + and −); what falls outside the panel's edge is cropped off.
 * The panel's hidden rim is drawn too: what is under it won't show.
 */
export function PlacePicture({
  id,
  url,
  size,
  shape,
  place,
  onPlace,
}: {
  id: string;
  url: string;
  /** The picture's own size (pixels). */
  size: { width: number; height: number };
  shape: LightPanelShape;
  place: PicturePlace;
  onPlace: (place: PicturePlace) => void;
}) {
  const t = useT();
  const svg = useRef<SVGSVGElement>(null);
  // Shown at once; sent (and the panel made again) a little less often while moving.
  const [shown, setShown] = useState(place);
  useEffect(() => setShown(place), [place]);
  const last = useRef(0);
  const pending = useRef<number | null>(null);
  const send = (p: PicturePlace, now = false) => {
    const next = {
      x: round1(p.x),
      y: round1(p.y),
      zoom:
        Math.round(clamp(p.zoom, PICTURE_ZOOM.min, PICTURE_ZOOM.max) * 100) /
        100,
    };
    setShown(next);
    if (pending.current !== null) window.clearTimeout(pending.current);
    const wait = now ? 0 : SENT_EVERY_MS - (performance.now() - last.current);
    if (wait <= 0) {
      last.current = performance.now();
      pending.current = null;
      onPlace(next);
    } else
      pending.current = window.setTimeout(() => {
        last.current = performance.now();
        pending.current = null;
        onPlace(next);
      }, wait);
  };
  useEffect(
    () => () => {
      if (pending.current !== null) window.clearTimeout(pending.current);
    },
    [],
  );

  // Pointers down on it: one drags, two pinch.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    from: PicturePlace;
    start: { x: number; y: number };
    spread: number | null;
  } | null>(null);
  const begin = () => {
    const pts = [...pointers.current.values()];
    const mid = middle(pts);
    gesture.current = mid && {
      from: shown,
      start: mid,
      spread: pts.length > 1 ? spreadOf(pts) : null,
    };
  };

  // The wheel zooms the picture, not the page, while over it.
  const zoomRef = useRef(shown);
  zoomRef.current = shown;
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = zoomRef.current;
      send({ ...p, zoom: p.zoom * Math.exp(-e.deltaY * 0.0015) });
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  const W = shape.widthMm;
  const H = shape.heightMm;
  const pad = Math.max(W, H) * 0.08;
  const { w, h } = pictureSize(size, shape, shown.zoom);
  const unit = Math.max(W, H) / 300;
  const outline =
    shape.shape === 'OVAL' ? (
      <ellipse cx={0} cy={0} rx={W / 2} ry={H / 2} />
    ) : (
      <rect x={-W / 2} y={-H / 2} width={W} height={H} />
    );
  const rim =
    shape.shape === 'OVAL' ? (
      <ellipse
        cx={0}
        cy={0}
        rx={W / 2 - shape.coverMm / 2}
        ry={H / 2 - shape.coverMm / 2}
      />
    ) : (
      <rect
        x={-W / 2 + shape.coverMm / 2}
        y={-H / 2 + shape.coverMm / 2}
        width={W - shape.coverMm}
        height={H - shape.coverMm}
      />
    );
  const image = (
    <image
      href={url}
      x={shown.x - w / 2}
      y={-shown.y - h / 2}
      width={w}
      height={h}
      preserveAspectRatio="none"
    />
  );

  return (
    <div className="grid gap-2" data-place-picture={id}>
      <svg
        ref={svg}
        viewBox={`${-W / 2 - pad} ${-H / 2 - pad} ${W + pad * 2} ${H + pad * 2}`}
        role="application"
        aria-label={t(
          'Your picture on the panel: drag it to move it, or use the arrow keys; + and − zoom it',
        )}
        tabIndex={0}
        className="max-h-80 w-full cursor-grab touch-none rounded-md border border-border bg-surface select-none focus-visible:outline-2 focus-visible:outline-focus-ring active:cursor-grabbing"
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
            send(
              { ...shown, x: shown.x + move[0]!, y: shown.y + move[1]! },
              true,
            );
          } else if (e.key === '+' || e.key === '=' || e.key === '-') {
            e.preventDefault();
            send(
              {
                ...shown,
                zoom: shown.zoom * (e.key === '-' ? 1 / 1.05 : 1.05),
              },
              true,
            );
          }
        }}
        onPointerDown={(e) => {
          const m = mmAt(svg.current, e);
          if (!m) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          pointers.current.set(e.pointerId, m);
          begin();
        }}
        onPointerMove={(e) => {
          if (!pointers.current.has(e.pointerId)) return;
          const m = mmAt(svg.current, e);
          if (!m) return;
          pointers.current.set(e.pointerId, m);
          const g = gesture.current;
          const pts = [...pointers.current.values()];
          const mid = middle(pts);
          if (!g || !mid) return;
          const zoom =
            g.spread && pts.length > 1
              ? g.from.zoom * (spreadOf(pts) / g.spread)
              : g.from.zoom;
          send({
            x: g.from.x + mid.x - g.start.x,
            y: g.from.y + mid.y - g.start.y,
            zoom,
          });
        }}
        onPointerUp={(e) => {
          pointers.current.delete(e.pointerId);
          if (pointers.current.size === 0) {
            gesture.current = null;
            send(shown, true);
          } else begin();
        }}
        onPointerCancel={(e) => {
          pointers.current.delete(e.pointerId);
          gesture.current = null;
        }}
      >
        <defs>
          <clipPath id={`${id}-panel`}>{outline}</clipPath>
        </defs>
        {/* Outside the panel: faint, it is cropped off. */}
        <g opacity={0.25}>{image}</g>
        <g clipPath={`url(#${id}-panel)`}>{image}</g>
        <g fill="none" className="stroke-text-muted" strokeWidth={unit}>
          {outline}
        </g>
        <g
          fill="none"
          className="stroke-text-muted"
          strokeWidth={shape.coverMm}
          strokeOpacity={0.35}
        >
          {rim}
        </g>
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <label className="flex min-w-48 flex-1 items-center gap-2">
          <span className="whitespace-nowrap">
            {t('Zoom:')} <strong>{Math.round(shown.zoom * 100)}%</strong>
          </span>
          <input
            type="range"
            id={`${id}-zoom`}
            name={`${id}-zoom`}
            autoComplete="off"
            min={PICTURE_ZOOM.min}
            max={PICTURE_ZOOM.max}
            step={0.01}
            value={shown.zoom}
            onChange={(e) =>
              send({ ...shown, zoom: Number(e.currentTarget.value) })
            }
            className="min-w-0 flex-1 accent-accent"
          />
        </label>
        <button
          type="button"
          className={SMALL_BUTTON}
          disabled={shown.x === 0 && shown.y === 0 && shown.zoom === 1}
          onClick={() => send({ x: 0, y: 0, zoom: 1 }, true)}
        >
          {t('Fit the panel')}
        </button>
      </div>
    </div>
  );
}

const middle = (pts: readonly { x: number; y: number }[]) =>
  pts.length === 0
    ? null
    : {
        x: pts.reduce((n, p) => n + p.x, 0) / pts.length,
        y: pts.reduce((n, p) => n + p.y, 0) / pts.length,
      };

const spreadOf = (pts: readonly { x: number; y: number }[]) =>
  Math.max(1e-3, Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y));
