import {
  FLAT_PLACE_LIMITS,
  type FlatPlace,
  LIGHT_MODE_LABELS,
  type LightMode,
  type LightRole,
  logoArea,
  logoAt,
  panelOutline,
  startingPlace,
  startingRoles,
} from '@forgea/text3d/light';
import type { CustomerLogoView, ProductLightView } from '@forgea/types';
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  isSvg,
  PICTURES,
  PictureDrop,
  useOwnLogo,
} from '~/features/own-logo/own-logo-field';
import { PlaceLogo } from '~/features/placing/place-logo';
import { panelShapeOf, roleColoursOf } from './light-parts';
import type { PanelPicture, PicturePlace } from './panel-picture.client';
import { PlacePicture } from './place-picture';
import type { PanelInput } from './use-light-panel';

const MODE_HELP: Readonly<Record<LightMode, string>> = {
  WHITE:
    'One white filament: lit, your picture shows in light and shade, like a lithophane.',
  BLENDED:
    'White, magenta and gold mixed finely: lit, your picture shows in warm colours.',
  FLAT: 'Crisp shapes inlaid in the panel, each in a filament of its own: best for logos.',
};

const BUTTON =
  'rounded-md border border-border bg-surface px-2.5 py-1.5 text-sm hover:border-accent';

/**
 * "Your own panel": the customer's picture or logo made into the light panel, shown at once on
 * the 3D model (`onInput` hands what they set to the page, which makes the panel). The picture
 * stays in their browser; only the panel made from it goes with the order.
 */
export function LightMaker({
  light,
  working,
  problem,
  onInput,
}: {
  light: ProductLightView;
  working: boolean;
  problem: string | null;
  /** `waiting`: a picture was chosen, but nothing can be made from it yet, and why. */
  onInput: (input: PanelInput | null, waiting: string | null) => void;
}) {
  const id = useId();
  const panel = light.panel!;
  const shape = useMemo(() => panelShapeOf(panel), [panel]);
  const colours = useMemo(() => roleColoursOf(light), [light]);
  const offered = useMemo(
    () => light.filaments.map((f) => f.role),
    [light.filaments],
  );

  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<PanelPicture | null>(null);
  const [reading, setReading] = useState(false);
  const [readProblem, setReadProblem] = useState<string | null>(null);
  const [mode, setMode] = useState<LightMode | null>(null);
  const [place, setPlace] = useState<PicturePlace>({ x: 0, y: 0, zoom: 1 });
  const [logo, setLogo] = useState<CustomerLogoView | null>(null);
  const [roles, setRoles] = useState<LightRole[]>([]);
  const [flatPlace, setFlatPlace] = useState<FlatPlace | null>(null);
  const [flatMoved, setFlatMoved] = useState(false);

  const takeLogo = useCallback(
    (l: CustomerLogoView) => {
      setLogo(l);
      setRoles(startingRoles(l, colours));
      setFlatPlace(startingPlace(l, shape));
      setFlatMoved(false);
    },
    [colours, shape],
  );
  const own = useOwnLogo(takeLogo);

  // The picture in memory is let go when another comes, or the page is left.
  const kept = useRef<PanelPicture | null>(null);
  useEffect(() => {
    const old = kept.current;
    kept.current = picture;
    if (old && old !== picture)
      void import('./panel-picture.client').then((m) => m.dropPicture(old));
  }, [picture]);
  useEffect(
    () => () => {
      const last = kept.current;
      if (last)
        void import('./panel-picture.client').then((m) => m.dropPicture(last));
    },
    [],
  );

  const can = (m: LightMode) => panel.modes.includes(m);
  const suggested = picture
    ? picture.advice.suggested
    : file && isSvg(file)
      ? 'FLAT'
      : null;

  async function choose(f: File) {
    setReadProblem(null);
    setFile(f);
    setLogo(null);
    if (isSvg(f)) {
      setPicture(null);
      if (!can('FLAT')) {
        setReadProblem('This panel is made from pictures: use a PNG or a JPEG');
        return;
      }
      setMode('FLAT');
      void own.take(f);
      return;
    }
    if (!PICTURES.test(f.type)) {
      setReadProblem('Use a PNG, a JPEG or a WebP picture');
      return;
    }
    setReading(true);
    try {
      const { readPicture } = await import('./panel-picture.client');
      const p = await readPicture(f);
      setPicture(p);
      setPlace({ x: 0, y: 0, zoom: 1 });
      const best =
        [
          p.advice.suggested,
          'BLENDED' as const,
          'WHITE' as const,
          'FLAT' as const,
        ].find((m) => can(m)) ?? null;
      setMode(best);
      if (best === 'FLAT') void own.take(f);
    } catch {
      setReadProblem('This picture could not be read: try a PNG or a JPEG');
    } finally {
      setReading(false);
    }
  }

  function pickMode(m: LightMode) {
    setMode(m);
    if (m === 'FLAT' && !logo && file && !own.busy) void own.take(file);
  }

  function clear() {
    setFile(null);
    setPicture(null);
    setLogo(null);
    setMode(null);
    setReadProblem(null);
  }

  // What is set now, for the page to make into the panel.
  const input = useMemo((): PanelInput | null => {
    if (mode === 'FLAT')
      return logo && flatPlace
        ? { mode: 'FLAT', logo, roles, place: flatPlace }
        : null;
    if ((mode === 'WHITE' || mode === 'BLENDED') && picture)
      return { mode, picture, place };
    return null;
  }, [mode, logo, roles, flatPlace, picture, place]);
  const flatShape = useMemo(() => {
    if (!logo || !flatPlace) return [];
    const drawn = logoAt(logo, { ...flatPlace, x: 0, y: 0 });
    if (!drawn) return [];
    const hex = (i: number) =>
      colours[roles[i] ?? roles[0] ?? 'BLACK'] ?? colours.WHITE;
    return drawn.inks.length > 0
      ? drawn.inks.map((regions, i) => ({ hex: hex(i), regions }))
      : [{ hex: hex(0), regions: drawn.outline }];
  }, [logo, flatPlace, roles, colours]);
  const outline = useMemo(() => panelOutline(shape), [shape]);
  const room = useMemo(() => logoArea(shape), [shape]);

  const busy = reading || own.busy;
  // Until it can be made, the cart waits: it must never take the panel shown instead unasked.
  const waiting =
    !file || (input && !busy)
      ? null
      : busy
        ? 'Making your panel…'
        : 'Change the picture, or use the panel shown';
  useEffect(() => onInput(input, waiting), [input, waiting, onInput]);
  const error = readProblem ?? own.error ?? problem;
  const modes = panel.modes;

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="grid gap-4 rounded-lg border border-border p-4"
    >
      <div className="grid gap-1">
        <h2 id={`${id}-title`} className="font-display text-lg font-bold">
          Your own panel
        </h2>
        <p className="text-sm text-text-muted">
          Choose a photo or a logo: it becomes the panel, on the 3D view above.
          Switch the light on to see it lit. Without one, it comes with the
          panel shown.
        </p>
      </div>

      <PictureDrop
        label={file ? 'Change the picture' : 'Your picture or logo'}
        name="light-picture"
        accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
        busy={busy}
        error={error}
        hint={
          busy
            ? own.tracing
              ? 'Tracing your logo…'
              : 'Reading your picture…'
            : file
              ? `${file.name}: on your panel. Drop another to change it.`
              : 'Drop a PNG, JPEG or SVG here, or click to choose. It stays on your device: only the panel made from it is sent with your order.'
        }
        onFile={(f) => void choose(f)}
      />

      {file && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">How it is made</legend>
          {modes.map((m) => {
            const needsPicture = m !== 'FLAT' && !picture;
            return (
              <label
                key={m}
                className={`flex items-start gap-3 rounded-md border px-3 py-2 text-sm has-checked:border-accent ${
                  needsPicture ? 'opacity-60' : 'cursor-pointer'
                } border-border`}
              >
                <input
                  type="radio"
                  name={`${id}-mode`}
                  value={m}
                  autoComplete="off"
                  checked={mode === m}
                  disabled={needsPicture || busy}
                  onChange={() => pickMode(m)}
                  className="mt-1 accent-accent"
                />
                <span className="grid gap-0.5">
                  <span className="font-medium">
                    {LIGHT_MODE_LABELS[m]}
                    {suggested === m && (
                      <span className="ml-2 rounded-pill bg-accent/15 px-2 py-0.5 text-xs">
                        Suggested for this picture
                      </span>
                    )}
                  </span>
                  <span className="text-text-muted">
                    {needsPicture
                      ? 'Needs a picture (PNG or JPEG), not a drawing.'
                      : MODE_HELP[m]}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}

      {picture?.advice.needsBlueGreen && mode !== 'FLAT' && (
        <p className="rounded-md bg-surface-raised px-3 py-2 text-sm">
          Your picture has blue or green in it. Our filaments glow in white,
          gold and magenta, so those parts come out in warm tones instead.
          {mode === 'BLENDED' && can('WHITE')
            ? ' White only may suit it best.'
            : ''}
        </p>
      )}

      {picture && (mode === 'WHITE' || mode === 'BLENDED') && (
        <PlacePicture
          id={`${id}-picture`}
          url={picture.url}
          size={picture.bitmap}
          shape={shape}
          place={place}
          onPlace={setPlace}
        />
      )}

      {mode === 'FLAT' && logo && flatPlace && (
        <div className="grid gap-3">
          <PlaceLogo
            id={`${id}-logo`}
            label="Your logo on the panel"
            piece={flatPlace}
            place={{ hex: colours.WHITE, regions: outline }}
            around={[]}
            shape={flatShape}
            at={{ x: flatPlace.x, y: flatPlace.y }}
            room={room}
            size={flatPlace.size}
            stretch={flatPlace.stretch}
            min={FLAT_PLACE_LIMITS.sizeMm.min}
            max={Math.min(FLAT_PLACE_LIMITS.sizeMm.max, shape.heightMm)}
            stays="It stays on the panel, inside its rim."
            moved={flatMoved}
            onPlace={(p) => {
              setFlatPlace(p);
              setFlatMoved(true);
            }}
            onReset={() => {
              setFlatPlace(startingPlace(logo, shape));
              setFlatMoved(false);
            }}
          />
          <div className="grid gap-2 sm:grid-cols-2">
            {(logo.inks?.length ? logo.inks : [{ hex: '#000000' }]).map(
              (ink, i) => (
                <label
                  key={i}
                  className="grid min-w-0 grid-cols-1 gap-1 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="size-4 rounded-sm border border-border"
                      style={{ background: ink.hex }}
                    />
                    {logo.inks?.length
                      ? `Colour ${i + 1} of your logo`
                      : 'Your logo'}
                  </span>
                  <select
                    name={`${id}-role-${i}`}
                    autoComplete="off"
                    value={roles[i] ?? offered[0]}
                    onChange={(e) => {
                      const next = [...roles];
                      next[i] = e.currentTarget.value as LightRole;
                      setRoles(next);
                    }}
                    className="w-full min-w-0 rounded-md border border-border bg-surface px-2 py-1.5"
                  >
                    {light.filaments.map((f) => (
                      <option key={f.role} value={f.role}>
                        {f.name}
                        {f.role === 'WHITE'
                          ? ' (left out: the panel is white)'
                          : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ),
            )}
          </div>
        </div>
      )}

      {file && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span aria-live="polite" className="text-text-muted">
            {working || busy
              ? 'Making your panel…'
              : input
                ? 'Your panel is on the 3D view.'
                : ''}
          </span>
          <button type="button" className={BUTTON} onClick={clear}>
            Use the panel shown instead
          </button>
        </div>
      )}
    </section>
  );
}
