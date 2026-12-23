import type { AdminShowcaseDetail, ShowcaseProduct } from '@forgea/types';
import {
  SHOWCASE_CLIENT_MAX_LENGTH,
  SHOWCASE_IMAGES_MAX,
  SHOWCASE_ORDER_MAX,
  SHOWCASE_STORY_MAX_LENGTH,
  SHOWCASE_TITLE_MAX_LENGTH,
} from '@forgea/validation/constants';
import { useCallback, useEffect, useId, useState } from 'react';
import { useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { SaveResult } from '~/features/admin/staff.server';
import type { UploadResult } from '~/routes/admin.products.$id/route';
import { ModelViewer } from '~/features/model-viewer/model-viewer';
import { slugify } from '~/lib/slugify';
import { ImagesField } from '~/routes/admin.products.$id/images-field';
import { cleanPhoto } from '~/lib/clean-photo.client';
import { OrderModels, OrderPicture } from './from-order';

/**
 * A showcase page's form (new or existing): its words, what the client gave, the model made of
 * it and photos of the print. The pictures and the model are uploaded as they are added; they
 * join the page when it is saved.
 */
export function ShowcaseForm({
  item,
  products,
}: {
  item?: AdminShowcaseDetail;
  products: readonly ShowcaseProduct[];
}) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  // The uploads are forms of their own, below this one (HTML has no nesting): the Save button
  // at the end names it.
  const form = useId();
  const [title, setTitle] = useState(item?.title ?? '');
  const [slug, setSlug] = useState(item?.slug ?? '');
  const [slugEdited, setSlugEdited] = useState(item !== undefined);
  const [clientName, setClientName] = useState(item?.clientName ?? '');
  const [nameShown, setNameShown] = useState(item?.clientNameShown ?? false);
  const [before, setBefore] = useState(item?.beforeImageKeys ?? []);
  const [photos, setPhotos] = useState(item?.photoKeys ?? []);
  const [productId, setProductId] = useState(item?.productId ?? '');
  const [fileKey, setFileKey] = useState<string | null>(
    item?.modelFileKey ?? null,
  );
  const addBefore = useCallback(
    (key: string) =>
      setBefore((keys) =>
        keys.length < SHOWCASE_IMAGES_MAX ? [...keys, key] : keys,
      ),
    [],
  );
  // Just started from an order: the customer's pictures come in by themselves.
  const fresh =
    item !== undefined &&
    item.story === '' &&
    item.beforeImageKeys.length === 0;
  const product = products.find((p) => p.id === productId);
  const modelKey = productId ? (product?.modelKey ?? null) : fileKey;

  return (
    <div className="grid grid-cols-1 gap-4">
      <fetcher.Form id={form} method="post">
        <input
          type="hidden"
          name="beforeImageKeys"
          value={JSON.stringify(before)}
        />
        <input type="hidden" name="photoKeys" value={JSON.stringify(photos)} />
        <input type="hidden" name="productId" value={productId} />
        <input
          type="hidden"
          name="modelFileKey"
          value={productId ? '' : (fileKey ?? '')}
        />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Panel title="What it says">
            <Field
              label="Title"
              name="title"
              required
              maxLength={SHOWCASE_TITLE_MAX_LENGTH}
              value={title}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setTitle(v);
                if (!slugEdited) setSlug(slugify(v));
              }}
              error={errors['title']}
              hint="E.g. Smart Cane Stick"
            />
            <Field
              label="Web address"
              name="slug"
              required
              value={slug}
              onChange={(e) => {
                setSlug(e.currentTarget.value);
                setSlugEdited(true);
              }}
              error={errors['slug']}
              hint={`/showcase/${slug || '…'}`}
            />
            <TextAreaField
              label="Story"
              name="story"
              required
              rows={8}
              maxLength={SHOWCASE_STORY_MAX_LENGTH}
              defaultValue={item?.story}
              error={errors['story']}
              hint="What they brought, what it had to do, what we made of it. Leave the client’s name out of it unless they agreed."
            />
          </Panel>
          <Panel title="Who sees it" className="content-start">
            <Field
              label="Client (optional, the studio’s note)"
              name="clientName"
              maxLength={SHOWCASE_CLIENT_MAX_LENGTH}
              value={clientName}
              onChange={(e) => {
                setClientName(e.currentTarget.value);
                if (!e.currentTarget.value.trim()) setNameShown(false);
              }}
              error={errors['clientName']}
              hint="Visitors never see it unless you tick the next box"
            />
            <CheckboxField
              label="The client agreed to be named"
              name="clientNameShown"
              checked={nameShown}
              disabled={!clientName.trim()}
              onChange={(e) => setNameShown(e.currentTarget.checked)}
              hint="Shows “Made for …” on the page"
            />
            <Field
              label="Place on the page"
              name="sortOrder"
              type="number"
              min={0}
              max={SHOWCASE_ORDER_MAX}
              required
              defaultValue={item?.sortOrder ?? 0}
              error={errors['sortOrder']}
              hint="Lowest first; the newest first among equals"
            />
            <CheckboxField
              label="Published"
              name="published"
              defaultChecked={item?.published ?? false}
              hint="Anyone can see it. It needs what the client gave, and its model or a photo of the print."
            />
          </Panel>
        </div>
      </fetcher.Form>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Panel title="What the client gave" className="content-start">
          <p className="text-sm text-text-muted">
            Their picture, sketch or screenshot. Each is drawn again before it
            is sent, so nothing a camera wrote into it (where it was taken) goes
            online. Check that it shows no name, face or phone number.
          </p>
          {item?.order && item.order.pictures.length > 0 && (
            <div className="grid gap-2">
              <p className="text-sm font-medium">Sent with the order</p>
              <ul className="flex flex-wrap gap-3">
                {item.order.pictures.map((source) => (
                  <OrderPicture
                    key={source}
                    source={source}
                    auto={fresh}
                    onAdd={addBefore}
                  />
                ))}
              </ul>
            </div>
          )}
          {item?.order && item.order.pictures.length === 0 && (
            <p className="text-sm">
              The order came with no picture (a 3D file, or nothing): add a
              screenshot of what they gave.
            </p>
          )}
          <ImagesField
            keys={before}
            onChange={setBefore}
            max={SHOWCASE_IMAGES_MAX}
            label="Add their picture (PNG, JPEG or WebP)"
            prepare={cleanPhoto}
          />
        </Panel>
        <Panel title="Photos of the print" className="content-start">
          <ImagesField
            keys={photos}
            onChange={setPhotos}
            max={SHOWCASE_IMAGES_MAX}
            prepare={cleanPhoto}
          />
        </Panel>
      </div>
      <Panel title="Our 3D model">
        {item?.order && (
          <OrderModels
            models={item.order.models}
            onFile={(key) => {
              setProductId('');
              setFileKey(key);
            }}
            onProduct={setProductId}
          />
        )}
        <SelectField
          label="Show the model of"
          name="modelFrom"
          value={productId}
          onChange={(e) => setProductId(e.currentTarget.value)}
          hint="A studio-only product gives its model and stays studio only: never in the shop, never quoted. Visitors turn the model in 3D; its file is never sent."
        >
          <option value="">A file of its own, or none</option>
          {products.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
              {p.studioOnly ? ' (studio only)' : ''}
            </option>
          ))}
        </SelectField>
        {modelKey && (
          <ModelViewer
            modelKey={modelKey}
            label={title || 'the piece'}
            className="max-h-[28rem] rounded-lg border border-border"
          />
        )}
        {!productId && <ModelUpload modelKey={fileKey} onKey={setFileKey} />}
      </Panel>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" form={form} disabled={fetcher.state !== 'idle'}>
          {item ? 'Save' : 'Add to the showcase'}
        </Button>
        <SaveStatus state={fetcher.state} result={fetcher.data} />
      </div>
    </div>
  );
}

/** A model of its own: STL, GLB or 3MF. */
function ModelUpload({
  modelKey,
  onKey,
}: {
  modelKey: string | null;
  onKey: (key: string | null) => void;
}) {
  const upload = useFetcher<UploadResult>();
  const uploaded = upload.data?.uploaded;
  useEffect(() => {
    if (uploaded) onKey(uploaded.key);
  }, [uploaded, onKey]);
  return (
    <>
      <upload.Form
        method="post"
        encType="multipart/form-data"
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="intent" value="upload-model" />
        <label className="grid min-w-0 gap-1.5 text-sm font-medium">
          {modelKey
            ? 'Replace the model'
            : '3D model (STL, GLB or 3MF, up to 100 MB)'}
          <input
            type="file"
            name="file"
            accept=".stl,.glb,.3mf,model/stl,model/gltf-binary,model/3mf"
            required
            className="w-full min-w-0 text-sm"
          />
        </label>
        <Button
          type="submit"
          variant="secondary"
          disabled={upload.state !== 'idle'}
        >
          {upload.state !== 'idle' ? <Busy label="Uploading…" /> : 'Upload'}
        </Button>
        {modelKey && (
          <Button variant="quiet" onClick={() => onKey(null)}>
            Remove model
          </Button>
        )}
      </upload.Form>
      {upload.data?.error && (
        <p role="alert" className="text-sm text-danger">
          {upload.data.error}
        </p>
      )}
    </>
  );
}
