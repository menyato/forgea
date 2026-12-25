import {
  type MakingView,
  type ProductPart,
  type ComponentChoices,
  type AdminProduct,
  type CategoryView,
  formatSizeCm,
  type MaterialView,
  type OptionGroupView,
  type ProductColourView,
  type ProductOptionConfig,
  type ProductSizeView,
  type ProductTextSettings,
  type ProductRealCost,
  type PriceLine,
  type ProfitKind,
  type SizeCm,
  shownColours,
  reelForColour,
  type FontView,
  type LogoDetail,
} from '@forgea/types';
import type { DesignSlot } from '@forgea/text3d/design';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { ColoursEditor, type Filament } from './colours-editor';
import { PartsEditor, partValues } from './parts-editor';
import { PrintsProgress } from '~/features/production/progress';
import { formatHours } from '~/lib/duration';
import { PricePanel } from './price-panel';
import {
  NotebookPage,
  NotebookTabs,
  useNotebook,
  useOpenRefused,
} from '~/features/admin/notebook';
import { type PrintFileRef, PrintFilesField } from './print-files-field';
import { RealCostPanel } from './real-cost-panel';
import {
  type ComponentRow,
  componentValues,
  ComponentsEditor,
} from './components-editor';
import { SlotsEditor } from './slots-editor';
import { TextSettingsPanel } from './text-settings';
import type { loader as productLoader } from './route';
import { Money } from '~/components/money';
import { Button } from '~/components/ui/button';
import {
  CheckboxField,
  Field,
  SelectField,
  TextAreaField,
} from '~/components/ui/field';
import { Panel, SaveStatus } from '~/features/admin/admin-ui';
import type { ProfitValue } from '~/features/admin/profit-rule-field';
import type { SaveResult } from '~/features/admin/staff.server';
import { ImagesField } from './images-field';
import { ShownColours } from '~/features/admin/shown-colours';
import { LightEditor, type LightSetting, lightSettingOf } from './light-editor';
import { ModelField } from './model-field';
import { OptionsConfig } from './options-config';
import { FamilyFields } from './family-fields';
import { NO_SIZE, SizesEditor, sizeValues } from './sizes-editor';

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

export function ProductForm({
  product,
  categories,
  materials,
  groups,
  choices,
  making,
  others,
  shopProfit,
  realCost,
  filaments,
  fonts,
  logos,
}: {
  product: AdminProduct | null;
  /** The shop's profit rule; null when the editor may not manage pricing. */
  shopProfit: { kind: ProfitKind; value: string } | null;
  /** What its pieces really cost to print; null for a new product or without production. */
  realCost: ProductRealCost | null;
  /** Other products, to copy their options from. */
  others: readonly { id: string; name: string }[];
  categories: readonly CategoryView[];
  materials: readonly MaterialView[];
  groups: readonly OptionGroupView[];
  /** What is being made of it now. */
  making: readonly MakingView[];
  /** What it may be made of. */
  choices: ComponentChoices;
  /** The filaments on the shelf a colour may be printed from. */
  filaments: readonly Filament[];
  /** For text and logos on the model. */
  fonts: readonly FontView[];
  logos: readonly LogoDetail[];
}) {
  const fetcher = useFetcher<SaveResult>();
  const errors = fetcher.data?.errors ?? {};
  const [name, setName] = useState(product?.name ?? '');
  const [slug, setSlug] = useState(product?.slug ?? '');
  const [slugEdited, setSlugEdited] = useState(product !== null);
  const [materialId, setMaterialId] = useState(
    product?.materialId ?? materials.find((m) => m.active)?.id ?? '',
  );
  const [grams, setGrams] = useState(product?.grams ?? '');
  const [hours, setHours] = useState(product?.printHours ?? '');
  const [modelKey, setModelKey] = useState(product?.modelFileKey ?? null);
  const [imageKeys, setImageKeys] = useState<string[]>(
    product?.imageKeys ?? [],
  );
  const [options, setOptions] = useState<ProductOptionConfig[]>(
    product?.options ?? [],
  );
  const [measured, setMeasured] = useState<SizeCm>(product?.size ?? NO_SIZE);
  const [sizes, setSizes] = useState<ProductSizeView[]>(product?.sizes ?? []);
  const [text, setText] = useState<ProductTextSettings | null>(
    product?.text ?? null,
  );
  // A studio-only piece is never in the shop: "Visible" stays off while it is ticked.
  const [visible, setVisible] = useState(product?.active ?? true);
  const [studioOnly, setStudioOnly] = useState(product?.studioOnly ?? false);
  const [profit, setProfit] = useState<ProfitValue>(
    product?.profit
      ? { kind: product.profit.kind, value: product.profit.value }
      : { kind: 'SHOP', value: '' },
  );
  const [priceOverride, setPriceOverride] = useState(
    product?.priceOverride ?? '',
  );
  const [extraCosts, setExtraCosts] = useState<
    { label: string; amount: string }[]
  >(product?.extraCosts ?? []);
  const [prints, setPrints] = useState<ProductPart[]>(
    product?.printParts ?? [],
  );
  const [printed, setPrinted] = useState(product?.printed ?? true);
  const [made, setMade] = useState<ComponentRow[]>(
    (product?.components ?? []).map((c) => ({
      key: c.partId ? `part:${c.partId}` : `product:${c.componentId}`,
      quantity: c.quantity,
    })),
  );
  const [priceLinesOff, setPriceLinesOff] = useState<PriceLine[]>(
    product?.priceLinesOff ?? [],
  );
  const [colours, setColoursOnly] = useState<ProductColourView[]>(
    product?.colours ?? [],
  );
  const [partGroupId, setPartGroupId] = useState(
    product?.partColourGroupId ?? '',
  );
  const [maxColours, setMaxColours] = useState(
    product?.maxColours?.toString() ?? '',
  );
  const partValuesOffered = groups
    .find((g) => g.id === partGroupId)
    ?.values.filter((v) => v.active && v.swatchHex);
  const [pricing, setPricing] = useState(false);
  // Clicked while a price was on its way: saved as soon as it is back (never lost).
  const [saveWhenPriced, setSaveWhenPriced] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const { submit } = fetcher;
  useEffect(() => {
    if (!saveWhenPriced || pricing || !form.current) return;
    setSaveWhenPriced(false);
    void submit(form.current);
  }, [saveWhenPriced, pricing, submit]);
  const [slots, setSlots] = useState<DesignSlot[]>(product?.slots ?? []);
  const [light, setLight] = useState<LightSetting | null>(() =>
    lightSettingOf(product?.light ?? null),
  );
  const [printFiles, setPrintFiles] = useState<PrintFileRef[]>(
    (product?.printFiles ?? []).map((p) => ({ key: p.fileKey, name: p.name })),
  );
  // The colours are the product's grams split up: their sum is its grams.
  const setColours = useCallback((next: ProductColourView[]) => {
    setColoursOnly(next);
    if (next.length > 0) {
      setGrams(next.reduce((n, c) => n + (Number(c.grams) || 0), 0).toFixed(1));
    }
  }, []);
  const suggest = useCallback(
    (e: { grams: string; printHours: string; size: SizeCm }) => {
      setGrams(e.grams);
      setHours(e.printHours);
      setMeasured(e.size);
    },
    [],
  );
  // A new product shows every part (the steps walk through them); a saved one opens the
  // parts it uses and folds the rest to a line.
  const isNew = product === null;
  const count = (n: number, one: string, many = `${one}s`) =>
    n === 0 ? 'none' : `${n} ${n === 1 ? one : many}`;
  const optionErrors = Object.entries(errors)
    .filter(([k]) => k.startsWith('options'))
    .map(([, m]) => m);
  // Its fields in pages, as an Odoo form's notebook; General holds the model, which fills the rest in.
  const nb = useNotebook(
    [
      { key: 'general', label: 'General' },
      {
        key: 'printing',
        label: 'Printing',
        badge: grams && hours ? `${grams} g` : null,
      },
      { key: 'price', label: 'Price' },
      {
        key: 'options',
        label: 'Sizes & options',
        badge:
          sizes.length + options.length > 0
            ? String(sizes.length + options.length)
            : null,
      },
      {
        key: 'text',
        label: 'Text & logos',
        badge: slots.length > 0 ? String(slots.length) : text ? 'on' : null,
      },
      {
        key: 'light',
        label: 'Light',
        badge: light ? (light.panel ? 'panel' : 'on') : null,
      },
      {
        key: 'photos',
        label: 'Photos',
        badge: imageKeys.length > 0 ? String(imageKeys.length) : null,
      },
    ],
    'general',
  );
  useOpenRefused(nb, form, fetcher.data?.errors);

  return (
    <div className="grid grid-cols-1 gap-6">
      <SetupSteps
        steps={[
          {
            to: '#product-model',
            label: '3D model',
            done: modelKey !== null,
            hint: 'Upload the sliced .gcode.3mf: grams, time, size, colours and material fill in by themselves.',
          },
          {
            to: '#product-details',
            label: 'Name and category',
            done: name.trim() !== '',
            hint: 'What customers read; the web address follows the name.',
          },
          {
            to: '#product-printing',
            label: 'Grams and print time',
            done: grams !== '' && hours !== '',
            hint: 'From the file, or typed in. They make the price.',
          },
          {
            to: '#product-printing',
            label: 'Each colour from a reel',
            done: colours.length === 0 || colours.every((c) => c.stockItemId),
            hint: 'Printed from: the reel its cost and stock come from. Tick the parts customers may recolour.',
          },
          {
            to: '#product-details',
            label: 'In the shop or hidden',
            done: null,
            hint: 'Untick Visible in the shop for studio-only pieces (tests, gifts, one client).',
          },
        ]}
      />
      <NotebookTabs notebook={nb} label="Product" />
      <NotebookPage notebook={nb} name="general">
        <Panel title="3D model" anchor="product-model">
          <ModelField
            modelKey={modelKey}
            onModelKey={setModelKey}
            material={materials.find((m) => m.id === materialId)}
            onSuggest={suggest}
            autoUse={grams === ''}
            // Read from the file: its material (by the filament type), and each colour
            // printed from the reel on the shelf closest to it, of its own filament. Read again, parts keep their
            // names and reels (by file colour).
            onColours={(next, type, types) => {
              const fileMaterial = type
                ? materials.find(
                    (m) =>
                      m.active && m.code.toUpperCase() === type.toUpperCase(),
                  )
                : undefined;
              if (fileMaterial) setMaterialId(fileMaterial.id);
              const code =
                fileMaterial?.code ??
                materials.find((m) => m.id === materialId)?.code ??
                '';
              setColours(
                next.map((c, i) => {
                  const before = colours.find((o) => o.hex === c.hex);
                  // The reel a custom request or a quotation prices this colour from too:
                  // of the filament the file prints it in, by name, else the closest look.
                  const found = before
                    ? undefined
                    : reelForColour(
                        {
                          colour: c.colour,
                          hex: c.hex,
                          type: types[i] ?? null,
                        },
                        filaments,
                        code,
                      );
                  const reel = found
                    ? { label: found.colour, stockItemId: found.id }
                    : undefined;
                  return {
                    ...c,
                    // A colour printed from a reel takes the reel's name, as when picked.
                    colour: reel?.label ?? c.colour,
                    part: before?.part ?? null,
                    startsAs: before?.startsAs ?? null,
                    choices: before?.choices ?? [],
                    shownFor: before?.shownFor ?? null,
                    stockItemId:
                      before?.stockItemId ?? reel?.stockItemId ?? null,
                  };
                }),
              );
            }}
            name={name}
          />
          {/* What the shop shows it in first: each part in its starting colour. */}
          {colours.length > 0 && (
            <div className="mt-3 grid gap-1">
              <p className="text-sm font-medium">Shown in</p>
              <ShownColours
                colours={shownColours(colours, partValuesOffered)}
                className="text-sm"
              />
            </div>
          )}
        </Panel>
      </NotebookPage>
      <NotebookPage notebook={nb} name="printing">
        <Panel
          title="Print files"
          fold={{
            open: isNew || printFiles.length > 0,
            holds: count(printFiles.length, 'file'),
          }}
        >
          <PrintFilesField
            files={printFiles}
            onFiles={setPrintFiles}
            autoUse={grams === ''}
            material={materials.find((m) => m.id === materialId)}
            onUse={(total) => {
              setHours(total.printHours);
              // Colours keep the names customers see (by file colour).
              setColours(
                total.colours.map((c) => ({
                  colour: c.colour.startsWith('#') ? '' : c.colour,
                  hex: c.hex,
                  grams: c.grams,
                  part: colours.find((o) => o.hex === c.hex)?.part ?? null,
                  startsAs:
                    colours.find((o) => o.hex === c.hex)?.startsAs ?? null,
                  choices: colours.find((o) => o.hex === c.hex)?.choices ?? [],
                  shownFor:
                    colours.find((o) => o.hex === c.hex)?.shownFor ?? null,
                  stockItemId:
                    colours.find((o) => o.hex === c.hex)?.stockItemId ?? null,
                })),
              );
            }}
          />
        </Panel>
      </NotebookPage>
      <NotebookPage notebook={nb} name="text">
        <Panel
          title="Text and logos"
          fold={{
            open: slots.length > 0,
            holds: count(slots.length, 'place', 'places'),
          }}
        >
          <SlotsEditor
            modelKey={modelKey}
            name={name}
            value={slots}
            onChange={setSlots}
            groupId={partGroupId}
            onGroupId={setPartGroupId}
            groups={groups}
            fonts={fonts}
            logos={logos}
            errors={errors}
          />
        </Panel>
      </NotebookPage>
      <NotebookPage notebook={nb} name="photos">
        <Panel title="Photos">
          <ImagesField keys={imageKeys} onChange={setImageKeys} />
        </Panel>
      </NotebookPage>

      <fetcher.Form
        ref={form}
        method="post"
        className="grid content-start gap-6"
        onSubmit={(e) => {
          // A save sent while a price request is out would have its move to the saved
          // product cut short by the answer: it goes the moment the price is back.
          if (!pricing) return;
          e.preventDefault();
          setSaveWhenPriced(true);
        }}
      >
        <input type="hidden" name="intent" value="save" />
        <input type="hidden" name="modelFileKey" value={modelKey ?? ''} />
        <input
          type="hidden"
          name="imageKeys"
          value={JSON.stringify(imageKeys)}
        />
        <input type="hidden" name="options" value={JSON.stringify(options)} />
        <input
          type="hidden"
          name="printParts"
          value={JSON.stringify(partValues(prints))}
        />
        <input
          type="hidden"
          name="components"
          value={JSON.stringify(componentValues(made))}
        />
        <input
          type="hidden"
          name="colours"
          value={JSON.stringify(printed ? colours : [])}
        />
        <input type="hidden" name="slots" value={JSON.stringify(slots)} />
        <input type="hidden" name="light" value={JSON.stringify(light)} />
        {/* The colours editor sends it while a part is recoloured; text and logos need it too. */}
        {!colours.some((c) => c.part) && (
          <input type="hidden" name="partColourGroupId" value={partGroupId} />
        )}
        <input
          type="hidden"
          name="printFiles"
          value={JSON.stringify(printFiles)}
        />
        <input type="hidden" name="sizeXcm" value={measured.x} />
        <input type="hidden" name="sizeYcm" value={measured.y} />
        <input type="hidden" name="sizeZcm" value={measured.z} />
        <input
          type="hidden"
          name="sizes"
          value={JSON.stringify(sizeValues(sizes))}
        />

        <NotebookPage notebook={nb} name="general" first={false}>
          <Panel title="Details" anchor="product-details">
            <Field
              label="Name"
              name="name"
              required
              value={name}
              onChange={(e) => {
                const v = e.currentTarget.value;
                setName(v);
                if (!slugEdited) setSlug(slugify(v));
              }}
              error={errors['name']}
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
              hint={`/products/${slug || '…'}`}
            />
            <TextAreaField
              label="Description"
              name="description"
              required
              defaultValue={product?.description}
              error={errors['description']}
            />
            <Field
              label="Designed by (optional)"
              name="designer"
              defaultValue={product?.designer ?? undefined}
              error={errors['designer']}
              hint="Shown on the product page, e.g. Forgea Lab or a guest designer"
            />
            <SelectField
              label="Category"
              name="categoryId"
              defaultValue={product?.categoryId ?? ''}
              error={errors['categoryId']}
            >
              <option value="">No category</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                  {!c.active && ' (hidden)'}
                </option>
              ))}
            </SelectField>
            <FamilyFields family={product?.family ?? null} errors={errors} />
            <CheckboxField
              label="Visible in the shop"
              name="active"
              checked={visible && !studioOnly}
              disabled={studioOnly}
              onChange={(e) => setVisible(e.currentTarget.checked)}
              hint="Off: only the studio sees it, and it can still be sold on a quotation"
            />
            <CheckboxField
              label="Studio only (never sold)"
              name="studioOnly"
              checked={studioOnly}
              onChange={(e) => setStudioOnly(e.currentTarget.checked)}
              hint="For private pieces and tests: printed and costed, never in the shop, a quotation or an order"
            />
            <CheckboxField
              label="Made to order"
              name="isCustom"
              defaultChecked={product?.isCustom ?? false}
              hint="Checkout asks for a deposit"
            />
            <CheckboxField
              label="Can be made like someone, from a photo"
              name="likeness"
              defaultChecked={product?.likeness ?? false}
              hint="Its page offers a custom request with their photo, in the style and colours picked; you sculpt the face and send a quotation"
            />
            {categories.length === 0 && (
              <p className="text-sm text-text-muted">
                <Link to="/admin/categories" className="underline">
                  Create categories
                </Link>{' '}
                to group products in the shop.
              </p>
            )}
          </Panel>
        </NotebookPage>

        <NotebookPage notebook={nb} name="printing" first={false}>
          <Panel title="Printing" anchor="product-printing">
            <CheckboxField
              label="Printed here"
              name="printed"
              checked={printed}
              onChange={(e) => setPrinted(e.currentTarget.checked)}
              hint="Off: something you buy, or put together from the parts below"
            />
            <SelectField
              label="Material"
              name="materialId"
              value={materialId}
              onChange={(e) => setMaterialId(e.currentTarget.value)}
              error={errors['materialId']}
              hint="The default; a Material option can switch it"
            >
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({m.code})
                </option>
              ))}
            </SelectField>
            <div className={printed ? 'grid grid-cols-2 gap-4' : 'hidden'}>
              <Field
                label="Material (g)"
                name="grams"
                inputMode="decimal"
                required={printed}
                value={grams}
                onChange={(e) => setGrams(e.currentTarget.value)}
                error={errors['grams']}
              />
              <Field
                label="Print time (h)"
                name="printHours"
                inputMode="decimal"
                required={printed}
                value={hours}
                onChange={(e) => setHours(e.currentTarget.value)}
                error={errors['printHours']}
              />
            </div>
            {printed && (
              <ColoursEditor
                value={colours}
                onChange={setColours}
                partGroupId={partGroupId}
                onPartGroupId={setPartGroupId}
                maxColours={maxColours}
                onMaxColours={setMaxColours}
                filaments={filaments}
                groups={groups}
                errors={errors}
              />
            )}
          </Panel>
          {product && making.length > 0 && (
            <Panel title="Being made now">
              <div className="grid grid-cols-1 gap-4">
                {making.map((m) => (
                  <div key={m.key} className="grid grid-cols-1 gap-2 text-sm">
                    <Link to={m.href} className="underline underline-offset-4">
                      {m.orderNumber ?? 'For the studio'} {m.customer ?? ''}
                    </Link>
                    <PrintsProgress
                      done={m.done}
                      total={m.parts.length}
                      hoursLeft={
                        Number(m.hoursLeft) > 0
                          ? formatHours(m.hoursLeft)
                          : null
                      }
                    />
                  </div>
                ))}
                <Link
                  to="/admin/production/line"
                  className="text-sm underline underline-offset-4"
                >
                  Open the production line
                </Link>
              </div>
            </Panel>
          )}
          {printed && (
            <Panel
              title="Prints it is made in"
              fold={{
                open: isNew || prints.length > 0,
                holds:
                  prints.length > 1
                    ? count(prints.length, 'print')
                    : 'one print',
              }}
            >
              <PartsEditor
                value={prints}
                onChange={setPrints}
                files={printFiles}
                modelKey={modelKey}
                materialId={materialId}
                onUseTotals={(g, h) => {
                  setHours(h);
                  // One colour keeps its row in step with the total.
                  if (colours.length === 1)
                    setColours([{ ...colours[0]!, grams: g }]);
                  else setGrams(g);
                }}
                error={
                  Object.entries(errors).find(([k]) =>
                    k.startsWith('printParts'),
                  )?.[1]
                }
              />
            </Panel>
          )}
        </NotebookPage>
        <NotebookPage notebook={nb} name="price">
          <Panel
            title="Made of"
            fold={{
              open: isNew || made.length > 0 || !printed,
              holds: count(made.length, 'part'),
            }}
          >
            <p className="text-sm text-text-muted">
              Screws, magnets, cables, a box, or another of your products. They
              count in its cost, come off the shelf with each order, and show on
              the invoice.
            </p>
            <ComponentsEditor
              value={made}
              onChange={setMade}
              choices={choices}
              mayPrice={shopProfit !== null}
              error={
                Object.entries(errors).find(([k]) =>
                  k.startsWith('components'),
                )?.[1]
              }
            />
          </Panel>
          <Panel title="Price" anchor="product-price">
            <PricePanel
              materialId={materialId}
              grams={grams}
              printHours={hours}
              modelFileKey={modelKey}
              printFileKeys={printFiles.map((p) => p.key)}
              colours={colours}
              profit={profit}
              onProfit={setProfit}
              priceOverride={priceOverride}
              onPriceOverride={setPriceOverride}
              extraCosts={extraCosts}
              printed={printed}
              components={componentValues(made)}
              onExtraCosts={setExtraCosts}
              priceLinesOff={priceLinesOff}
              onPriceLinesOff={setPriceLinesOff}
              shopProfit={shopProfit}
              errors={errors}
              onPricing={setPricing}
            />
          </Panel>
          {realCost && product && (
            <Panel title="Real cost">
              <RealCostPanel
                cost={realCost}
                grams={product.grams}
                hours={product.printHours}
              />
            </Panel>
          )}
        </NotebookPage>

        <NotebookPage notebook={nb} name="text" first={false}>
          <Panel
            title="Personalised text"
            fold={{ open: isNew || text !== null, holds: text ? 'on' : 'off' }}
          >
            <TextSettingsPanel
              value={text}
              onChange={setText}
              groups={groups}
              logos={logos}
              errors={errors}
            />
            {text && (
              <input type="hidden" name="text" value={JSON.stringify(text)} />
            )}
          </Panel>
        </NotebookPage>
        <NotebookPage notebook={nb} name="light">
          <Panel
            title="Light"
            fold={{
              open: true,
              holds: light
                ? light.panel
                  ? 'lights up, customers’ own panel'
                  : 'lights up'
                : 'off',
            }}
          >
            <LightEditor
              value={light}
              onChange={setLight}
              modelKey={modelKey}
              name={name}
              filaments={filaments}
              printParts={prints.map((p) => p.name)}
              errors={errors}
            />
          </Panel>
        </NotebookPage>
        <NotebookPage notebook={nb} name="options">
          <Panel
            title="Sizes and variants"
            fold={{
              open: isNew || sizes.length > 0,
              holds:
                sizes.length > 0
                  ? count(sizes.length, 'size')
                  : measured.x && measured.y && measured.z
                    ? `${formatSizeCm(measured)}, one size`
                    : 'not measured',
            }}
          >
            <SizesEditor
              measured={measured}
              onMeasured={setMeasured}
              sizes={sizes}
              onSizes={setSizes}
              grams={grams}
              printHours={hours}
              errors={errors}
              materials={materials}
              productMaterialId={materialId}
              partColours={
                colours.some((c) => c.part)
                  ? (partValuesOffered ?? []).map((v) => v.label)
                  : []
              }
            />
          </Panel>

          <Panel
            title="Options customers choose"
            fold={{ open: true, holds: count(options.length, 'option') }}
          >
            <CopyOptions others={others} onCopy={setOptions} />
            <OptionsConfig
              groups={groups}
              value={options}
              onChange={setOptions}
            />
            {optionErrors.length > 0 && (
              <p className="text-sm text-danger">{optionErrors[0]}</p>
            )}
          </Panel>
        </NotebookPage>

        <div className="sticky bottom-0 z-10 -mx-1 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-1 py-3 backdrop-blur">
          <Button
            type="submit"
            disabled={fetcher.state !== 'idle' || saveWhenPriced}
            className="px-6 py-2.5"
          >
            {product ? 'Save product' : 'Create product'}
          </Button>
          {product && (
            <Link
              to={`/products/${product.slug}`}
              className="text-sm underline underline-offset-4"
            >
              View in the shop
            </Link>
          )}
          <SaveStatus state={fetcher.state} result={fetcher.data} />
        </div>
      </fetcher.Form>
    </div>
  );
}

/** Another product's colours, materials and other options, in one click (sizes stay this product's). */
function CopyOptions({
  others,
  onCopy,
}: {
  others: readonly { id: string; name: string }[];
  onCopy: (options: ProductOptionConfig[]) => void;
}) {
  const source = useFetcher<typeof productLoader>();
  const [from, setFrom] = useState('');
  const loaded = source.data?.product;
  if (others.length === 0) return null;
  return (
    <div className="flex flex-wrap items-end gap-2 border-b border-border pb-3">
      <SelectField
        label="Same options as"
        name="copy-options-from"
        value={from}
        onChange={(e) => {
          setFrom(e.currentTarget.value);
          if (e.currentTarget.value)
            source.load(`/admin/products/${e.currentTarget.value}`);
        }}
      >
        <option value="">Choose a product…</option>
        {others.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </SelectField>
      <Button
        variant="secondary"
        disabled={!from || source.state !== 'idle' || loaded?.id !== from}
        onClick={() => loaded && onCopy(loaded.options)}
      >
        Copy its options
      </Button>
    </div>
  );
}

/**
 * What a product needs, in order, each linking to its panel and ticked once it is there: the
 * new-product page reads as five steps instead of one long form.
 */
function SetupSteps({
  steps,
}: {
  steps: readonly {
    to: string;
    label: string;
    /** null: a choice, not something missing. */
    done: boolean | null;
    hint: string;
  }[];
}) {
  return (
    <nav
      aria-label="Steps"
      className="rounded-lg border border-border bg-surface p-4"
    >
      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {steps.map((s, i) => (
          <li
            key={s.label}
            className="grid min-w-0 content-start gap-1 text-sm"
          >
            <a
              href={s.to}
              className="flex items-center gap-2 font-semibold hover:underline"
            >
              <span
                aria-hidden
                className={`grid size-6 shrink-0 place-items-center rounded-full text-xs ${
                  s.done
                    ? 'bg-accent text-on-accent'
                    : 'border border-border text-text-muted'
                }`}
              >
                {s.done ? '✓' : i + 1}
              </span>
              {s.label}
              {s.done === false && <span className="sr-only">(to do)</span>}
              {s.done && <span className="sr-only">(done)</span>}
            </a>
            <span className="text-xs text-text-muted">{s.hint}</span>
          </li>
        ))}
      </ol>
    </nav>
  );
}
