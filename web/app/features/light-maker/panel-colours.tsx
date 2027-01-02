import { useT } from '~/features/language/use-t';
import { COLOUR_ROLES, colourName } from '@forgea/text3d/light';
import { Swatch } from '~/components/ui/swatch';

/** White, as the panel is: what a colour input shows for a part left white. */
const PANEL_WHITE = '#f2f2ee';

const CHOICE =
  'inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2 py-1 text-xs hover:border-accent aria-pressed:border-accent';

/** One colour of the panel: any colour, or one press on those of their logo or picture. */
function ColourChoice({
  name,
  label,
  value,
  palette,
  whiteToo,
  onChange,
}: {
  name: string;
  label: string;
  /** #rrggbb; null: left white. */
  value: string | null;
  palette: readonly string[];
  whiteToo: boolean;
  onChange: (hex: string | null) => void;
}) {
  const t = useT();
  return (
    <div
      role="group"
      aria-label={label}
      className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2"
    >
      <label className="flex min-w-0 items-center gap-2 text-sm">
        <input
          type="color"
          name={name}
          autoComplete="off"
          value={value ?? PANEL_WHITE}
          onChange={(e) => onChange(e.currentTarget.value.toLowerCase())}
          className="h-9 w-12 shrink-0 cursor-pointer rounded-md border border-border bg-surface"
        />
        <span className="grid">
          {label}
          <span className="text-xs text-text-muted">
            {value ? colourName(value) : t('Left white')}
          </span>
        </span>
      </label>
      <span className="flex flex-wrap gap-1.5">
        {palette.map((hex) => (
          <button
            key={hex}
            type="button"
            aria-pressed={value === hex}
            onClick={() => onChange(hex)}
            className={CHOICE}
          >
            <Swatch hex={hex} />
            {colourName(hex)}
          </button>
        ))}
        {whiteToo && (
          <button
            type="button"
            aria-pressed={value === null}
            onClick={() => onChange(null)}
            className={CHOICE}
          >
            <Swatch hex={PANEL_WHITE} />
            {t('Leave it white')}
          </button>
        )}
      </span>
    </div>
  );
}

const CLOSE_MATCH =
  'We print with the filament closest to each colour. How it glows is a close estimate.';

/** The colours of a logo inlaid in the panel: each starts as the logo's own. */
export function LogoColours({
  id,
  inks,
  own,
  tooMany,
  onInks,
}: {
  id: string;
  /** The colour chosen for each part of the logo; null: left white. */
  inks: readonly (string | null)[];
  /** The logo's own colours, offered for every part. */
  own: readonly string[];
  /** More colours than the panel prints. */
  tooMany: boolean;
  onInks: (inks: (string | null)[]) => void;
}) {
  const t = useT();
  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="mb-2 text-sm font-medium">{t('Its colours')}</legend>
      {inks.map((ink, i) => (
        <ColourChoice
          key={i}
          name={`${id}-ink-${i}`}
          label={
            inks.length > 1
              ? t('Colour {0} of your logo', i + 1)
              : t('Your logo')
          }
          value={ink}
          palette={own}
          whiteToo={inks.length > 1}
          onChange={(hex) => onInks(inks.map((h, j) => (j === i ? hex : h)))}
        />
      ))}
      {tooMany && (
        <p role="alert" className="text-sm text-danger">
          {t.rich(
            'A panel prints in white and {0} colours: give two parts of your logo the same colour.',
            COLOUR_ROLES.length,
          )}
        </p>
      )}
      <p className="text-xs text-text-muted">{t(CLOSE_MATCH)}</p>
    </fieldset>
  );
}

/** The two colours a picture is mixed from: they start as the ones that show it best. */
export function MixColours({
  id,
  mix,
  best,
  onMix,
}: {
  id: string;
  mix: readonly [string, string];
  best: readonly [string, string];
  onMix: (mix: [string, string]) => void;
}) {
  const t = useT();
  return (
    <fieldset className="grid min-w-0 gap-3">
      <legend className="mb-2 text-sm font-medium">
        {t('Mixed from these two colours')}
      </legend>
      <ColourChoice
        name={`${id}-mix-0`}
        label={t('First colour')}
        value={mix[0]}
        palette={[best[0]]}
        whiteToo={false}
        onChange={(hex) => onMix([hex ?? best[0], mix[1]])}
      />
      <ColourChoice
        name={`${id}-mix-1`}
        label={t('Second colour')}
        value={mix[1]}
        palette={[best[1]]}
        whiteToo={false}
        onChange={(hex) => onMix([mix[0], hex ?? best[1]])}
      />
      <p className="text-xs text-text-muted">
        {t('They come from your picture; change them to change its mood.')}{' '}
        {t(CLOSE_MATCH)}
      </p>
    </fieldset>
  );
}
