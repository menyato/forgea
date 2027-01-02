import { lazy, Suspense, useEffect, useState } from 'react';
import { PrintingLogo } from '~/components/brand/printing-logo';
import { Button } from '~/components/ui/button';
import { hasMouse, useWants3D } from '~/features/model-viewer/device';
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

type Props = Omit<BuildPlateProps, 'animate'>;

/**
 * The print bed with the studio's models on it. With a mouse it is printed in 3D as the page
 * opens; a phone (or a slow line) shows the models' pictures at once, and the 3D bed when asked
 * for: five models and three.js are a lot to send to somebody passing through.
 */
export function BuildPlate(props: Props) {
  const hydrated = useHydrated();
  const wants3D = useWants3D();
  const [asked, setAsked] = useState(false);
  const empty = props.items.length === 0;
  const byItself = hydrated && wants3D && hasMouse();
  if (!empty && (asked || byItself)) return <PrintedBed {...props} />;
  // Before the page's code runs only CSS knows about the mouse: the logo waits for the 3D there.
  const waiting = empty || !hydrated || byItself;
  return (
    <div className="relative h-full w-full">
      {waiting && (
        <div className={empty ? 'h-full' : 'hidden h-full pointer-fine:block'}>
          <LoadingBed />
        </div>
      )}
      {!empty && (
        <div
          className={`grid h-full grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-2 ${waiting ? 'pointer-fine:hidden' : ''}`}
        >
          <PicturedBed {...props} />
          <Button variant="secondary" onClick={() => setAsked(true)}>
            Print them in 3D
          </Button>
        </div>
      )}
    </div>
  );
}

const LoadingBed = () => (
  <div aria-hidden="true" className="grid h-full place-items-center">
    <PrintingLogo mode="loop" className="w-20" />
  </div>
);

/**
 * The bed in 3D. Decorative for screen readers: the same products are listed as links right
 * below it. While three.js loads, the printing logo stands in its place.
 */
function PrintedBed(props: Props) {
  // The models download alongside three.js (the scene's own chunk), not after it: the bed is
  // ready to print as soon as the scene is.
  const keys = props.items.map((i) => i.modelKey).join('|');
  useEffect(() => {
    for (const key of keys.split('|'))
      prefetchModel(modelSource(key, 'lite').src);
  }, [keys]);
  return (
    <div aria-hidden="true" className="relative h-full w-full">
      <SceneBoundary>
        <Suspense fallback={<LoadingBed />}>
          <BuildPlateScene {...props} animate={!prefersReducedMotion()} />
        </Suspense>
      </SceneBoundary>
    </div>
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
