import { useEffect, useRef, useState } from 'react';
import { PrintingLogo } from '~/components/brand/printing-logo';
import { hasMouse } from './device';
import { hasStill, ModelStill } from './model-still';
import { prefersReducedMotion } from './model-viewer';
// Types only: the renderer itself (and three.js) loads when a card scrolls into view.
import type {
  PreparedModel,
  ThumbnailRenderer,
} from './thumbnail-renderer.client';

interface Loaded {
  renderer: ThumbnailRenderer;
  model: PreparedModel;
}

/** While the card is hovered it turns from side to side: how fast, and how far (radians). */
const TURN_SPEED = 0.0012;
const SWAY = 0.7;

interface ThumbnailProps {
  modelKey: string;
  color: string;
  turning: boolean;
  /** Shown when the model can't be drawn (no WebGL, failed download). */
  fallback: React.ReactNode;
  /** In view as the page opens: its picture loads with it. */
  eager?: boolean;
}

/**
 * A product as the shop's cards show it: its ready-made picture, so a page of products costs a
 * phone next to nothing. Under a mouse (`turning`) the real 3D model takes the picture's place
 * and turns; it is also drawn in 3D where there is no picture.
 */
export function ModelThumbnail(props: ThumbnailProps) {
  const { modelKey, turning, eager } = props;
  const [pictured, setPictured] = useState(hasStill(modelKey));
  // Once asked for, the 3D stays: the next time it turns at once.
  const [asked, setAsked] = useState(false);
  useEffect(() => {
    if (turning && hasMouse() && !prefersReducedMotion()) setAsked(true);
  }, [turning]);
  const still = pictured ? (
    <ModelStill
      modelKey={modelKey}
      eager={eager}
      onMissing={() => setPictured(false)}
    />
  ) : null;
  if (still && !asked) return still;
  return <ModelDrawing key={modelKey} {...props} still={still} />;
}

/**
 * The 3D model, photographed in the studio's light, drawn into a plain canvas. It loads when the
 * card scrolls near the screen, and turns while `turning` unless motion is reduced.
 */
function ModelDrawing({
  modelKey,
  color,
  turning,
  fallback,
  still,
}: ThumbnailProps & {
  /** Stands in its place until it is drawn, or if it can't be. */
  still: React.ReactNode;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const loaded = useRef<Loaded | null>(null);
  const angle = useRef(0);
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading');

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let cancelled = false;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        observer.disconnect();
        import('./thumbnail-renderer.client')
          .then(async ({ thumbnailRenderer }) => {
            const renderer = thumbnailRenderer();
            const model = await renderer.prepare(modelKey, color);
            if (cancelled) return;
            loaded.current = { renderer, model };
            setState('ready');
          })
          .catch(() => {
            if (!cancelled) setState('failed');
          });
      },
      { rootMargin: '300px' },
    );
    observer.observe(el);
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [modelKey, color]);

  useEffect(() => {
    const el = canvas.current;
    const ready = loaded.current;
    if (state !== 'ready' || !el || !ready) return;
    const draw = () =>
      ready.renderer.draw(el, ready.model, Math.sin(angle.current) * SWAY);
    const fit = () => {
      const dpr = Math.min(window.devicePixelRatio, 2);
      el.width = Math.round(el.clientWidth * dpr);
      el.height = Math.round(el.clientHeight * dpr);
      draw();
    };
    const resized = new ResizeObserver(fit);
    resized.observe(el);
    fit();

    let frame = 0;
    if (turning && !prefersReducedMotion()) {
      let last = performance.now();
      const tick = (now: number) => {
        angle.current += (now - last) * TURN_SPEED;
        last = now;
        draw();
        frame = requestAnimationFrame(tick);
      };
      frame = requestAnimationFrame(tick);
    }
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
    };
  }, [state, turning]);

  return (
    <div className="relative h-full w-full">
      {state === 'failed' ? (
        (still ?? fallback)
      ) : (
        <>
          {state === 'loading' && (
            <span className="absolute inset-0 grid place-items-center">
              {still ?? (
                <PrintingLogo mode="loop" className="w-10 opacity-70" />
              )}
            </span>
          )}
          <canvas
            ref={canvas}
            aria-hidden="true"
            className={`h-full w-full ${still ? '' : 'transition-opacity duration-300'} ${state === 'ready' ? 'opacity-100' : 'opacity-0'}`}
          />
        </>
      )}
    </div>
  );
}
