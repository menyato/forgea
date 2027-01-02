import { useT } from '~/features/language/use-t';
import {
  FLAT_PLACE_LIMITS,
  type FlatPlace,
  inkRoles,
  LIGHT_MODE_LABELS,
  type LightMode,
  logoArea,
  logoAt,
  panelOutline,
  startingInks,
  startingPlace,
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
import { LogoColours, MixColours } from './panel-colours';
import type { PanelPicture, PicturePlace } from './panel-picture.client';
import { PlacePicture } from './place-picture';
import type { PanelInput } from './use-light-panel';

const MODE_HELP: Readonly<Record<LightMode, string>> = {
  WHITE:
    'One white filament: lit, your picture shows in light and shade, like a lithophane.',
  BLENDED:
    'White mixed finely with two colours of your picture: lit, it shows in colour.',
  FLAT: 'Crisp shapes inlaid in the panel, in your logo’s own colours or any you choose.',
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
  const t = useT();
  const id = useId();
  const panel = light.panel!;
  const shape = useMemo(() => panelShapeOf(panel), [panel]);
  const white = roleColoursOf(light).WHITE;

  const [file, setFile] = useState<File | null>(null);
  const [picture, setPicture] = useState<PanelPicture | null>(null);
  const [reading, setReading] = useState(false);
  const [readProblem, setReadProblem] = useState<string | null>(null);
  const [mode, setMode] = useState<LightMode | null>(null);
  const [place, setPlace] = useState<PicturePlace>({ x: 0, y: 0, zoom: 1 });
  const [logo, setLogo] = useState<CustomerLogoView | null>(null);
  // The colours: the two a picture is mixed from, and each part of a logo's (null: white).
  const [mix, setMix] = useState<[string, string] | null>(null);
  const [inks, setInks] = useState<(string | null)[]>([]);
  const [ownInks, setOwnInks] = useState<string[]>([]);
  // The colour of a logo in one colour, as its file shows it.
  const ink = useRef<string | null>(null);
  const [flatPlace, setFlatPlace] = useState<FlatPlace | null>(null);
  const [flatMoved, setFlatMoved] = useState(false);

  const takeLogo = useCallback(
    (l: CustomerLogoView) => {
      setLogo(l);
      const starts = startingInks(l, ink.current);
      setInks(starts);
      setOwnInks([...new Set(starts.filter((h) => h !== null))]);
      setFlatPlace(startingPlace(l, shape));
      setFlatMoved(false);
    },
    [shape],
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
      const { drawingInk } = await import('./panel-picture.client');
      ink.current = await drawingInk(f);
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
      setMix(p.advice.mix);
      ink.current = p.ink;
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

  // Each part of the logo in the place its colour prints; null: more colours than it prints.
  const printed = useMemo(() => inkRoles(inks), [inks]);
  // What is set now, for the page to make into the panel.
  const input = useMemo((): PanelInput | null => {
    if (mode === 'FLAT')
      return logo && flatPlace && printed
        ? { mode: 'FLAT', logo, ...printed, place: flatPlace }
        : null;
    if (mode === 'BLENDED' && picture && mix)
      return {
        mode,
        picture,
        place,
        colours: { MAGENTA: mix[0], GOLD: mix[1] },
      };
    if (mode === 'WHITE' && picture) return { mode, picture, place };
    return null;
  }, [mode, logo, printed, flatPlace, picture, place, mix]);
  const flatShape = useMemo(() => {
    if (!logo || !flatPlace) return [];
    const drawn = logoAt(logo, { ...flatPlace, x: 0, y: 0 });
    if (!drawn) return [];
    const hex = (i: number) => inks[i] ?? white;
    return drawn.inks.length > 0
      ? drawn.inks.map((regions, i) => ({ hex: hex(i), regions }))
      : [{ hex: hex(0), regions: drawn.outline }];
  }, [logo, flatPlace, inks, white]);
  const outline = useMemo(() => panelOutline(shape), [shape]);
  const room = useMemo(() => logoArea(shape), [shape]);

  const busy = reading || own.busy;
  // Until it can be made, the cart waits: it must never take the panel shown instead unasked.
  const waiting =
    !file || (input && !busy)
      ? null
      : busy
        ? t('Making your panel…')
        : mode === 'FLAT' && logo && !printed
          ? t('Your panel has too many colours')
          : t('Change the picture, or use the panel shown');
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
          {t('Your own panel')}
        </h2>
        <p className="text-sm text-text-muted">
          {t(
            'Choose a photo or a logo: it becomes the panel, on the 3D view above. Switch the light on to see it lit. Without one, it comes with the panel shown.',
          )}
        </p>
      </div>

      <PictureDrop
        label={file ? t('Change the picture') : t('Your picture or logo')}
        name="light-picture"
        accept=".png,.jpg,.jpeg,.webp,.svg,image/png,image/jpeg,image/webp,image/svg+xml"
        busy={busy}
        error={error}
        hint={
          busy
            ? own.tracing
              ? t('Tracing your logo…')
              : t('Reading your picture…')
            : file
              ? t('{0}: on your panel. Drop another to change it.', file.name)
              : t(
                  'Drop a PNG, JPEG or SVG here, or click to choose. It stays on your device: only the panel made from it is sent with your order.',
                )
        }
        onFile={(f) => void choose(f)}
      />

      {file && (
        <fieldset className="grid gap-2">
          <legend className="mb-1 text-sm font-medium">
            {t('How it is made')}
          </legend>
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
                    {t(LIGHT_MODE_LABELS[m])}
                    {suggested === m && (
                      <span className="ms-2 rounded-pill bg-accent/15 px-2 py-0.5 text-xs">
                        {t('Suggested for this picture')}
                      </span>
                    )}
                  </span>
                  <span className="text-text-muted">
                    {needsPicture
                      ? t('Needs a picture (PNG or JPEG), not a drawing.')
                      : t(MODE_HELP[m])}
                  </span>
                </span>
              </label>
            );
          })}
        </fieldset>
      )}

      {picture?.advice.moreColours && mode === 'BLENDED' && (
        <p className="rounded-md bg-surface-raised px-3 py-2 text-sm">
          {t(
            'Your picture has more colours than two can mix: some come out as the nearest colour the two make. The 3D view shows how.',
          )}
        </p>
      )}

      {picture && mode === 'BLENDED' && mix && (
        <MixColours
          id={id}
          mix={mix}
          best={picture.advice.mix}
          onMix={setMix}
        />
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
            label={t('Your logo on the panel')}
            piece={flatPlace}
            place={{ hex: white, regions: outline }}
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
          <LogoColours
            id={id}
            inks={inks}
            own={ownInks}
            tooMany={!printed}
            onInks={setInks}
          />
        </div>
      )}

      {file && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span aria-live="polite" className="text-text-muted">
            {working || busy
              ? t('Making your panel…')
              : input
                ? t('Your panel is on the 3D view.')
                : ''}
          </span>
          <button type="button" className={BUTTON} onClick={clear}>
            {t('Use the panel shown instead')}
          </button>
        </div>
      )}
    </section>
  );
}
