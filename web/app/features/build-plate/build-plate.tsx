import { useT } from '~/features/language/use-t';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { PrintingLogo } from '~/components/brand/printing-logo';
import { Button } from '~/components/ui/button';
import { hasMouse, savesData } from '~/features/model-viewer/device';
import { prefetchModel } from '~/features/model-viewer/model-prefetch';
import { modelSource } from '~/features/model-viewer/model-source';
import { ModelThumbnail } from '~/features/model-viewer/model-thumbnail';
import {
  prefersReducedMotion,
  SceneBoundary,
  useHydrated,
} from '~/features/model-viewer/model-viewer';
import type { BuildPlateProps } from './build-plate-scene.client';

const BuildPlateScene = lazy(() => import('./build-plate-scene.client'));

type Props = Omit<BuildPlateProps, 'animate' | 'onReady'>;

/**
 * The print bed with the studio's models on it, printed and turning on the visitor's own device.
 * With a mouse it starts as the page opens. A phone shows the models' pictures first and starts
 * the bed by itself once the page has loaded, so nothing waits for it; a visitor saving data is
 * asked. Decorative for screen readers: the same products are listed as links right below it.
 */
export function BuildPlate(props: Props) {
  const t = useT();
  const hydrated = useHydrated();
  const [started, setStarted] = useState(false);
  const [asks, setAsks] = useState(false);
  const [bed, setBed] = useState<'loading' | 'ready' | 'failed'>('loading');
  const start = useCallback(() => setStarted(true), []);
  const onReady = useCallback(() => setBed('ready'), []);

  useEffect(() => {
    if (hasMouse()) return start();
    if (savesData()) return setAsks(true);
    return afterLoad(start);
  }, [start]);

  const empty = props.items.length === 0;
  // Before the page's code runs only CSS knows about the mouse: the logo waits for the 3D there.
  const logo = empty || !hydrated || hasMouse();
  return (
    <div className="relative h-full w-full">
      {bed !== 'ready' && logo && (
        <div
          className={`absolute inset-0 ${empty ? '' : 'hidden pointer-fine:block'}`}
        >
          <LoadingBed />
        </div>
      )}
      {bed !== 'ready' && !empty && (
        <div
          className={`grid h-full grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-2 ${bed === 'failed' ? '' : 'pointer-fine:hidden'}`}
        >
          <PicturedBed {...props} />
          {asks && !started && (
            <Button variant="secondary" onClick={start}>
              {t('Print them in 3D')}
            </Button>
          )}
        </div>
      )}
      {!empty && started && bed !== 'failed' && (
        <div
          aria-hidden="true"
          data-bed={bed}
          className={`absolute inset-0 ${bed === 'ready' ? '' : 'pointer-events-none opacity-0'}`}
        >
          <SceneBoundary fallback={null} onFailed={() => setBed('failed')}>
            <PrintedBed {...props} onReady={onReady} />
          </SceneBoundary>
        </div>
      )}
    </div>
  );
}

/** Calls `then` once the page has loaded and the browser has a moment; returns its undoing. */
function afterLoad(then: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A moment after, not requestIdleCallback: Safari has none.
  const loaded = () => (timer = setTimeout(then, 300));
  if (document.readyState === 'complete') loaded();
  else window.addEventListener('load', loaded, { once: true });
  return () => {
    clearTimeout(timer);
    window.removeEventListener('load', loaded);
  };
}

const LoadingBed = () => (
  <div aria-hidden="true" className="grid h-full place-items-center">
    <PrintingLogo mode="loop" className="w-20" />
  </div>
);

function PrintedBed(props: Omit<BuildPlateProps, 'animate'>) {
  // The models download alongside three.js (the scene's own chunk), not after it: the bed is
  // ready to print as soon as the scene is.
  const keys = props.items.map((i) => i.modelKey).join('|');
  useEffect(() => {
    for (const key of keys.split('|'))
      prefetchModel(modelSource(key, 'lite').src);
  }, [keys]);
  return (
    <Suspense fallback={null}>
      <BuildPlateScene {...props} animate={!prefersReducedMotion()} />
    </Suspense>
  );
}

/** The same models as pictures: the first large, the others in a row below. Decorative too. */
function PicturedBed({ items, onOpen }: Props) {
  return (
    <div
      aria-hidden="true"
      className="grid h-full w-full grid-cols-4 grid-rows-[minmax(0,3fr)_minmax(0,1fr)]"
    >
      {items.slice(0, 5).map((item, i) => (
        <button
          key={item.slug}
          type="button"
          tabIndex={-1}
          onClick={() => onOpen(item.slug)}
          className={`relative min-h-0 min-w-0 cursor-pointer ${i === 0 ? 'col-span-4' : ''}`}
        >
          <ModelThumbnail
            modelKey={item.modelKey}
            color={item.color}
            turning={false}
            fallback={null}
            eager
          />
        </button>
      ))}
    </div>
  );
}
