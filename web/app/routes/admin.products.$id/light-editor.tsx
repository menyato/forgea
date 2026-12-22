import {
  DEFAULT_PANEL_SHAPE,
  glowColour,
  LIGHT_MODE_LABELS,
  LIGHT_MODES,
  LIGHT_PRINT,
  LIGHT_ROLE_LABELS,
  LIGHT_ROLES,
  type LightRole,
  PANEL_SHAPE_LIMITS,
} from '@forgea/text3d/light';
import type {
  FilamentChoice,
  LightGlow,
  ProductLightPanel,
  ProductLightView,
} from '@forgea/types';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '~/components/ui/button';
import { CheckboxField, Field, SelectField } from '~/components/ui/field';
import {
  lampOf,
  lightParts,
  OWN_PANEL_PART,
  panelShapeOf,
} from '~/features/light-maker/light-parts';
import { LightSwitch, ViewToggle } from '~/features/model-viewer/light-switch';
import {
  type ModelExtra,
  type ModelMeasurement,
  type ModelPick,
  ModelViewer,
} from '~/features/model-viewer/model-viewer';
import { faceCentre, moved, round, turned, upFor, type Vec } from './placement';

/** The product's light as the form keeps it (sent as `light`, as SaveProductDto takes it). */
export interface LightSetting {
  glow: LightGlow[];
  panel: ProductLightPanel | null;
  filaments: { role: LightRole; stockItemId: string }[];
}

export const lightSettingOf = (
  light: ProductLightView | null,
): LightSetting | null =>
  light && {
    glow: light.glow,
    panel: light.panel,
    filaments: light.filaments.map((f) => ({
      role: f.role,
      stockItemId: f.stockItemId,
    })),
  };

/**
 * How each filament glows inlaid in the panel's white, to start a glowing part from: `layers`
 * deep (an inlay's usual depth, or the face layer alone: thin black lets a graphite grey through).
 */
const GLOWS_LIKE: {
  key: string;
  role: LightRole;
  mm: number;
  label: string;
}[] = [
  { key: 'white', role: 'WHITE', mm: 0, label: 'White panel' },
  {
    key: 'gold',
    role: 'GOLD',
    mm: LIGHT_PRINT.inlayMm,
    label: 'Gold silk inlay',
  },
  {
    key: 'magenta',
    role: 'MAGENTA',
    mm: LIGHT_PRINT.inlayMm,
    label: 'Magenta inlay',
  },
  {
    key: 'black',
    role: 'BLACK',
    mm: LIGHT_PRINT.inlayMm,
    label: 'Black inlay (stays dark)',
  },
  {
    key: 'thin-black',
    role: 'BLACK',
    mm: LIGHT_PRINT.firstLayerMm,
    label: 'Black, face layer only (glows grey)',
  },
];

const SHAPE_FIELDS: {
  key:
    | 'widthMm'
    | 'heightMm'
    | 'rimMm'
    | 'thicknessMm'
    | 'coverMm'
    | 'ledBehindMm'
    | 'ledInsetMm';
  label: string;
  hint: string;
  limits: { min: number; max: number };
  step: number;
}[] = [
  {
    key: 'widthMm',
    label: 'Width (mm)',
    hint: 'Across the panel',
    limits: PANEL_SHAPE_LIMITS.sideMm,
    step: 0.1,
  },
  {
    key: 'heightMm',
    label: 'Height (mm)',
    hint: 'Up the panel',
    limits: PANEL_SHAPE_LIMITS.sideMm,
    step: 0.1,
  },
  {
    key: 'rimMm',
    label: 'Flat rim (mm)',
    hint: 'The ring the frame clamps: the picture starts inside it',
    limits: PANEL_SHAPE_LIMITS.rimMm,
    step: 0.1,
  },
  {
    key: 'thicknessMm',
    label: 'Rim thickness (mm)',
    hint: 'And a flat logo panel’s thickness',
    limits: PANEL_SHAPE_LIMITS.thicknessMm,
    step: 0.01,
  },
  {
    key: 'coverMm',
    label: 'Under the frame (mm)',
    hint: 'Hidden from the edge in',
    limits: PANEL_SHAPE_LIMITS.coverMm,
    step: 0.1,
  },
  {
    key: 'ledBehindMm',
    label: 'LEDs behind it (mm)',
    hint: 'How far the strip is behind the panel',
    limits: PANEL_SHAPE_LIMITS.ledBehindMm,
    step: 0.5,
  },
  {
    key: 'ledInsetMm',
    label: 'LEDs in from the edge (mm)',
    hint: 'Where the strip runs',
    limits: PANEL_SHAPE_LIMITS.ledInsetMm,
    step: 0.1,
  },
];

const SMALL = 'px-2.5 py-1 text-sm';

/**
 * A product that lights up (the form's Light page): which parts of its model glow and how, and
 * whether customers make its panel from their own picture or logo: where the panel sits
 * (pressed on the model), its shape, the ways it is offered, the reel each filament is
 * printed from and the print part it replaces. Shown on the model with its light on and off.
 */
export function LightEditor({
  value,
  onChange,
  modelKey,
  name,
  filaments,
  printParts,
  errors,
}: {
  value: LightSetting | null;
  onChange: (v: LightSetting | null) => void;
  modelKey: string | null;
  name: string;
  filaments: readonly FilamentChoice[];
  /** The product's print parts, by name (a panel replaces one). */
  printParts: readonly string[];
  errors: Partial<Record<string, string>>;
}) {
  const [names, setNames] = useState<string[]>([]);
  const [box, setBox] = useState<ModelMeasurement['box'] | null>(null);
  const [placing, setPlacing] = useState(false);
  const [lit, setLit] = useState(false);
  const [own, setOwn] = useState(true);
  const [out, setOut] = useState(false);
  const [plain, setPlain] = useState<ModelExtra | null>(null);

  // The model's parts by name (nodes and materials), to pick from.
  useEffect(() => {
    if (!modelKey) return;
    let live = true;
    void import('~/features/model-viewer/model-assets.client')
      .then((m) => m.loadModel(modelKey, 'view'))
      .then((model) => {
        const found = new Set<string>();
        model.traverse((o) => {
          if (o.name) found.add(o.name);
          const material = (o as { material?: { name?: string } }).material;
          if (material?.name) found.add(material.name);
        });
        if (live) setNames([...found].sort());
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [modelKey]);

  const set = (patch: Partial<LightSetting>) =>
    value && onChange({ ...value, ...patch });
  const setPanel = (patch: Partial<ProductLightPanel>) =>
    value?.panel && set({ panel: { ...value.panel, ...patch } });
  const panel = value?.panel ?? null;
  const shape = useMemo(() => (panel ? panelShapeOf(panel) : null), [panel]);

  // A plain panel where customers' panels go, to see its place and size.
  useEffect(() => {
    if (!panel || !shape) {
      setPlain(null);
      return;
    }
    let live = true;
    void Promise.all([import('@forgea/text3d/light'), import('three')]).then(
      ([l, three]) => {
        if (!live) return;
        const mesh = l.placedMesh(l.plateMesh(shape), panel.placement);
        const g = new three.BufferGeometry();
        g.setAttribute(
          'position',
          new three.Float32BufferAttribute(mesh.positions, 3),
        );
        g.setIndex(new three.Uint32BufferAttribute(mesh.indices, 1));
        const white =
          filaments.find(
            (f) =>
              f.id ===
              value?.filaments.find((x) => x.role === 'WHITE')?.stockItemId,
          )?.swatchHex ?? '#f2f2ee';
        setPlain((old) => {
          old?.geometry.dispose();
          return { geometry: g, color: white, part: OWN_PANEL_PART };
        });
      },
    );
    return () => {
      live = false;
    };
  }, [panel, shape, filaments, value?.filaments]);

  const view: ProductLightView | null = useMemo(
    () =>
      value && {
        glow: value.glow,
        panel: value.panel,
        filaments: [],
      },
    [value],
  );
  // While placing, the model as it is (its own panel, nothing in front of it) is what is pressed.
  const showOwn = own && !!panel && !placing;
  const parts = useMemo(
    () => (view ? lightParts(view, { own: showOwn, out }) : undefined),
    [view, showOwn, out],
  );
  const lamp = useMemo(() => (view ? lampOf(view) : undefined), [view]);

  // Stable: the viewer measures again whenever this changes.
  const onMeasured = useCallback((m: ModelMeasurement) => setBox(m.box), []);
  // Placing: the panel goes in the middle of the flat face pressed (a light box's own panel).
  const [faceAround, setFaceAround] = useState<
    typeof import('@forgea/text3d').faceAround | null
  >(null);
  useEffect(() => {
    let live = true;
    void import('@forgea/text3d').then((m) => {
      if (live) setFaceAround(() => m.faceAround);
    });
    return () => {
      live = false;
    };
  }, []);
  const onDrag = useCallback(
    (pick: ModelPick, done: boolean) => {
      if (!placing || !value?.panel) return;
      const normal = round(pick.normal as Vec);
      const at = {
        origin: round(pick.origin as Vec),
        normal,
        up: upFor(normal),
      };
      const face =
        done && faceAround ? faceAround(pick.triangles(), at) : undefined;
      const centre = face ? faceCentre({ ...at, face }) : null;
      onChange({
        ...value,
        panel: {
          ...value.panel,
          placement: centre ? moved(at, centre.x, centre.y) : at,
        },
      });
      if (done) setPlacing(false);
    },
    [placing, value, onChange, faceAround],
  );

  if (!value)
    return (
      <div className="grid gap-3">
        <p className="text-sm text-text-muted">
          A piece with a light inside (a light box): customers switch its light
          on and off on the 3D view, and may make its panel from their own
          picture or logo.
        </p>
        <Button
          variant="secondary"
          className="justify-self-start"
          onClick={() => onChange({ glow: [], panel: null, filaments: [] })}
        >
          It lights up
        </Button>
      </div>
    );

  const reel = (role: LightRole) =>
    value.filaments.find((f) => f.role === role)?.stockItemId ?? '';
  const setReel = (role: LightRole, id: string) =>
    set({
      filaments: [
        ...value.filaments.filter((f) => f.role !== role),
        ...(id ? [{ role, stockItemId: id }] : []),
      ].sort(
        (a, b) => LIGHT_ROLES.indexOf(a.role) - LIGHT_ROLES.indexOf(b.role),
      ),
    });
  const startPanel = (): ProductLightPanel => {
    const b = box;
    const mid = (axis: 0 | 1 | 2) => (b ? (b.min[axis] + b.max[axis]) / 2 : 0);
    return {
      ...DEFAULT_PANEL_SHAPE,
      placement: {
        origin: [mid(0), b ? b.min[1] : 0, mid(2)],
        normal: [0, -1, 0],
        up: [0, 0, 1],
      },
      hides: [],
      replaces: null,
      modes: ['BLENDED', 'WHITE', 'FLAT'],
      photoGramsPerHour: 9,
      flatGramsPerHour: 24,
    };
  };

  return (
    <div className="grid gap-4">
      {modelKey && (
        <ModelViewer
          modelKey={modelKey}
          label={`${name || 'the product'} with its light`}
          onMeasured={onMeasured}
          extras={plain && showOwn ? [plain] : undefined}
          onDrag={placing ? onDrag : undefined}
          still
          parts={parts}
          lit={lit}
          lamp={lamp}
          controls={
            <>
              <LightSwitch on={lit} onChange={setLit} />
              {panel && (
                <>
                  <ViewToggle pressed={own} onChange={setOwn}>
                    A customer&apos;s panel
                  </ViewToggle>
                  <ViewToggle pressed={out} onChange={setOut}>
                    Take it out
                  </ViewToggle>
                </>
              )}
            </>
          }
          className="mx-auto max-h-[26rem] w-full max-w-xl rounded-lg border border-border"
        />
      )}

      <fieldset className="grid gap-3 rounded-md border border-border p-4">
        <legend className="px-1 text-sm font-semibold">
          What glows with the light on
        </legend>
        <p className="text-sm text-text-muted">
          Parts of the model by name (as in the model file). With the light on
          the room darkens and these give off their colour; the rest darkens.
        </p>
        <datalist id="light-part-names">
          {names.map((n) => (
            <option key={n} value={n} />
          ))}
        </datalist>
        {value.glow.map((g, i) => (
          <div
            key={i}
            className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-end gap-2"
          >
            <Field
              label={`Part ${i + 1}`}
              name={`light-glow-part-${i}`}
              list="light-part-names"
              value={g.part}
              error={errors[`light.glow.${i}.part`]}
              onChange={(e) => {
                const glow = [...value.glow];
                glow[i] = { ...g, part: e.currentTarget.value };
                set({ glow });
              }}
            />
            <SelectField
              label="Glows like"
              name={`light-glow-like-${i}`}
              value=""
              onChange={(e) => {
                const like = GLOWS_LIKE.find(
                  (l) => l.key === e.currentTarget.value,
                );
                if (!like) return;
                const glow = [...value.glow];
                glow[i] = {
                  ...g,
                  colour: glowColour(
                    like.role,
                    like.mm,
                    panel?.thicknessMm ?? DEFAULT_PANEL_SHAPE.thicknessMm,
                  ),
                };
                set({ glow });
              }}
            >
              <option value="">Its own colour…</option>
              {GLOWS_LIKE.map((l) => (
                <option key={l.key} value={l.key}>
                  {l.label}
                </option>
              ))}
            </SelectField>
            <div className="flex items-end gap-2">
              <label className="grid gap-1.5 text-sm font-medium">
                Colour
                <input
                  type="color"
                  name={`light-glow-colour-${i}`}
                  autoComplete="off"
                  value={g.colour}
                  onChange={(e) => {
                    const glow = [...value.glow];
                    glow[i] = { ...g, colour: e.currentTarget.value };
                    set({ glow });
                  }}
                  className="h-10 w-14 rounded-md border border-border bg-surface"
                />
              </label>
              <Button
                variant="secondary"
                className={SMALL}
                aria-label={`Remove part ${i + 1}`}
                onClick={() =>
                  set({ glow: value.glow.filter((_, j) => j !== i) })
                }
              >
                ×
              </Button>
            </div>
          </div>
        ))}
        <Button
          variant="secondary"
          className={`justify-self-start ${SMALL}`}
          onClick={() =>
            set({
              glow: [
                ...value.glow,
                {
                  part: '',
                  colour: glowColour(
                    'WHITE',
                    0,
                    DEFAULT_PANEL_SHAPE.thicknessMm,
                  ),
                },
              ],
            })
          }
        >
          Add a glowing part
        </Button>
      </fieldset>

      <fieldset className="grid gap-3 rounded-md border border-border p-4">
        <legend className="px-1 text-sm font-semibold">
          Customers&apos; own panel
        </legend>
        <CheckboxField
          label="Customers may make the panel from their own picture or logo"
          name="light-own-panel"
          checked={panel !== null}
          onChange={(e) =>
            set({ panel: e.currentTarget.checked ? startPanel() : null })
          }
        />
        {panel && (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant={placing ? 'primary' : 'secondary'}
                className={SMALL}
                aria-pressed={placing}
                onClick={() => setPlacing(!placing)}
                disabled={!modelKey}
              >
                {placing
                  ? 'Press on the panel’s face…'
                  : 'Place it on the model'}
              </Button>
              <Button
                variant="secondary"
                className={SMALL}
                onClick={() =>
                  setPanel({ placement: turned({ ...panel.placement }) })
                }
              >
                Turn it a quarter
              </Button>
              <span className="text-sm text-text-muted">
                Centre{' '}
                {panel.placement.origin.map((v) => v.toFixed(1)).join(', ')} mm,
                facing{' '}
                {panel.placement.normal.map((v) => v.toFixed(2)).join(', ')}
              </span>
            </div>
            {errors['light.panel.placement'] && (
              <p className="text-sm text-danger">
                {errors['light.panel.placement']}
              </p>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <SelectField
                label="Shape"
                name="light-shape"
                value={panel.shape}
                onChange={(e) =>
                  setPanel({
                    shape: e.currentTarget.value as ProductLightPanel['shape'],
                  })
                }
              >
                <option value="OVAL">Oval</option>
                <option value="RECTANGLE">Rectangle</option>
              </SelectField>
              {SHAPE_FIELDS.map((f) => (
                <Field
                  key={f.key}
                  label={f.label}
                  name={`light-${f.key}`}
                  type="number"
                  inputMode="decimal"
                  min={f.limits.min}
                  max={f.limits.max}
                  step={f.step}
                  hint={f.hint}
                  value={panel[f.key]}
                  error={errors[`light.panel.${f.key}`]}
                  onChange={(e) =>
                    setPanel({ [f.key]: Number(e.currentTarget.value) })
                  }
                />
              ))}
            </div>
            <Button
              variant="secondary"
              className={`justify-self-start ${SMALL}`}
              onClick={() =>
                setPanel({
                  ...DEFAULT_PANEL_SHAPE,
                  placement: panel.placement,
                })
              }
            >
              The 150 × 200 mm oval box’s sizes
            </Button>

            <fieldset className="grid gap-1">
              <legend className="mb-1 text-sm font-medium">
                Ways customers may make it
              </legend>
              {LIGHT_MODES.map((m) => (
                <CheckboxField
                  key={m}
                  label={LIGHT_MODE_LABELS[m]}
                  name={`light-mode-${m}`}
                  checked={panel.modes.includes(m)}
                  onChange={(e) =>
                    setPanel({
                      modes: e.currentTarget.checked
                        ? LIGHT_MODES.filter(
                            (x) => x === m || panel.modes.includes(x),
                          )
                        : panel.modes.filter((x) => x !== m),
                    })
                  }
                />
              ))}
              {errors['light.panel.modes'] && (
                <p className="text-sm text-danger">
                  {errors['light.panel.modes']}
                </p>
              )}
            </fieldset>

            <p className="text-sm text-text-muted">
              Customers choose the panel’s colours, starting from those of their
              own logo or picture. A colour that looks like one of these reels
              prints from it; for any other, you pick the reel on the order.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              {LIGHT_ROLES.map((role) => (
                <SelectField
                  key={role}
                  label={`${LIGHT_ROLE_LABELS[role]} printed from${role === 'WHITE' ? '' : ' (when it is their colour)'}`}
                  name={`light-reel-${role}`}
                  value={reel(role)}
                  hint={
                    role === 'WHITE' && !reel(role)
                      ? 'Needed: choose the reel'
                      : undefined
                  }
                  onChange={(e) => setReel(role, e.currentTarget.value)}
                >
                  <option value="">Not offered</option>
                  {filaments.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.material} · {f.colour} (${f.costPerGram}/g)
                    </option>
                  ))}
                </SelectField>
              ))}
            </div>
            {errors['light.filaments'] && (
              <p className="text-sm text-danger">{errors['light.filaments']}</p>
            )}

            <fieldset className="grid gap-1">
              <legend className="mb-1 text-sm font-medium">
                Parts it stands in for on the 3D view
              </legend>
              {names.length === 0 && (
                <p className="text-sm text-text-muted">
                  The model’s parts show here once it has loaded.
                </p>
              )}
              <div className="grid gap-1 sm:grid-cols-2">
                {names.map((n) => (
                  <CheckboxField
                    key={n}
                    label={n}
                    name={`light-hides-${n}`}
                    checked={panel.hides.includes(n)}
                    onChange={(e) =>
                      setPanel({
                        hides: e.currentTarget.checked
                          ? [...panel.hides, n]
                          : panel.hides.filter((x) => x !== n),
                      })
                    }
                  />
                ))}
              </div>
            </fieldset>

            <div className="grid gap-3 sm:grid-cols-3">
              <SelectField
                label="It prints instead of"
                name="light-replaces"
                value={panel.replaces ?? ''}
                hint="That print's grams and time come off: the panel's own are added"
                error={errors['light.panel.replaces']}
                onChange={(e) =>
                  setPanel({ replaces: e.currentTarget.value || null })
                }
              >
                <option value="">Nothing (printed as well)</option>
                {printParts.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </SelectField>
              <Field
                label="Photo panels (g an hour)"
                name="light-photo-speed"
                type="number"
                inputMode="decimal"
                min={1}
                max={200}
                step={0.1}
                hint="0.08 mm layers: about 9 on the X2D"
                value={panel.photoGramsPerHour}
                onChange={(e) =>
                  setPanel({ photoGramsPerHour: Number(e.currentTarget.value) })
                }
              />
              <Field
                label="Logo panels (g an hour)"
                name="light-flat-speed"
                type="number"
                inputMode="decimal"
                min={1}
                max={200}
                step={0.1}
                hint="0.12 mm layers: about 24 on the X2D"
                value={panel.flatGramsPerHour}
                onChange={(e) =>
                  setPanel({ flatGramsPerHour: Number(e.currentTarget.value) })
                }
              />
            </div>
          </>
        )}
      </fieldset>

      <Button
        variant="secondary"
        className={`justify-self-start ${SMALL}`}
        onClick={() => onChange(null)}
      >
        It doesn’t light up
      </Button>
    </div>
  );
}
