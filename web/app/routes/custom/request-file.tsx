import { formatSizeCm } from '@forgea/types';
import { Money } from '~/components/money';
import { Swatch } from '~/components/ui/swatch';
import { Busy } from '~/components/brand/busy';
import { useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { ModelViewer } from '~/features/model-viewer/model-viewer';
import { cleanPhoto } from '~/lib/clean-photo.client';
import type { EstimateResult, FileResult } from './route';

const MB = 1024 * 1024;
const PHOTOS = '.png,.jpg,.jpeg,.webp';
/** Sharp enough to sculpt a face from, and under 1 MB: quick to send from a phone. */
const PHOTO_SIDE = 2048;
const ACCEPT = `.stl,.glb,.3mf,${PHOTOS}`;
/** Files the API prices at once: STL and 3MF. */
const PRICED = /\.(stl|3mf)$/;

/**
 * The optional attachment: a 3D model (shown in 3D, with an instant price for STL and 3MF:
 * a range around the price the shop would charge, from a sliced 3MF's own grams and time when it
 * has them) or a photo. Uploaded on its own, before the
 * request is sent.
 */
export function RequestFile({
  photo,
  fileKey,
  onFileKey,
  theirs,
  onTheirs,
  materialId,
  quantity,
  maxMb,
  autoQuote,
}: {
  /** Only a photo will do, and one is needed (a piece made like someone). */
  photo: boolean;
  fileKey: string | null;
  onFileKey: (key: string | null) => void;
  /** The colours of their 3MF they send themselves: left out of the price. */
  theirs: readonly string[];
  onTheirs: (colours: string[]) => void;
  materialId: string;
  quantity: string;
  maxMb: number | null;
  /** A sliced 3MF's price comes as a quote right after sending. */
  autoQuote: boolean;
}) {
  const upload = useFetcher<FileResult>();
  const estimate = useFetcher<EstimateResult>();
  const input = useRef<HTMLInputElement>(null);
  const [tooBig, setTooBig] = useState(false);
  const [preparing, setPreparing] = useState(false);

  /**
   * Sent as soon as it is chosen; nothing over the limit leaves the device. A photo is made
   * smaller first, and what the phone wrote in it (where it was taken) stays behind.
   */
  const send = async (chosen: File) => {
    let file = chosen;
    // Any other PNG or WebP may be a logo: sent as it is.
    if (
      chosen.type === 'image/jpeg' ||
      (photo && chosen.type.startsWith('image/'))
    ) {
      setPreparing(true);
      try {
        const clean = await cleanPhoto(chosen, {
          maxSide: PHOTO_SIDE,
          type: 'image/jpeg',
        });
        file = new File([clean], 'photo.jpg', { type: clean.type });
      } catch {
        // Not readable here: the server says what is wrong with it.
      }
      setPreparing(false);
      // Another file was chosen meanwhile: that one is sent.
      if (input.current?.files?.[0] !== chosen) return;
    }
    const over = maxMb !== null && file.size > maxMb * MB;
    setTooBig(over);
    if (over) return;
    const body = new FormData();
    body.set('intent', 'upload');
    body.set('file', file, file.name);
    void upload.submit(body, {
      method: 'post',
      encType: 'multipart/form-data',
    });
  };

  const uploaded = upload.data?.uploaded;
  useEffect(() => {
    if (uploaded) onFileKey(uploaded.key);
  }, [uploaded, onFileKey]);

  // Re-estimate when the model, material, quantity or their own colours change (after a short
  // pause).
  const { submit: requestEstimate } = estimate;
  const clientColours = JSON.stringify(theirs);
  useEffect(() => {
    if (!fileKey || !PRICED.test(fileKey)) return;
    const timer = setTimeout(
      () =>
        void requestEstimate(
          { intent: 'estimate', fileKey, materialId, quantity, clientColours },
          { method: 'post' },
        ),
      300,
    );
    return () => clearTimeout(timer);
  }, [requestEstimate, fileKey, materialId, quantity, clientColours]);

  const range = estimate.data?.estimate;
  const isModel = fileKey !== null && /\.(stl|glb|3mf)$/.test(fileKey);

  return (
    <div className="grid gap-4">
      <div className="grid gap-2">
        <label className="grid gap-1 text-sm">
          <span className="font-medium">
            {photo ? 'Their photo' : '3D file or photo (optional)'}
          </span>
          <input
            ref={input}
            type="file"
            name="file"
            accept={photo ? PHOTOS : ACCEPT}
            className="text-sm file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              if (file) void send(file);
            }}
          />
          <span className="text-text-muted">
            {photo
              ? 'PNG, JPEG or WebP'
              : 'STL, GLB, 3MF (a sliced Bambu Studio file is priced from its own grams and time), PNG, JPEG or WebP'}
            {maxMb !== null ? `, up to ${maxMb} MB` : ''}.
          </span>
        </label>
        {(preparing || upload.state !== 'idle') && (
          <Busy label="Uploading…" className="text-sm text-text-muted" />
        )}
        {tooBig && (
          <p className="text-sm text-danger">
            This file is over {maxMb} MB. Send us a link on WhatsApp instead.
          </p>
        )}
        {upload.data?.error && (
          <p className="text-sm text-danger">{upload.data.error}</p>
        )}
      </div>

      {fileKey &&
        (isModel ? (
          <ModelViewer
            modelKey={fileKey}
            label="your model"
            className="max-h-[26rem] rounded-lg"
          />
        ) : (
          <img
            src={`/media/${fileKey}`}
            alt="Your photo"
            className="max-h-[26rem] w-full rounded-lg object-contain"
          />
        ))}

      {fileKey && PRICED.test(fileKey) && (
        <p aria-live="polite" className="text-sm">
          {estimate.state !== 'idle' && !range ? (
            <Busy label="Estimating…" className="text-text-muted" />
          ) : range?.exact ? (
            <>
              <span className="text-lg font-semibold">
                About <Money amount={range.low} />–<Money amount={range.high} />
              </span>{' '}
              <span className="text-text-muted">
                for {quantity || 1}, in {range.material.name} (
                {Number(range.grams)} g each, from your slicer).{' '}
                {autoQuote && theirs.length === 0 ? (
                  <>
                    Send the request and your quote is{' '}
                    <Money amount={range.price} />: you can order straight away.
                  </>
                ) : (
                  'We confirm the exact price with a quote.'
                )}
              </span>
            </>
          ) : range ? (
            <>
              <span className="text-lg font-semibold">
                About <Money amount={range.low} />–<Money amount={range.high} />
              </span>{' '}
              <span className="text-text-muted">
                for {quantity || 1}, in {range.material.name} (about{' '}
                {Number(range.grams)} g each). We confirm the exact price.
              </span>
            </>
          ) : estimate.data ? (
            <span className="text-text-muted">
              We couldn't measure this model; we'll price it by hand.
            </span>
          ) : null}
        </p>
      )}
      {range?.size && (
        <p className="text-sm">
          <span className="font-medium">
            Your model: {formatSizeCm(range.size)}
          </span>{' '}
          <span className="text-text-muted">
            (as your file says). Should it be bigger or smaller? Say so in the
            description.
          </span>
        </p>
      )}
      {range && range.colours.length > 0 && (
        <fieldset className="grid gap-2 text-sm">
          <legend className="font-medium">Sending us your own filament?</legend>
          <p className="text-text-muted">
            Tick the colours you send: we print them from your filament and
            don't charge for it, only for the printing. We tell you how much to
            send.
          </p>
          <ul className="flex flex-wrap gap-x-5 gap-y-2">
            {range.colours.map((c, i) => (
              <li key={c.colour}>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    id={`own-filament-${i}`}
                    name={`own-filament-${i}`}
                    autoComplete="off"
                    checked={theirs.includes(c.colour)}
                    onChange={(e) =>
                      onTheirs(
                        e.currentTarget.checked
                          ? [...theirs, c.colour]
                          : theirs.filter((t) => t !== c.colour),
                      )
                    }
                  />
                  <Swatch hex={c.hex} />
                  {c.colour}
                  {c.type ? ` (${c.type})` : ''} · {Number(c.grams)} g each
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
      {fileKey && (
        <button
          type="button"
          className="justify-self-start text-sm text-text-muted underline underline-offset-4"
          onClick={() => {
            onFileKey(null);
            if (input.current) input.current.value = '';
          }}
        >
          Remove the file
        </button>
      )}
    </div>
  );
}
