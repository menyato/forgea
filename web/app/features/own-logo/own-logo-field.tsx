import { useT } from '~/features/language/use-t';
import type { CustomerLogoView } from '@forgea/types';
import { type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { useFetcher } from 'react-router';
import type { OwnLogoResult } from '~/routes/your-logo/route';

export const PICTURES = /^image\/(png|jpeg|webp|gif)$/;
export const isSvg = (f: File) =>
  f.type === 'image/svg+xml' || /\.svg$/i.test(f.name);

/**
 * A customer's own logo made from their file: a picture is traced in their browser into an
 * outline drawing first; the API reads the drawing into the print outline and keeps only that.
 * `onLogo` gets each logo the API sends back, once.
 */
export function useOwnLogo(onLogo: (logo: CustomerLogoView) => void) {
  const fetcher = useFetcher<OwnLogoResult>();
  const [tracing, setTracing] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const handed = useRef<string | null>(null);
  const logo = fetcher.data?.logo;
  useEffect(() => {
    if (logo && handed.current !== logo.id) {
      handed.current = logo.id;
      onLogo(logo);
    }
  }, [logo, onLogo]);

  async function take(file: File) {
    setProblem(null);
    let svg: Blob;
    if (isSvg(file)) {
      svg = file;
    } else if (PICTURES.test(file.type)) {
      setTracing(true);
      try {
        const { traceImage } = await import('./trace-image.client');
        const drawn = await traceImage(file);
        if (!drawn) {
          setProblem(
            'No logo found in this picture: use one with a plain background',
          );
          return;
        }
        svg = new Blob([drawn], { type: 'image/svg+xml' });
      } catch {
        setProblem('This picture could not be read: try a PNG or a JPEG');
        return;
      } finally {
        setTracing(false);
      }
    } else {
      setProblem('Use a PNG, a JPEG or an SVG');
      return;
    }
    const form = new FormData();
    form.set('intent', 'own-logo');
    form.set('file', svg, 'logo.svg');
    void fetcher.submit(form, {
      method: 'post',
      action: '/your-logo',
      encType: 'multipart/form-data',
    });
  }

  return {
    take,
    tracing,
    busy: tracing || fetcher.state !== 'idle',
    error: problem ?? fetcher.data?.error ?? null,
    logo: logo ?? null,
  };
}

/**
 * Where a customer drops (or chooses) a file: a dashed box that is its own label. `hint` says
 * what to drop, or what is happening to the last one.
 */
export function PictureDrop({
  label,
  hint,
  accept,
  name,
  busy,
  error,
  onFile,
}: {
  label: ReactNode;
  hint: ReactNode;
  accept: string;
  name: string;
  busy: boolean;
  error: string | null;
  onFile: (file: File) => void;
}) {
  const t = useT();
  const id = useId();
  const [over, setOver] = useState(false);
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={id}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file && !busy) onFile(file);
        }}
        className={`grid cursor-pointer gap-1 rounded-md border border-dashed px-4 py-3 text-sm ${
          over ? 'border-accent bg-accent/5' : 'border-border'
        }`}
      >
        <span className="font-medium">{label}</span>
        <span className="text-text-muted">{hint}</span>
        <input
          id={id}
          name={name}
          type="file"
          accept={accept}
          autoComplete="off"
          className="sr-only"
          disabled={busy}
          onChange={(e) => {
            const file = e.currentTarget.files?.[0];
            if (file) onFile(file);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {t.message(error)}
        </p>
      )}
    </div>
  );
}

/** "Your own logo": a picture or an SVG made into the customer's own logo (`useOwnLogo`). */
export function OwnLogoField({
  label = 'Your own logo',
  onLogo,
}: {
  label?: string;
  onLogo: (logo: CustomerLogoView) => void;
}) {
  const t = useT();
  const own = useOwnLogo(onLogo);
  const [name, setName] = useState<string | null>(null);
  return (
    <PictureDrop
      label={t(label)}
      name="own-logo"
      accept=".svg,.png,.jpg,.jpeg,.webp,image/svg+xml,image/png,image/jpeg,image/webp"
      busy={own.busy}
      error={own.error}
      hint={
        own.busy
          ? own.tracing
            ? t('Tracing your logo…')
            : t('Reading your logo…')
          : own.logo && name
            ? t('{0}: on your piece. Drop another to change it.', name)
            : t(
                'Drop a PNG, JPEG or SVG here, or click to choose. A plain background works best.',
              )
      }
      onFile={(file) => {
        setName(file.name);
        void own.take(file);
      }}
    />
  );
}
