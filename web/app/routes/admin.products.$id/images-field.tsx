import { PRODUCT_IMAGES_MAX } from '@forgea/validation/constants';
import { Busy } from '~/components/brand/busy';
import { type FormEvent, useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { Button } from '~/components/ui/button';
import type { UploadResult } from './route';

/** Photos (PNG, JPEG, WebP), shown in the order listed. */
export function ImagesField({
  keys,
  onChange,
  max = PRODUCT_IMAGES_MAX,
  label = 'Add a photo (PNG, JPEG or WebP)',
  prepare,
}: {
  keys: readonly string[];
  onChange: (keys: string[]) => void;
  max?: number;
  label?: string;
  /** Makes the file that is uploaded from the one chosen; when it can't, nothing is sent. */
  prepare?: (file: File) => Promise<File>;
}) {
  const upload = useFetcher<UploadResult>();
  const [preparing, setPreparing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const uploaded = upload.data?.uploaded;
  // Add each upload once: removing it later must not bring it back.
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (!uploaded || added.current === uploaded.key) return;
    added.current = uploaded.key;
    onChange([...keys, uploaded.key]);
  }, [uploaded, keys, onChange]);

  const send = async (e: FormEvent<HTMLFormElement>) => {
    if (!prepare) return;
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const file = form.get('file');
    if (!(file instanceof File)) return;
    setProblem(null);
    setPreparing(true);
    try {
      const ready = await prepare(file);
      form.set('file', ready, ready.name);
      void upload.submit(form, {
        method: 'post',
        encType: 'multipart/form-data',
      });
    } catch {
      setProblem('This picture can’t be read. Try a PNG, JPEG or WebP.');
    } finally {
      setPreparing(false);
    }
  };
  const busy = preparing || upload.state !== 'idle';
  const error = problem ?? upload.data?.error;

  return (
    <div className="grid gap-3">
      {keys.length > 0 && (
        <ul className="flex flex-wrap gap-3">
          {keys.map((key, i) => (
            <li key={key} className="grid gap-1">
              <img
                src={`/media/${key}`}
                alt={`Photo ${i + 1}`}
                className="size-24 rounded-md border border-border object-cover"
              />
              <Button
                variant="quiet"
                onClick={() => onChange(keys.filter((k) => k !== key))}
                aria-label={`Remove photo ${i + 1}`}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      {keys.length < max && (
        <upload.Form
          method="post"
          encType="multipart/form-data"
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => void send(e)}
        >
          <input type="hidden" name="intent" value="upload-image" />
          <label className="grid gap-1.5 text-sm font-medium">
            {label}
            <input
              type="file"
              name="file"
              accept="image/png,image/jpeg,image/webp"
              required
              className="text-sm"
            />
          </label>
          <Button type="submit" variant="secondary" disabled={busy}>
            {busy ? <Busy label="Uploading…" /> : 'Upload'}
          </Button>
        </upload.Form>
      )}
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
