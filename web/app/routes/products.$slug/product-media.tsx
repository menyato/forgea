import { useT } from '~/features/language/use-t';
import { type ReactNode, useState } from 'react';

const MODEL = -1;

/** The large view's size; shorter on wide screens when the strip sits under it. */
export const viewSize = (strip: boolean) =>
  strip
    ? 'sm:rounded-lg lg:aspect-auto lg:h-[min(70dvh,46rem)]'
    : 'sm:rounded-lg lg:aspect-auto lg:h-[min(78dvh,52rem)]';

/**
 * A product's 3D model and its photos (the form's Photos page): one large view, and a strip
 * under it to switch between them. The model stays loaded while a photo is shown, and comes
 * back when the customer's choices change (they show on the model). Without a model, the
 * first photo is the large view. A photo takes the model's own frame, whole and edge to edge
 * (what its shape leaves free is filled from the photo itself), and nothing moves on switching:
 * the model keeps its place, out of sight, with the row of buttons under it.
 */
export function ProductMedia({
  name,
  photos,
  model,
  focus,
  small = false,
  fill = false,
}: {
  name: string;
  /** Object keys of the product's photos, in the owner's order. */
  photos: readonly string[];
  /** Draws the 3D viewer at the size given, when the product has a model. */
  model: ((className: string) => ReactNode) | null;
  /** Changes with the customer's choices. */
  focus: string;
  /** Low on phones, where it stays in view above the choices. */
  small?: boolean;
  /** As large as what holds it, the model alone (the editor). */
  fill?: boolean;
}) {
  const t = useT();
  const first = model ? MODEL : 0;
  const [picked, setPicked] = useState(first);
  const [seen, setSeen] = useState(focus);
  if (seen !== focus) {
    setSeen(focus);
    setPicked(first);
  }
  // A photo the owner has since removed: back to the first view.
  const shown = !fill && picked < photos.length ? picked : first;
  const strip = !fill && photos.length + (model ? 1 : 0) > 1;
  const size = fill
    ? 'aspect-auto h-full'
    : `${viewSize(strip)} ${small ? 'max-lg:aspect-auto max-lg:h-[36dvh]' : ''}`;
  const photo = shown === MODEL ? undefined : photos[shown];

  return (
    <div className={`grid gap-3 ${fill ? 'h-full' : ''}`}>
      <div className="grid grid-cols-1 *:[grid-area:1/1]">
        {model && (
          <div
            className={`${shown === MODEL ? '' : 'invisible'} ${fill ? 'h-full min-h-0' : ''}`}
          >
            {model(size)}
          </div>
        )}
        {photo && (
          <div
            className={`relative aspect-square w-full self-start overflow-hidden bg-surface ${size}`}
          >
            <img
              src={`/media/${photo}`}
              alt=""
              className="absolute inset-0 size-full scale-125 object-cover blur-xl"
            />
            <img
              src={`/media/${photo}`}
              alt={t('{0}, photo {1} of {2}', name, shown + 1, photos.length)}
              className="relative size-full object-contain"
            />
          </div>
        )}
      </div>
      {strip && (
        <ul
          aria-label={t('Views of {0}', name)}
          className="flex gap-2 overflow-x-auto px-4 pb-1 sm:px-0"
        >
          {model && (
            <li className="shrink-0">
              <button
                type="button"
                aria-pressed={shown === MODEL}
                aria-label={t('3D view')}
                onClick={() => setPicked(MODEL)}
                className="grid size-16 place-items-center rounded-md border-2 border-border bg-surface font-display text-sm font-bold aria-pressed:border-accent"
              >
                3D
              </button>
            </li>
          )}
          {photos.map((key, i) => (
            <li key={key} className="shrink-0">
              <button
                type="button"
                aria-pressed={shown === i}
                aria-label={t('Photo {0}', i + 1)}
                onClick={() => setPicked(i)}
                className="block size-16 overflow-hidden rounded-md border-2 border-border bg-surface aria-pressed:border-accent"
              >
                <img
                  src={`/media/${key}`}
                  alt=""
                  loading="lazy"
                  className="size-full object-cover"
                />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
