import type { MaterialView, ProductSizeView } from '@forgea/types';
import { useEffect, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button } from '~/components/ui/button';
import { SelectField } from '~/components/ui/field';
import { Swatch } from '~/features/stock/stock-ui';
import { formatHours } from '~/lib/duration';
import type { PrintFilesResult, UploadResult } from './route';

/**
 * What makes a size a variant ("All silver", "1.30 m"): its own material and its own sliced
 * file. The file is read at once (grams, time, colours and the filament each was sliced for):
 * its numbers become the variant's, and on saving the API links each colour to the reel that
 * prints it, so the variant has its own price everywhere (shop, quotations, orders).
 */
export function VariantFile({
  index,
  size,
  materials,
  productMaterialId,
  onChange,
}: {
  index: number;
  size: ProductSizeView;
  materials: readonly MaterialView[];
  productMaterialId: string;
  onChange: (patch: Partial<ProductSizeView>) => void;
}) {
  const upload = useFetcher<UploadResult>();
  const reader = useFetcher<PrintFilesResult>();
  const waiting = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState(false);
  const materialId = size.materialId ?? productMaterialId;
  const fileKey = size.printFile?.fileKey ?? null;

  // A new upload is read in the variant's material.
  const uploaded = upload.data?.uploaded;
  const { submit } = reader;
  useEffect(() => {
    if (!uploaded || !waiting.current || !materialId) return;
    waiting.current = false;
    void submit(
      {
        intent: 'print-files',
        files: JSON.stringify([
          { key: uploaded.key, name: `Variant ${index + 1}` },
        ]),
        materialId,
      },
      { method: 'post' },
    );
  }, [uploaded, materialId, index, submit]);

  // What the file says becomes the variant's numbers.
  const read = reader.data?.total?.files[0];
  const applied = useRef<string | null>(null);
  useEffect(() => {
    if (!read || applied.current === read.fileKey) return;
    applied.current = read.fileKey;
    onChange({
      grams: read.grams,
      printHours: read.printHours,
      printFile: {
        fileKey: read.fileKey,
        materialId,
        sliced: true,
        grams: read.grams,
        printHours: read.printHours,
        colours: read.colours.map((c) => ({
          colour: c.colour,
          hex: c.hex,
          grams: c.grams,
          ...(c.type ? { type: c.type } : {}),
        })),
      },
      colours: undefined,
    });
  }, [read, materialId, onChange]);

  const colours =
    size.printFile?.colours.map((c) => ({
      key: c.hex,
      hex: c.hex,
      grams: c.grams,
      name: c.colour.startsWith('#') ? c.hex : c.colour,
      type: c.type ?? null,
      reel:
        size.colours?.find((x) => x.hex === c.hex.toLowerCase())?.reel ?? null,
    })) ?? [];

  return (
    <div className="grid gap-3 rounded-md bg-surface p-3 text-sm">
      <SelectField
        label="Material"
        name={`sizes-${index}-material`}
        value={size.materialId ?? ''}
        onChange={(e) =>
          onChange({ materialId: e.currentTarget.value || null })
        }
      >
        <option value="">Same as the product</option>
        {materials
          .filter((m) => m.active || m.id === size.materialId)
          .map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
      </SelectField>

      {fileKey ? (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              <span className="font-medium">Its sliced file:</span>{' '}
              <strong className="tabular-nums">
                {size.printFile!.grams} g
              </strong>
              ,{' '}
              <strong className="tabular-nums">
                {formatHours(size.printFile!.printHours)}
              </strong>
            </p>
            <span className="flex gap-3">
              <a href={`/media/${fileKey}`} download className="underline">
                Download
              </a>
              <Button
                variant="quiet"
                className="px-2 py-0.5"
                onClick={() => onChange({ printFile: null, colours: [] })}
                aria-label={`Remove the file of ${size.label}`}
              >
                Remove
              </Button>
            </span>
          </div>
          {colours.length > 0 && (
            <ul
              aria-label={`Colours of ${size.label}`}
              className="flex flex-wrap gap-x-4 gap-y-1"
            >
              {colours.map((c) => (
                <li key={c.key} className="flex items-center gap-1.5">
                  <Swatch hex={c.hex} />
                  <span className="tabular-nums">{c.grams} g</span>
                  <span className="text-text-muted">
                    {c.reel ?? c.name}
                    {c.type ? ` (${c.type})` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-text-muted">
            Its grams and time are the slicer&apos;s. Saved, each colour is
            priced and taken from the spool that prints it.
          </p>
        </div>
      ) : (
        // No form of its own: it sits inside the product's form (a form inside a form makes
        // the browser send the outer one), so the file is sent from here.
        <div className="flex flex-wrap items-end gap-3">
          <label className="grid gap-1.5 font-medium">
            Its own sliced file (.gcode.3mf)
            <input
              ref={picker}
              type="file"
              id={`sizes-${index}-file`}
              accept=".3mf,model/3mf"
              autoComplete="off"
              className="text-sm"
              onChange={(e) => setChosen(!!e.currentTarget.files?.length)}
            />
          </label>
          <Button
            type="button"
            variant="secondary"
            disabled={
              !chosen || upload.state !== 'idle' || reader.state !== 'idle'
            }
            onClick={() => {
              const file = picker.current?.files?.[0];
              if (!file) return;
              const form = new FormData();
              form.set('intent', 'upload-model');
              form.set('file', file, file.name);
              waiting.current = true;
              void upload.submit(form, {
                method: 'post',
                encType: 'multipart/form-data',
              });
            }}
          >
            {upload.state !== 'idle' ? (
              <Busy label="Uploading…" />
            ) : reader.state !== 'idle' ? (
              <Busy label="Reading the file…" />
            ) : (
              'Add the file'
            )}
          </Button>
        </div>
      )}
      {(upload.data?.error ?? reader.data?.error) && (
        <p role="alert" className="text-danger">
          {upload.data?.error ?? reader.data?.error}
        </p>
      )}
    </div>
  );
}
