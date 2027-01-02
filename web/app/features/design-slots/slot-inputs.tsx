import { useT } from '~/features/language/use-t';
import type { MovableSlot } from '@forgea/text3d';
import type { SlotChoice } from '@forgea/text3d/design';
import { nearestColour, SLOT_LIMITS, slotState } from '@forgea/text3d/design';
import type { CustomerLogoView, ProductSlotsOffer } from '@forgea/types';
import { PlaceLogo } from '~/features/placing/place-logo';
import { OwnLogoField } from '~/features/own-logo/own-logo-field';
import {
  fontFamilyOf,
  useFontFaces,
} from '~/features/text-studio/use-font-faces';

/**
 * What a customer may change on a product's text and logos: the owner's editable slots only
 * (their text, font and colour; a logo on or off, or their own logo instead). The rest prints
 * as the owner set it.
 */
export function SlotInputs({
  offer,
  choices,
  movable,
  onChange,
  onLogo,
}: {
  offer: ProductSlotsOffer;
  /** The text and logos as they sit now, which the customer may move and size. */
  movable: readonly MovableSlot[];
  choices: Readonly<Record<string, SlotChoice>>;
  onChange: (next: Record<string, SlotChoice>) => void;
  /** A logo the customer brought: the page shows it in 3D. */
  onLogo: (logo: CustomerLogoView) => void;
}) {
  const t = useT();
  useFontFaces(offer.fonts);
  const editable = offer.slots.filter((s) => s.editable);
  if (editable.length === 0) return null;
  const set = (id: string, patch: SlotChoice) =>
    onChange({ ...choices, [id]: { ...choices[id], ...patch } });
  return (
    <section aria-labelledby="personalise" className="grid gap-4">
      <h2 id="personalise" className="font-display text-lg font-bold">
        {t('Make it yours')}
      </h2>
      {editable.map((s) => {
        const state = slotState(s, choices[s.id]);
        const field = `slot-${s.id}`;
        return (
          <fieldset key={s.id} className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">{t(s.label)}</legend>
            {s.kind === 'TEXT' ? (
              <>
                <input
                  id={field}
                  name={field}
                  aria-label={t(s.label)}
                  autoComplete="off"
                  maxLength={s.maxChars ?? 40}
                  placeholder={s.defaultText || t('Type it here')}
                  value={choices[s.id]?.text ?? s.defaultText ?? ''}
                  onChange={(e) => set(s.id, { text: e.currentTarget.value })}
                  // Its starting text is selected: typing replaces it (it may already be as
                  // long as the place allows).
                  onFocus={(e) => e.currentTarget.select()}
                  className="rounded-md border border-border bg-surface px-3 py-2"
                />
                {offer.fonts.length > 1 && (
                  <select
                    id={`${field}-font`}
                    name={`${field}-font`}
                    aria-label={t('{0}: font', t(s.label))}
                    autoComplete="off"
                    value={state.fontId}
                    onChange={(e) =>
                      set(s.id, { fontId: e.currentTarget.value })
                    }
                    className="rounded-md border border-border bg-surface px-3 py-2"
                    style={{ fontFamily: fontFamilyOf(state.fontId) }}
                  >
                    {offer.fonts.map((f) => (
                      <option
                        key={f.id}
                        value={f.id}
                        style={{ fontFamily: fontFamilyOf(f.id) }}
                      >
                        {f.name}
                      </option>
                    ))}
                  </select>
                )}
              </>
            ) : (
              <>
                {s.logoChoices?.length ? (
                  <div
                    role="radiogroup"
                    aria-label={t('{0}: which one', t(s.label))}
                    className="grid grid-cols-4 gap-2 sm:grid-cols-6"
                  >
                    {s.logoChoices.map((id) => {
                      const logo = offer.logos.find((l) => l.id === id);
                      if (!logo) return null;
                      const chosen = state.logoId === id && state.on;
                      return (
                        <button
                          key={id}
                          type="button"
                          role="radio"
                          aria-checked={chosen}
                          aria-label={t(logo.name ?? 'Logo')}
                          title={logo.name && t(logo.name)}
                          onClick={() => {
                            // A studio logo starts in the place's colour (or its own colours).
                            const { logoColours: _old, ...rest } =
                              choices[s.id] ?? {};
                            void _old;
                            onChange({
                              ...choices,
                              [s.id]: {
                                ...rest,
                                logoId: id,
                                on: true,
                                ...(logo.inks?.length
                                  ? {
                                      logoColours: logo.inks.map(
                                        (ink) =>
                                          nearestColour(ink.hex, offer.colours)
                                            ?.id ?? state.colour,
                                      ),
                                    }
                                  : {}),
                              },
                            });
                          }}
                          className={`grid aspect-square place-items-center rounded-md border p-2 text-text ${
                            chosen
                              ? 'border-accent bg-accent/10'
                              : 'border-border hover:border-text-muted'
                          }`}
                        >
                          <LogoOutline outline={logo.outline} />
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {state.logoId && (
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      id={field}
                      name={field}
                      type="checkbox"
                      checked={state.on}
                      onChange={(e) =>
                        set(s.id, { on: e.currentTarget.checked })
                      }
                    />
                    {t('Show the logo')}
                  </label>
                )}
                <OwnLogoField
                  label={
                    s.logoId
                      ? t('Or put your own logo here')
                      : t('Add your logo')
                  }
                  onLogo={(logo) => {
                    onLogo(logo);
                    // A logo in colours starts in them, each the closest filament.
                    const logoColours = logo.inks?.map(
                      (ink) =>
                        nearestColour(ink.hex, offer.colours)?.id ??
                        state.colour,
                    );
                    set(s.id, {
                      logoId: logo.id,
                      on: true,
                      logoColours,
                    });
                  }}
                />
                <LogoColours
                  field={field}
                  label={t(s.label)}
                  inks={
                    offer.logos.find((l) => l.id === state.logoId)?.inks ?? null
                  }
                  colours={offer.colours}
                  chosen={state.logoColours}
                  fallback={state.colour}
                  onChange={(logoColours) => set(s.id, { logoColours })}
                />
              </>
            )}
            <SlotPlaced
              field={field}
              label={t(s.label)}
              what={s.kind === 'TEXT' ? 'text' : 'logo'}
              movable={
                state.on ? movable.find((m) => m.slotId === s.id) : undefined
              }
              colours={offer.colours}
              moved={choices[s.id]?.place !== undefined}
              onPlace={(place) => set(s.id, { place })}
              onFace={(face) => {
                const {
                  place: _moved,
                  face: _was,
                  ...rest
                } = choices[s.id] ?? {};
                void [_moved, _was];
                onChange({
                  ...choices,
                  [s.id]: face === s.id ? rest : { ...rest, face },
                });
              }}
              onReset={() => {
                const { place: _moved, ...rest } = choices[s.id] ?? {};
                void _moved;
                onChange({ ...choices, [s.id]: rest });
              }}
            />
            {offer.colours.length > 1 && !state.logoColours?.length && (
              <div
                role="radiogroup"
                aria-label={t('{0}: colour', t(s.label))}
                className="flex flex-wrap gap-2"
              >
                {offer.colours.map((c) => (
                  <label
                    key={c.id}
                    className={`flex cursor-pointer items-center gap-1.5 rounded-pill border px-2.5 py-1 text-sm ${
                      state.colour === c.id ? 'border-accent' : 'border-border'
                    }`}
                  >
                    <input
                      type="radio"
                      name={`${field}-colour`}
                      value={c.id}
                      checked={state.colour === c.id}
                      onChange={() => set(s.id, { colour: c.id })}
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className="size-4 rounded-full border border-border"
                      style={{ backgroundColor: c.swatchHex ?? undefined }}
                    />
                    {t(c.label)}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        );
      })}
    </section>
  );
}

/** Where a text or logo is on its place: dragged and sized, kept inside it (as it prints). */
function SlotPlaced({
  field,
  label,
  what,
  movable: m,
  colours,
  moved,
  onPlace,
  onFace,
  onReset,
}: {
  field: string;
  label: string;
  what: 'text' | 'logo';
  movable: MovableSlot | undefined;
  colours: ProductSlotsOffer['colours'];
  moved: boolean;
  onPlace: (place: NonNullable<SlotChoice['place']>) => void;
  /** Moved to another face (the place whose face it is; its own id: back home). */
  onFace: (face: string) => void;
  onReset: () => void;
}) {
  const t = useT();
  if (!m) return null;
  const hex = (id: string) =>
    colours.find((c) => c.id === id)?.swatchHex ?? '#888888';
  const painted = (parts: MovableSlot['shape']) =>
    parts.map((p) => ({ hex: hex(p.colour), regions: p.regions }));
  return (
    <>
      {m.faces.length > 1 && (
        <label className="grid gap-1 text-sm">
          <span className="text-text-muted">{t('Which side it is on')}</span>
          <select
            id={`${field}-face`}
            name={`${field}-face`}
            autoComplete="off"
            value={m.onFace}
            onChange={(e) => onFace(e.currentTarget.value)}
            className="rounded-md border border-border bg-surface px-3 py-2"
          >
            {m.faces.map((f) => (
              <option key={f.id} value={f.id}>
                {f.id === m.slotId
                  ? t('Its own place')
                  : t('With “{0}”', f.label)}
              </option>
            ))}
          </select>
        </label>
      )}
      <PlaceLogo
        id={field}
        label={label}
        what={what}
        piece={m}
        place={{ hex: undefined, regions: m.face }}
        around={[
          // What stands in front of it: seen, and kept clear of.
          ...(m.blocked.length
            ? [{ hex: 'var(--forgea-color-border)', regions: m.blocked }]
            : []),
          ...painted(m.others),
        ]}
        shape={painted(m.shape)}
        at={m.at}
        room={m.room}
        reach={m.reach}
        half={m.half}
        stays={
          m.blocked.length
            ? 'It stays on its place, clear of the parts in front of it (grey); in a tight spot it is made smaller.'
            : 'It stays inside its place.'
        }
        size={m.at.size}
        stretch={m.at.stretch}
        min={SLOT_LIMITS.minHeightMm}
        max={m.maxSize}
        moved={moved}
        onPlace={onPlace}
        onReset={onReset}
      />
    </>
  );
}

/**
 * A logo in more than one colour: print it in its own colours (a filament for each, the
 * closest to start) or in one.
 */
function LogoColours({
  field,
  label,
  inks,
  colours,
  chosen,
  fallback,
  onChange,
}: {
  field: string;
  label: string;
  inks: { hex: string }[] | null;
  colours: ProductSlotsOffer['colours'];
  chosen: string[] | undefined;
  fallback: string;
  onChange: (logoColours: string[] | undefined) => void;
}) {
  const t = useT();
  if (!inks || inks.length < 2 || colours.length < 2) return null;
  const on = chosen?.length === inks.length;
  const current = inks.map(
    (ink, i) =>
      (on ? chosen[i] : undefined) ??
      nearestColour(ink.hex, colours)?.id ??
      fallback,
  );
  return (
    <div className="grid gap-2">
      <label className="flex items-center gap-2 text-sm">
        <input
          id={`${field}-in-colour`}
          name={`${field}-in-colour`}
          type="checkbox"
          autoComplete="off"
          checked={on}
          onChange={(e) =>
            onChange(e.currentTarget.checked ? current : undefined)
          }
        />
        {t('Print the logo in its own colours')}
      </label>
      {on &&
        inks.map((ink, i) => (
          <div
            key={i}
            role="radiogroup"
            aria-label={t('{0}: logo colour {1}', label, i + 1)}
            className="flex flex-wrap items-center gap-2"
          >
            <span
              title={t('In your logo')}
              aria-hidden="true"
              className="size-4 rounded-full border border-border"
              style={{ backgroundColor: ink.hex }}
            />
            <span className="text-sm text-text-muted rtl:-scale-x-100">→</span>
            {colours.map((c) => (
              <label
                key={c.id}
                title={t(c.label)}
                className={`flex cursor-pointer items-center gap-1.5 rounded-pill border px-2.5 py-1 text-sm ${
                  current[i] === c.id ? 'border-accent' : 'border-border'
                }`}
              >
                <input
                  type="radio"
                  name={`${field}-logo-colour-${i}`}
                  value={c.id}
                  checked={current[i] === c.id}
                  onChange={() => {
                    const next = [...current];
                    next[i] = c.id;
                    onChange(next);
                  }}
                  className="sr-only"
                />
                <span
                  aria-hidden="true"
                  className="size-4 rounded-full border border-border"
                  style={{ backgroundColor: c.swatchHex ?? undefined }}
                />
                {t(c.label)}
              </label>
            ))}
          </div>
        ))}
    </div>
  );
}

/** The choices as the API takes them (one entry per slot chosen). */
export const slotChoicesJson = (
  choices: Readonly<Record<string, SlotChoice>>,
): string =>
  JSON.stringify(
    Object.entries(choices).map(([slotId, c]) => ({ slotId, ...c })),
  );

/** A logo's print outline drawn flat (1 across, y up), in the text colour. */
function LogoOutline({
  outline,
}: {
  outline: ProductSlotsOffer['logos'][number]['outline'];
}) {
  const d = outline
    .flatMap((r) => [r.outer, ...r.holes])
    .map(
      (c) =>
        `M${c.map(([x, y]) => `${x.toFixed(3)} ${(-y).toFixed(3)}`).join('L')}Z`,
    )
    .join('');
  return (
    <svg
      viewBox="-0.55 -0.55 1.1 1.1"
      className="h-full w-full"
      aria-hidden="true"
    >
      <path d={d} fill="currentColor" fillRule="evenodd" />
    </svg>
  );
}
