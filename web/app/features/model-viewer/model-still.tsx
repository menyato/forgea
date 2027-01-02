import { useEffect, useRef } from 'react';
import { modelSource } from './model-source';

/** Whether a model has a picture of its own: an STL has no colours, so it is drawn in 3D. */
export const hasStill = (modelKey: string) => !modelKey.endsWith('.stl');

/** A model's ready-made picture (the API draws it once), with a clear background. */
export function ModelStill({
  modelKey,
  eager = false,
  onMissing,
  className = '',
}: {
  modelKey: string;
  /** In view as the page opens: loaded with it, not when scrolled to. */
  eager?: boolean;
  /** The picture isn't there (not made yet, or it can't be). */
  onMissing: () => void;
  className?: string;
}) {
  const img = useRef<HTMLImageElement>(null);
  const missing = useRef(onMissing);
  missing.current = onMissing;
  useEffect(() => {
    // It may have failed before the page's code was there to hear it.
    const el = img.current;
    if (el?.complete && el.naturalWidth === 0) missing.current();
  }, [modelKey]);
  return (
    <img
      ref={img}
      src={modelSource(modelKey, 'still').src}
      alt=""
      width={720}
      height={720}
      decoding="async"
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : 'auto'}
      onError={() => missing.current()}
      className={`size-full object-contain ${className}`}
    />
  );
}
