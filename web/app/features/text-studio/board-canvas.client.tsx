import { useT } from '~/features/language/use-t';
import {
  BOARD_LIMITS,
  type BoardItem,
  boardReachMm,
  nearestIn,
  type Region,
} from '@forgea/text3d/design';
import type { ProductTextOffer, TextDesignInput } from '@forgea/types';
import { useEffect, useMemo, useRef, useState } from 'react';
import { type Box, boxOf, mmAt, pathOf, round1 } from '~/features/placing/flat';
import { ResizeHandles } from '~/features/placing/resize-handles';
import { text3d } from '~/features/text3d-worker/text3d.client';
import { settingsOf } from './text-settings';

/** Within this many mm of the middle, an item snaps to it (and a guide shows). */
const SNAP_MM = 2;

interface Drawn {
  key: string;
  /** The base as it prints (the letter or plaque, the frame behind items, a trophy's foot). */
  base: Region[];
  /** Each item's outline at 0, 0 (turned and sized): moved on screen without reshaping. */
  items: Map<
    string,
    { regions: Region[]; box: Box; size: number; room: Region[] | null }
  >;
  /** What the canvas shows (mm, y up): the piece and a margin, kept while dragging. */
  view: Box;
}
/**
 * A board piece seen from the front, flat, as it prints: the base in its colour and each item
 * in its own where it was put. Items are dragged (mouse or finger), nudged with the arrow keys
 * (Shift: 5 mm) and snap to the middle across. Made by the same @forgea/text3d code as the 3D
 * preview and the print, so where it is here is where it prints.
 */
export default function BoardCanvas({
  offer,
  design,
  selected,
  maxSize,
  onSelect,
  onMove,
  onSize,
  onFitted,
  onProblem,
}: {
  offer: ProductTextOffer;
  design: TextDesignInput;
  selected: string | null;
  /** The largest a thing may be dragged to by its corners, mm. */
  maxSize: number;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  onSize: (id: string, size: number) => void;
  /** How tall each thing came out (a trophy makes what is too big fit inside it), mm. */
  onFitted: (sizes: Record<string, number>) => void;
  onProblem: (problem: string | null) => void;
}) {
  const t = useT();
  const settings = useMemo(
    () => settingsOf(offer, design.heightMm),
    [offer, design.heightMm],
  );
  const reach = boardReachMm(settings);
  const key = JSON.stringify(design);
  const [drawn, setDrawn] = useState<Drawn | null>(null);

  useEffect(() => {
    let cancelled = false;
    const d = JSON.parse(key) as TextDesignInput;
    // A moment after the last change, in the text studio's worker (typing never waits).
    const timer = setTimeout(() => {
      text3d({ kind: 'board', offer, design: d })
        .then(({ problem, base, items }) => {
          if (cancelled) return;
          onProblem(problem);
          if (problem) return;
          const shapes = new Map(
            items.map((i) => [
              i.id,
              {
                regions: i.regions,
                box: boxOf(i.regions),
                size: i.at.size,
                room: i.room,
              },
            ]),
          );
          onFitted(Object.fromEntries(items.map((i) => [i.id, i.at.size])));
          // The piece and everything on it, square, with room around to drag into.
          const all = boxOf(base);
          for (const { id, at } of items) {
            const b = shapes.get(id)!.box;
            all.minX = Math.min(all.minX, at.x + b.minX);
            all.maxX = Math.max(all.maxX, at.x + b.maxX);
            all.minY = Math.min(all.minY, at.y + b.minY);
            all.maxY = Math.max(all.maxY, at.y + b.maxY);
          }
          const half =
            Math.max(all.maxX - all.minX, all.maxY - all.minY) * 0.62;
          const [cx, cy] = [
            (all.minX + all.maxX) / 2,
            (all.minY + all.maxY) / 2,
          ];
          setDrawn((old) => {
            const view = {
              minX: cx - half,
              maxX: cx + half,
              minY: cy - half,
              maxY: cy + half,
            };
            // Small changes keep the frame still (no jumping while editing).
            const keep =
              old &&
              view.minX >= old.view.minX &&
              view.maxX <= old.view.maxX &&
              view.minY >= old.view.minY &&
              view.maxY <= old.view.maxY &&
              old.view.maxX - old.view.minX < (view.maxX - view.minX) * 1.4;
            return { key, base, items: shapes, view: keep ? old.view : view };
          });
        })
        .catch((error: unknown) => {
          if (!cancelled)
            onProblem(error instanceof Error ? error.message : String(error));
        });
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [key, offer, onProblem, onFitted]);

  const hex = useMemo(
    () => new Map(offer.colours.map((c) => [c.id, c.swatchHex ?? '#888888'])),
    [offer.colours],
  );
  const svg = useRef<SVGSVGElement>(null);
  // The item being dragged, where it is now (the page hears of it when it is let go).
  const [drag, setDrag] = useState<{
    id: string;
    x: number;
    y: number;
    dx: number;
    dy: number;
  } | null>(null);

  // The chosen item while a corner is dragged: how many times its size.
  const [scale, setScale] = useState(1);
  /** Where an item may be: inside a trophy's edges; around any other piece, within reach. */
  const kept = (id: string, x: number, y: number) => {
    const room = drawn?.items.get(id)?.room;
    if (room) {
      const p = nearestIn([Math.abs(x) < SNAP_MM ? 0 : x, y], room);
      return p ? { x: round1(p[0]), y: round1(p[1]) } : { x: 0, y: 0 };
    }
    const r = Math.hypot(x, y);
    const k = r > reach ? reach / r : 1;
    const sx = Math.abs(x * k) < SNAP_MM ? 0 : x * k;
    return { x: round1(sx), y: round1(y * k) };
  };

  const items = design.items ?? [];
  const at = (item: BoardItem) => {
    if (drag?.id === item.id) return { x: drag.x, y: drag.y };
    // A trophy keeps it inside: shown where it prints, not where it was asked to be.
    const room = drawn?.items.get(item.id)?.room;
    const p = room && nearestIn([item.x, item.y], room);
    return p ? { x: p[0], y: p[1] } : { x: item.x, y: item.y };
  };
  const chosen = items.find((i) => i.id === selected);
  const box = chosen ? drawn?.items.get(chosen.id)?.box : undefined;
  const chosenAt = chosen ? at(chosen) : null;
  // Lines drawn the same width on screen however big the piece is.
  const unit = drawn ? (drawn.view.maxX - drawn.view.minX) / 300 : reach / 150;

  return (
    <svg
      ref={svg}
      viewBox={
        drawn
          ? `${drawn.view.minX} ${-drawn.view.maxY} ${drawn.view.maxX - drawn.view.minX} ${drawn.view.maxY - drawn.view.minY}`
          : `${-reach} ${-reach} ${2 * reach} ${2 * reach}`
      }
      role="application"
      aria-label={t(
        'Your design, flat: drag each thing where you want it; arrow keys move the one chosen',
      )}
      tabIndex={0}
      className="h-full w-full touch-pan-y select-none focus-visible:outline-2 focus-visible:outline-focus-ring"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onSelect(null);
      }}
      onKeyDown={(e) => {
        if (!chosen) return;
        const step = e.shiftKey ? 5 : 1;
        const move = {
          ArrowLeft: [-step, 0],
          ArrowRight: [step, 0],
          ArrowUp: [0, step],
          ArrowDown: [0, -step],
        }[e.key];
        if (!move) return;
        e.preventDefault();
        const from = at(chosen);
        const next = kept(chosen.id, from.x + move[0]!, from.y + move[1]!);
        onMove(chosen.id, next.x, next.y);
      }}
    >
      {/* The middle across: shown while something sits on it. */}
      {drag && drag.x === 0 && (
        <line
          x1={0}
          x2={0}
          y1={-reach}
          y2={reach}
          className="stroke-accent"
          strokeWidth={unit}
          strokeDasharray={`${unit * 5} ${unit * 5}`}
        />
      )}
      <g transform="scale(1,-1)">
        {drawn && (
          <path
            d={pathOf(drawn.base)}
            fill={hex.get(design.textColour)}
            fillRule="evenodd"
            className="stroke-border"
            strokeWidth={unit * 0.75}
            pointerEvents="none"
          />
        )}
        {[...(drawn?.items ?? [])]
          .filter(([id]) => !items.some((i) => i.id === id))
          .map(([id, shape]) => (
            <path
              key={id}
              d={pathOf(shape.regions)}
              fill={hex.get(design.accentColour ?? design.textColour)}
              fillRule="evenodd"
              stroke="rgba(0,0,0,0.35)"
              strokeWidth={unit * 0.5}
              pointerEvents="none"
            />
          ))}
        {items.map((item) => {
          const shape = drawn?.items.get(item.id);
          if (!shape) return null;
          const p = at(item);
          return (
            <g
              key={item.id}
              transform={`translate(${p.x} ${p.y})`}
              className="cursor-grab active:cursor-grabbing"
              style={{ touchAction: 'none' }}
              onPointerDown={(e) => {
                const m = mmAt(svg.current, e);
                if (!m) return;
                e.stopPropagation();
                e.currentTarget.setPointerCapture(e.pointerId);
                onSelect(item.id);
                setDrag({
                  id: item.id,
                  x: p.x,
                  y: p.y,
                  dx: m.x - p.x,
                  dy: m.y - p.y,
                });
              }}
              onPointerMove={(e) => {
                if (drag?.id !== item.id) return;
                const m = mmAt(svg.current, e);
                if (!m) return;
                setDrag({
                  ...drag,
                  ...kept(item.id, m.x - drag.dx, m.y - drag.dy),
                });
              }}
              onPointerUp={() => {
                if (drag?.id !== item.id) return;
                onMove(item.id, drag.x, drag.y);
                setDrag(null);
              }}
              onPointerCancel={() => setDrag(null)}
            >
              {/* Easy to grab: the whole box, not only thin strokes of text. */}
              <rect
                x={shape.box.minX}
                y={shape.box.minY}
                width={shape.box.maxX - shape.box.minX}
                height={shape.box.maxY - shape.box.minY}
                fill="transparent"
              />
              <path
                d={pathOf(shape.regions)}
                transform={item.id === selected ? `scale(${scale})` : undefined}
                fill={hex.get(item.colour)}
                fillRule="evenodd"
                stroke="rgba(0,0,0,0.35)"
                strokeWidth={(unit * 0.5) / (item.id === selected ? scale : 1)}
              />
            </g>
          );
        })}
        {box && chosen && chosenAt && (
          <g transform={`translate(${chosenAt.x} ${chosenAt.y})`}>
            <rect
              x={box.minX * scale - 1.5}
              y={box.minY * scale - 1.5}
              width={(box.maxX - box.minX) * scale + 3}
              height={(box.maxY - box.minY) * scale + 3}
              fill="none"
              className="stroke-accent"
              strokeWidth={unit * 1.2}
              strokeDasharray={`${unit * 3.75} ${unit * 2.5}`}
              pointerEvents="none"
            />
            <ResizeHandles
              key={chosen.id}
              box={box}
              scale={scale}
              unit={unit * 0.8}
              at={chosenAt}
              pointer={(e) => mmAt(svg.current, e)}
              onScale={(k, done) => {
                const size = drawn?.items.get(chosen.id)?.size ?? chosen.size;
                const next = round1(
                  Math.min(maxSize, Math.max(BOARD_LIMITS.minSizeMm, size * k)),
                );
                setScale(done ? 1 : next / size);
                if (done && next !== size) onSize(chosen.id, next);
              }}
            />
          </g>
        )}
      </g>
    </svg>
  );
}
