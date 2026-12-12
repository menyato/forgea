import {
  clientColourNames,
  type PrintFile,
  type QuotationPrintFileView,
} from '@forgea/types';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button } from '~/components/ui/button';
import { Swatch } from '~/components/ui/swatch';
import { formatHours } from '~/lib/duration';

export type PrintFileResult =
  | { file: QuotationPrintFileView; error?: undefined }
  | { file?: undefined; error: string };

/**
 * A quotation line made from a 3D file (a Bambu Studio 3MF, sliced or not): upload it and the
 * API reads what one piece takes, its size and its price in the shop's pricing, which fill the
 * line (the price stays the team's to change). The order made from the line takes the file's
 * grams per colour from stock, and the studio downloads the file from the order. A colour the
 * client sends themselves ("They send it") is read again without its filament's cost; the
 * order takes none of it and the quotation tells them how much to send.
 */
export function LinePrintFile({
  index,
  printFile,
  customRequestId,
  onRead,
  onRemove,
}: {
  index: number;
  printFile: PrintFile | null;
  /** The request the quotation answers: its own file may be read. */
  customRequestId: string | null;
  onRead: (file: QuotationPrintFileView) => void;
  onRemove: () => void;
}) {
  const reader = useFetcher<PrintFileResult>();
  const read = reader.data?.file;
  /** The client's colours just ticked, shown at once while the file is read again with them. */
  const [asked, setAsked] = useState<string[] | null>(null);
  useEffect(() => {
    if (reader.data?.file) onRead(reader.data.file);
    // The answer (or its refusal) says what is ticked from now on.
    setAsked(null);
    // Only when a new answer arrives.
  }, [reader.data]);
  const busy = reader.state !== 'idle';
  const theirs = asked ?? (printFile ? clientColourNames(printFile) : []);
  /** Reads the file again: in another material, or with other colours from the client. */
  const reread = (change: { materialId?: string; clientColours?: string[] }) =>
    printFile &&
    void reader.submit(
      {
        intent: 'print-file',
        key: printFile.fileKey,
        materialId: change.materialId ?? printFile.materialId,
        clientColours: JSON.stringify(
          change.clientColours ?? clientColourNames(printFile),
        ),
        ...(customRequestId ? { customRequestId } : {}),
      },
      { method: 'post' },
    );

  return (
    <div className="grid gap-2 sm:col-span-full">
      {printFile ? (
        <div className="grid gap-2 rounded-md bg-background p-3 text-sm">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">From a 3D file:</span>
            <span>
              {printFile.grams} g, {formatHours(printFile.printHours)} a piece{' '}
              <span className="text-text-muted">
                {printFile.sliced ? '(from the slicer)' : '(estimated)'}
              </span>
            </span>
            {read && read.materials.length > 1 && (
              <label className="flex items-center gap-2">
                in
                <select
                  id={`line-${index}-print-material`}
                  name={`line-${index}-print-material`}
                  autoComplete="off"
                  value={printFile.materialId}
                  disabled={busy}
                  onChange={(e) =>
                    reread({ materialId: e.currentTarget.value })
                  }
                  className="rounded-md border border-border bg-surface px-2 py-1"
                >
                  {read.materials.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.code})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button variant="quiet" onClick={onRemove}>
              Remove the file
            </Button>
          </p>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {printFile.colours.map((c, j) => (
              <li key={c.hex} className="flex items-center gap-1.5">
                <Swatch hex={c.hex} />
                {c.colour} · {c.grams} g
                <label className="ml-1 flex items-center gap-1 text-text-muted">
                  <input
                    type="checkbox"
                    id={`line-${index}-client-${j}`}
                    name={`line-${index}-client-${j}`}
                    autoComplete="off"
                    checked={theirs.includes(c.colour)}
                    disabled={busy}
                    onChange={(e) => {
                      const now = theirs.filter((n) => n !== c.colour);
                      const next = e.currentTarget.checked
                        ? [...now, c.colour]
                        : now;
                      setAsked(next);
                      reread({ clientColours: next });
                    }}
                  />
                  they send it
                </label>
              </li>
            ))}
          </ul>
          {theirs.length > 0 && (
            <p className="text-text-muted">
              Ticked colours are the client&apos;s own filament: not charged
              (the price above is read again without them), never taken from
              stock, and the quotation tells them how much to send.
            </p>
          )}
        </div>
      ) : (
        // Inside the quotation's own form: the file goes up on its own, not as a nested form.
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid gap-1 text-sm font-medium">
            3D file for this line (3MF, STL or GLB; optional)
            <input
              id={`line-${index}-print-file`}
              name={`line-${index}-print-file`}
              type="file"
              autoComplete="off"
              accept=".3mf,.stl,.glb,model/3mf,model/stl,model/gltf-binary"
              disabled={busy}
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                if (!file) return;
                const body = new FormData();
                body.set('intent', 'print-file');
                body.set('file', file, file.name);
                void reader.submit(body, {
                  method: 'post',
                  encType: 'multipart/form-data',
                });
              }}
              className="text-sm"
            />
          </label>
          {busy && <Busy label="Reading the file…" />}
        </div>
      )}
      {reader.data?.error && (
        <p role="alert" className="text-sm text-danger">
          {reader.data.error}
        </p>
      )}
    </div>
  );
}
