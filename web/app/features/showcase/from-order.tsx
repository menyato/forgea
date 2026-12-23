import type { ShowcaseOrder } from '@forgea/types';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button } from '~/components/ui/button';
import type { UploadResult } from '~/routes/admin.products.$id/route';
import { cleanPhoto } from '~/lib/clean-photo.client';

/**
 * A picture the order's customer sent, added to the page as a clean copy: drawn again here, so
 * the private original stays private and its camera details stay behind. With `auto` it is added
 * as soon as the page opens.
 */
export function OrderPicture({
  source,
  auto,
  onAdd,
}: {
  source: string;
  auto: boolean;
  onAdd: (key: string) => void;
}) {
  const upload = useFetcher<UploadResult>();
  const [state, setState] = useState<'idle' | 'reading' | 'failed'>('idle');
  const { submit } = upload;
  const add = useCallback(async () => {
    setState('reading');
    try {
      const r = await fetch(`/media/${source}`);
      if (!r.ok) throw new Error('not available');
      const ready = await cleanPhoto(new File([await r.blob()], 'picture'));
      const form = new FormData();
      form.set('intent', 'upload-image');
      form.set('file', ready, ready.name);
      setState('idle');
      await submit(form, { method: 'post', encType: 'multipart/form-data' });
    } catch {
      setState('failed');
    }
  }, [source, submit]);

  const started = useRef(false);
  useEffect(() => {
    if (!auto || started.current) return;
    started.current = true;
    void add();
  }, [auto, add]);

  const uploaded = upload.data?.uploaded;
  const added = useRef<string | null>(null);
  useEffect(() => {
    if (!uploaded || added.current === uploaded.key) return;
    added.current = uploaded.key;
    onAdd(uploaded.key);
  }, [uploaded, onAdd]);

  const busy = state === 'reading' || upload.state !== 'idle';
  return (
    <li className="grid grid-cols-1 content-start gap-1">
      <img
        src={`/media/${source}`}
        alt="Sent by the customer"
        className="size-24 rounded-md border border-border object-cover"
      />
      <Button variant="quiet" disabled={busy} onClick={() => void add()}>
        {busy ? <Busy label="Adding…" /> : 'Add it'}
      </Button>
      {(state === 'failed' || upload.data?.error) && (
        <p role="alert" className="max-w-40 text-sm text-danger">
          {upload.data?.error ??
            'It couldn’t be read. Download it from the request and add it below.'}
        </p>
      )}
    </li>
  );
}

/** The order's own models to choose from: a file is copied for the page, a product is followed. */
export function OrderModels({
  models,
  onFile,
  onProduct,
}: {
  models: ShowcaseOrder['models'];
  onFile: (key: string) => void;
  onProduct: (id: string) => void;
}) {
  const copy = useFetcher<UploadedModel>();
  const key = copy.data?.key;
  const used = useRef<string | null>(null);
  useEffect(() => {
    if (!key || used.current === key) return;
    used.current = key;
    onFile(key);
  }, [key, onFile]);
  if (models.length === 0)
    return (
      <p className="text-sm text-text-muted">
        This order has no 3D file of its own (a personalised piece is made from
        its text). Choose a product, add a file, or show photos only.
      </p>
    );
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">From the order</p>
      <div className="flex flex-wrap gap-2">
        {models.map((m) => (
          <Button
            key={m.key}
            variant="secondary"
            disabled={copy.state !== 'idle'}
            onClick={() => {
              if (m.productId) return onProduct(m.productId);
              used.current = null;
              void copy.submit(
                { intent: 'order-model', key: m.key },
                { method: 'post' },
              );
            }}
          >
            {m.label}
          </Button>
        ))}
      </div>
      {copy.state !== 'idle' && <Busy label="Copying the model…" />}
      {copy.data?.error && (
        <p role="alert" className="text-sm text-danger">
          {copy.data.error}
        </p>
      )}
    </div>
  );
}

/** What the page's action answers for `order-model`. */
interface UploadedModel {
  key?: string;
  error?: string;
}
