import {
  formatSizeCm,
  type MaterialView,
  type ProductSizeView,
  scaledSize,
  type SizeCm,
  SizeFinish,
} from '@forgea/types';
import { PRODUCT_SIZES_MAX } from '@forgea/validation/constants';
import { useState } from 'react';
import { Button } from '~/components/ui/button';
import { Field, SelectField } from '~/components/ui/field';
import { VariantFile } from './variant-file';

const AXES = [
  ['x', 'Width'],
  ['y', 'Depth'],
  ['z', 'Height'],
] as const;

/** The sizes as saving sends them (the API reads a variant's own file again). */
export const sizeValues = (sizes: readonly ProductSizeView[]) =>
  sizes.map((s) => ({
    // An emptied name: the size goes by its measurements.
    label: s.label.trim() || formatSizeCm(s.size),
    sizeXcm: s.size.x,
    sizeYcm: s.size.y,
    sizeZcm: s.size.z,
    grams: s.grams,
    printHours: s.printHours,
    isDefault: s.isDefault,
    ...(s.materialId ? { materialId: s.materialId } : {}),
    ...(s.printFile ? { printFileKey: s.printFile.fileKey } : {}),
    ...(s.finish ? { finish: s.finish } : {}),
    ...(s.finish === SizeFinish.ONE_COLOUR && s.finishColour
      ? { finishColour: s.finishColour }
      : {}),
  }));

const EMPTY: SizeCm = { x: '', y: '', z: '' };

/** "Small / Standard / Large" in one click: heights as a share of the measured one. */
const PRESETS: [label: string, share: number][] = [
  ['Small', 0.75],
  ['Standard', 1],
  ['Large', 1.3],
];

/**
 * The product's printed size and the real sizes it is sold in. The measured size is what the
 * grams and print time are for (the 3D model fills it in); each size has its own
 * measurements, grams and hours, and the customer sees its measurements when choosing.
 * A new size needs one measurement: the rest follows the model's proportions, and grams and
 * hours are suggested from the volume; every box stays editable.
 *
 * A size may be a variant ("All silver", "1.30 m"): its own material and its own sliced file,
 * so its own price; customers see it by its name, and quotations are counted per variant.
 */
export function SizesEditor({
  measured,
  onMeasured,
  sizes,
  onSizes,
  grams,
  printHours,
  errors,
  materials,
  productMaterialId,
  partColours,
}: {
  materials: readonly MaterialView[];
  productMaterialId: string;
  /** The colours customers pick its parts in, by name; empty when they recolour nothing. */
  partColours: readonly string[];
  measured: SizeCm;
  onMeasured: (size: SizeCm) => void;
  sizes: ProductSizeView[];
  onSizes: (sizes: ProductSizeView[]) => void;
  grams: string;
  printHours: string;
  errors: Partial<Record<string, string>>;
}) {
  const [label, setLabel] = useState('');
  const [height, setHeight] = useState('');
  const [variantName, setVariantName] = useState('');
  // Sizes shown as variants: those that are one, and those the owner is making one.
  const [opened, setOpened] = useState<ReadonlySet<number>>(new Set());
  const isVariant = (s: ProductSizeView, i: number) =>
    opened.has(i) || !!s.materialId || !!s.printFile;
  const base =
    Number(measured.x) > 0 &&
    Number(measured.y) > 0 &&
    Number(measured.z) > 0 &&
    Number(grams) > 0 &&
    Number(printHours) > 0
      ? { size: measured, grams, printHours }
      : null;
  const full = sizes.length >= PRODUCT_SIZES_MAX;

  const add = (name: string, cm: number) => {
    if (!base || !(cm > 0) || full) return;
    const scaled = scaledSize(base, 'z', cm);
    // The name is the owner's own; without one, the size goes by its measurements.
    const label = name.trim() || formatSizeCm(scaled.size);
    if (sizes.some((s) => s.label.toLowerCase() === label.toLowerCase()))
      return;
    onSizes([
      ...sizes,
      {
        label,
        ...scaled,
        isDefault: sizes.length === 0,
      },
    ]);
  };
  const change = (i: number, patch: Partial<ProductSizeView>) =>
    onSizes(sizes.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  /** A variant: the product's size and numbers to start, its own file to come. */
  const addVariant = (name: string) => {
    const label = name.trim();
    if (!label || full) return;
    if (sizes.some((s) => s.label.toLowerCase() === label.toLowerCase()))
      return;
    const at = sizes.length;
    onSizes([
      ...sizes,
      {
        label,
        size: measured,
        grams,
        printHours,
        isDefault: sizes.length === 0,
        materialId: null,
        printFile: null,
      },
    ]);
    setOpened(new Set([...opened, at]));
  };
  const sizeError = Object.entries(errors).find(([k]) =>
    k.startsWith('sizes'),
  )?.[1];

  return (
    <div className="grid gap-5">
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">
          Printed size, cm (what the grams and time above are for)
        </legend>
        <div className="grid grid-cols-3 gap-2">
          {AXES.map(([axis, name]) => (
            <Field
              key={axis}
              label={name}
              name={`size-${axis}`}
              inputMode="decimal"
              value={measured[axis]}
              onChange={(e) =>
                onMeasured({ ...measured, [axis]: e.currentTarget.value })
              }
              error={errors[`size${axis.toUpperCase()}cm`]}
            />
          ))}
        </div>
        <p className="text-xs text-text-muted">
          &ldquo;Use these numbers&rdquo; under the 3D model fills this in from
          the model.
        </p>
      </fieldset>

      <div className="grid gap-3">
        <p className="text-sm font-medium">
          Sizes and variants customers choose{' '}
          <span className="font-normal text-text-muted">
            (none: it comes in the size above). A size goes by its measurements;
            a variant (its own material or sliced file, e.g. &ldquo;All
            silver&rdquo;) by its name, with its own price.
          </span>
        </p>
        {sizes.map((s, i) => (
          <fieldset
            key={s.id ?? `new-${i}`}
            className="grid gap-2 rounded-md border border-border p-3"
          >
            <legend className="sr-only">
              {isVariant(s, i) ? 'Variant' : 'Size'} {s.label}
            </legend>
            {isVariant(s, i) && (
              <span className="w-fit rounded-full bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent">
                Variant
              </span>
            )}
            {/* Stacked, so a row fits the narrow form column on any screen. */}
            <Field
              label={
                isVariant(s, i) || s.finish
                  ? 'Name (customers see it)'
                  : 'Name (for you)'
              }
              name={`sizes-${i}-label`}
              value={s.label}
              onChange={(e) => change(i, { label: e.currentTarget.value })}
            />
            <div className="grid grid-cols-3 gap-2">
              {AXES.map(([axis, name]) => (
                <Field
                  key={axis}
                  label={`${name} cm`}
                  name={`sizes-${i}-${axis}`}
                  inputMode="decimal"
                  value={s.size[axis]}
                  onChange={(e) =>
                    change(i, {
                      size: { ...s.size, [axis]: e.currentTarget.value },
                    })
                  }
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field
                label="Grams"
                name={`sizes-${i}-grams`}
                inputMode="decimal"
                value={s.grams}
                onChange={(e) => change(i, { grams: e.currentTarget.value })}
              />
              <Field
                label="Hours"
                name={`sizes-${i}-hours`}
                inputMode="decimal"
                value={s.printHours}
                onChange={(e) =>
                  change(i, { printHours: e.currentTarget.value })
                }
              />
            </div>
            {isVariant(s, i) ? (
              <VariantFile
                index={i}
                size={s}
                materials={materials}
                productMaterialId={productMaterialId}
                onChange={(patch) => change(i, patch)}
              />
            ) : (
              <Button
                variant="quiet"
                className="justify-self-start px-2 py-0.5 text-sm"
                onClick={() => setOpened(new Set([...opened, i]))}
              >
                Make it a variant (own material or file)
              </Button>
            )}
            {partColours.length > 0 && (
              <SelectField
                label="Its parts' colours"
                name={`sizes-${i}-finish`}
                value={
                  s.finish === SizeFinish.ONE_COLOUR
                    ? `one:${s.finishColour ?? ''}`
                    : (s.finish ?? '')
                }
                onChange={(e) => {
                  const v = e.currentTarget.value;
                  change(
                    i,
                    v.startsWith('one:')
                      ? {
                          finish: SizeFinish.ONE_COLOUR,
                          finishColour: v.slice('one:'.length),
                        }
                      : {
                          finish:
                            v === SizeFinish.AS_CHOSEN
                              ? SizeFinish.AS_CHOSEN
                              : null,
                          finishColour: null,
                        },
                  );
                }}
                hint="A finish is chosen by its name, e.g. Colour, or White, to paint"
              >
                <option value="">Customers choose them</option>
                <option value={SizeFinish.AS_CHOSEN}>
                  Customers choose them (a finish, shown by its name)
                </option>
                {partColours.map((c) => (
                  <option key={c} value={`one:${c}`}>
                    All in {c} (a finish, shown by its name)
                  </option>
                ))}
              </SelectField>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
              <label className="flex items-center gap-1">
                <input
                  type="radio"
                  name="default-size"
                  checked={s.isDefault}
                  onChange={() =>
                    onSizes(sizes.map((x, j) => ({ ...x, isDefault: j === i })))
                  }
                />
                default
              </label>
              <Button
                variant="quiet"
                onClick={() => onSizes(sizes.filter((_, j) => j !== i))}
                aria-label={`Remove size ${s.label}`}
              >
                Remove
              </Button>
            </div>
          </fieldset>
        ))}
        {sizeError && <p className="text-sm text-danger">{sizeError}</p>}

        {base && (
          <div className="flex flex-wrap items-end gap-2 rounded-md border border-dashed border-border p-3">
            <Field
              label="New variant"
              name="new-variant-label"
              placeholder="e.g. All silver, 1.30 m"
              value={variantName}
              onChange={(e) => setVariantName(e.currentTarget.value)}
            />
            <Button
              variant="secondary"
              disabled={full || variantName.trim() === ''}
              onClick={() => {
                addVariant(variantName);
                setVariantName('');
              }}
            >
              Add the variant
            </Button>
          </div>
        )}

        {base ? (
          <div className="grid gap-3 rounded-md border border-dashed border-border p-3">
            <div className="flex flex-wrap items-end gap-2">
              <Field
                label="Name (optional)"
                name="new-size-label"
                placeholder="e.g. Large"
                value={label}
                onChange={(e) => setLabel(e.currentTarget.value)}
              />
              <Field
                label="Its height, cm"
                name="new-size-height"
                inputMode="decimal"
                placeholder={measured.z}
                value={height}
                onChange={(e) => setHeight(e.currentTarget.value)}
              />
              <Button
                variant="secondary"
                disabled={full}
                onClick={() => {
                  add(label, Number(height));
                  setLabel('');
                  setHeight('');
                }}
              >
                Add the size
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-text-muted">Or in one click:</span>
              <Button
                variant="quiet"
                disabled={full}
                onClick={() => {
                  // Built in one go, so each one sees the ones before it.
                  const next = [...sizes];
                  for (const [name, share] of PRESETS) {
                    if (
                      next.some(
                        (s) => s.label.toLowerCase() === name.toLowerCase(),
                      )
                    )
                      continue;
                    if (next.length >= PRODUCT_SIZES_MAX) break;
                    next.push({
                      label: name,
                      ...scaledSize(base, 'z', Number(measured.z) * share),
                      isDefault: false,
                    });
                  }
                  const standard = next.findIndex(
                    (s) => s.label === 'Standard',
                  );
                  const pick = standard >= 0 ? standard : 0;
                  onSizes(
                    next.some((s) => s.isDefault)
                      ? next
                      : next.map((s, j) => ({ ...s, isDefault: j === pick })),
                  );
                }}
              >
                Small, Standard and Large
              </Button>
            </div>
            <p className="text-xs text-text-muted">
              Width and depth follow the model&rsquo;s proportions; grams and
              hours grow with the volume. Check them against your slicer and
              change any box.
            </p>
          </div>
        ) : (
          <p className="text-sm text-text-muted">
            Fill in the printed size, grams and print time first: new sizes are
            worked out from them.
          </p>
        )}
      </div>
    </div>
  );
}

export { EMPTY as NO_SIZE };
