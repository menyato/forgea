import { metaT, useT } from '~/features/language/use-t';
import { CurrencyConverter, type OrderSettings } from '@forgea/pricing';
import {
  PRODUCT_SIZE_GROUP_ID,
  formatSizeCm,
  type CurrencyQuote,
  type CustomerLogoView,
  type ModelPieces,
  OptionKind,
  type OptionSelection,
  type ProductDetail,
  type ProductOption,
} from '@forgea/types';
import { ProductPriceDto } from '@forgea/validation';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  data,
  NavigationType,
  useFetcher,
  useLocation,
  useNavigationType,
  useRouteLoaderData,
  type ShouldRevalidateFunctionArgs,
} from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { Money } from '~/components/money';
import { Button, buttonClass } from '~/components/ui/button';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import {
  type ModelPick,
  ModelViewer,
} from '~/features/model-viewer/model-viewer';
import { useWants3D } from '~/features/model-viewer/device';
import { productJsonLd, seoMeta, siteOrigin } from '~/features/seo/seo';
import { jsonField, validateForm } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import { unlessAsking } from '~/lib/revalidate';
import type { loader as rootLoader } from '~/root';
import type { Route } from './+types/route';
import { isLong, OptionList } from './option-list';
import type { Choices } from './option-picker';
import { BOARD_STYLES, DRAWING, faceAt } from '@forgea/text3d/design';
import { BoardDesigner } from './board-designer';
import { TextDesigner } from './text-designer';
import { FreeOfferBox } from './free-offer-box';
import type { DrawingFace, SlotChoice } from '@forgea/text3d/design';
import {
  SlotInputs,
  slotChoicesJson,
} from '~/features/design-slots/slot-inputs';
import { slotsInPrint } from '~/features/design-slots/slots-in-print';
import { useSlotExtras } from '~/features/design-slots/use-slot-extras';
import { translatorOf } from '~/features/language/language.server';
import { depositRule } from '~/features/orders/deposit-rule';
import { LightMaker } from '~/features/light-maker/light-maker';
import { lampOf, lightParts } from '~/features/light-maker/light-parts';
import {
  type PanelInput,
  useLightPanel,
} from '~/features/light-maker/use-light-panel';
import { LightSwitch, ViewToggle } from '~/features/model-viewer/light-switch';
import { AddToCartForm, ProductHeading } from './product-parts';
import {
  choose,
  coloursIn,
  designIn,
  designQuery,
  isWearing,
  modelColours,
  named,
  optionsFor,
  pickedPieces,
  startingWith,
  surprise,
  wearing,
} from './part-colours';
import { ProductMedia, viewSize } from './product-media';
import { LikenessBox } from './likeness-box';
import { ShareDesign } from './share-design';
import { StylePicker } from './style-picker';
import {
  STUDIO_PAGES,
  StudioHeader,
  StudioTiles,
  type StudioPage,
  useStudio,
} from './studio';
import {
  type Brush,
  colourInPrint,
  drawnTo,
  erasedAt,
  type Mark,
  marksNow,
  reliefOf,
  stuckOn,
  type Tool,
  undone,
  usedOf,
} from '~/features/drawing/drawing';
import { DrawTools } from '~/features/drawing/draw-tools';
import { useMarkExtras } from '~/features/drawing/use-mark-extras';

export function meta({ loaderData: d, matches }: Route.MetaArgs) {
  const t = metaT(matches);
  if (!d) return [{ title: t('Product not found — Forgea') }];
  const origin = siteOrigin(matches);
  return [
    ...seoMeta({
      origin,
      path: `/products/${d.product.slug}`,
      title: `${t(d.product.name)} — Forgea`,
      description: t(d.product.description).slice(0, 160),
      // The first photo, when the product has one; otherwise the brand card.
      image: d.product.imageKeys[0] && `/media/${d.product.imageKeys[0]}`,
    }),
    ...(origin ? [productJsonLd(d.product, origin)] : []),
  ];
}

/**
 * A live price never loads the product again: it did not change, and a light panel would be made
 * and priced again. Only here, not in `unlessAsking`: the shell still loads after a price, or one
 * that answers while the cart is being counted would leave the header's old count (the router
 * drops an older reload when a newer post ends).
 */
export function shouldRevalidate(args: ShouldRevalidateFunctionArgs) {
  return args.formData?.get('intent') === 'live-price'
    ? false
    : unlessAsking(args);
}

export async function loader({ params, context, request }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [product, currencies, settings] = await Promise.all([
    api.get<ProductDetail>(`/products/${encodeURIComponent(params.slug)}`),
    api.get<CurrencyQuote[]>('/currencies'),
    api.get<OrderSettings>('/pricing/order-settings'),
  ]);
  if (!product.ok)
    throw new Response('Product not found', { status: product.status });
  return {
    product: product.data,
    lbp: currencies.ok
      ? (currencies.data.find((c) => c.code === 'LBP') ?? null)
      : null,
    deposit: settings.ok
      ? depositRule(settings.data, translatorOf(request))
      : null,
  };
}

/** The live price for the current choices (the API prices; the browser only measures). */
export async function action({ request, params, context }: Route.ActionArgs) {
  const form = await request.formData();
  const design = jsonField(form, 'design');
  const measured = jsonField(form, 'measured');
  const light = jsonField(form, 'light');
  const parsed = validateForm(ProductPriceDto, {
    options: jsonField(form, 'options') ?? [],
    slots: jsonField(form, 'slots') ?? [],
    // The customer's own light panel as their browser made it (measured, not yet sent).
    ...(light ? { light } : {}),
    ...(design ? { design } : {}),
    // What the browser built for the 3D preview: priced without building it again.
    ...(design && measured ? { measured } : {}),
  });
  if (!parsed.ok) return data({ error: 'Check your choices' }, { status: 400 });
  const r = await context.get(apiContext).post<{
    unitPrice: string;
  }>(`/products/${encodeURIComponent(params.slug)}/price`, parsed.value);
  return r.ok
    ? { unitPrice: r.data.unitPrice }
    : data({ error: r.message }, { status: r.status });
}

const toSelections = (options: readonly ProductOption[], choices: Choices) =>
  options.flatMap((o): OptionSelection[] => {
    const v = choices[o.groupId]?.trim();
    if (!v) return [];
    return [
      o.kind === OptionKind.TEXT
        ? { groupId: o.groupId, text: v }
        : { groupId: o.groupId, valueId: v },
    ];
  });

export default function ProductPage({ loaderData }: Route.ComponentProps) {
  // Personalised: the customer designs their piece and sees it in 3D.
  if (
    loaderData.product.text &&
    BOARD_STYLES.includes(loaderData.product.text.style)
  )
    return (
      <BoardDesigner
        product={loaderData.product}
        offer={loaderData.product.text}
      />
    );
  if (loaderData.product.text)
    return (
      <TextDesigner
        product={loaderData.product}
        offer={loaderData.product.text}
      />
    );
  // Keyed: another style of its family is another piece, with its own model and choices.
  return <CatalogProduct key={loaderData.product.id} {...loaderData} />;
}

function CatalogProduct({
  product,
  lbp,
  deposit,
}: Route.ComponentProps['loaderData']) {
  const t = useT();
  const root = useRouteLoaderData<typeof rootLoader>('root');
  const store = root?.store ?? null;
  // The free offer running now, when it is this piece (claimed with the choices on this
  // page; a text-studio piece sends its design from its own form, not offered free yet).
  const freeOffer =
    root?.offer?.product.id === product.id && !product.text ? root.offer : null;
  // Coming from another style of its family, the choices made there come along (only on a
  // click: a page loaded afresh starts as the server drew it). A link may say a design itself.
  const { state, search } = useLocation();
  const brought = (state as { choices?: unknown } | null)?.choices;
  const clicked = useNavigationType() !== NavigationType.Pop;
  const [choices, setChoices] = useState<Choices>(() =>
    startingWith(product, (clicked && brought) || designIn(search)),
  );
  const options = useMemo(
    () => optionsFor(product, choices),
    [product, choices],
  );
  const pricing = useFetcher<typeof action>();

  const selections = useMemo(
    () => toSelections(options, choices),
    [options, choices],
  );
  const missing = options.filter(
    (o) => o.required && !choices[o.groupId]?.trim(),
  );
  const optionsJson = JSON.stringify(selections);
  // Its text and logos, as the customer makes them theirs.
  const [slotsMade, setSlotChoices] = useState<Record<string, SlotChoice>>({});
  // Logos the customer brought: shown in 3D with the product's own.
  const [ownLogos, setOwnLogos] = useState<CustomerLogoView[]>([]);
  const addOwnLogo = useCallback(
    (logo: CustomerLogoView) =>
      setOwnLogos((all) =>
        all.some((l) => l.id === logo.id) ? all : [...all, logo],
      ),
    [],
  );
  const allSlots = useMemo(
    () =>
      product.slots && {
        ...product.slots,
        // What is drawn on it goes its own way: it follows the pointer.
        slots: product.slots.slots.filter((s) => s.kind !== 'DRAWING'),
        logos: [
          ...product.slots.logos,
          ...ownLogos.map((l) => ({
            id: l.id,
            outline: l.outline,
            inks: l.inks,
          })),
        ],
      },
    [product.slots, ownLogos],
  );
  // In the colours of the piece, where one print takes only so many.
  const { offer: slotsOffer, choices: slotChoices } = useMemo(() => {
    const inPrint = coloursIn(product, choices);
    return allSlots && inPrint
      ? slotsInPrint(allSlots, slotsMade, inPrint)
      : { offer: allSlots, choices: slotsMade };
  }, [product, choices, allSlots, slotsMade]);
  // What the customer drew on it, kept on the pieces as the file has them.
  const picked = useMemo(
    () => pickedPieces(product, choices),
    [product, choices],
  );
  const wants3D = useWants3D();
  const [pieces, setPieces] = useState<ModelPieces | null>(null);
  const [marks, setMarks] = useState<readonly Mark[]>([]);
  const drawingPlace = product.slots?.slots.find((s) => s.kind === 'DRAWING');
  const drawable =
    !!product.modelKey && !!slotsOffer?.colours.length && !!drawingPlace;
  // The only faces that take a drawing, where the writing is inlaid. The same list until it
  // changes: product data loaded again must not make the drawing again.
  const facesJson = JSON.stringify(drawingPlace?.faces ?? null);
  const faces = useMemo(
    () => (JSON.parse(facesJson) as DrawingFace[] | null) ?? undefined,
    [facesJson],
  );
  const [missed, setMissed] = useState(false);
  const inkNow = useMemo(
    () => colourInPrint(slotsOffer?.colours ?? [], coloursIn(product, choices)),
    [slotsOffer, product, choices],
  );
  const drawn = useMemo(
    () => marksNow(marks, pieces, picked, inkNow),
    [marks, pieces, picked, inkNow],
  );
  const hexOf = useCallback(
    (id: string) =>
      slotsOffer?.colours.find((c) => c.id === id)?.swatchHex ?? '#888888',
    [slotsOffer],
  );
  const markExtras = useMarkExtras(drawn, hexOf, faces);
  const slotsJson = useMemo(
    () =>
      slotChoicesJson(
        drawn.length
          ? { ...slotChoices, [DRAWING.slotId]: { marks: drawn } }
          : slotChoices,
      ),
    [slotChoices, drawn],
  );
  const {
    extras,
    movable,
    problem: slotProblem,
    // Made for the 3D view: not before there is one.
  } = useSlotExtras(wants3D ? slotsOffer : null, slotChoices);
  // Its light: on or off, its panel taken out to see its back, the customer's own panel.
  // The same object until its settings change: product data loaded again (after adding to the
  // cart, say) must not make the customer's panel again.
  const lightSettings = JSON.stringify(product.light);
  const light = useMemo(
    () => JSON.parse(lightSettings) as typeof product.light,
    [lightSettings],
  );
  const [lit, setLit] = useState(false);
  const [out, setOut] = useState(false);
  const [panelInput, setPanelInput] = useState<PanelInput | null>(null);
  // A picture chosen that can't be made into a panel yet: why.
  const [panelWaiting, setPanelWaiting] = useState<string | null>(null);
  const onPanel = useCallback(
    (input: PanelInput | null, waiting: string | null) => {
      setPanelInput(input);
      setPanelWaiting(waiting);
    },
    [],
  );
  const ownPanel = useLightPanel(light, panelInput);
  const lightJson = ownPanel.measure
    ? JSON.stringify({
        mode: ownPanel.measure.mode,
        volumes: ownPanel.measure.volumes,
        swaps: ownPanel.measure.swaps,
      })
    : '';
  const parts = useMemo(
    () =>
      light ? lightParts(light, { own: !!ownPanel.extra, out }) : undefined,
    [light, ownPanel.extra, out],
  );
  const lamp = useMemo(() => (light ? lampOf(light) : undefined), [light]);
  const shownExtras = useMemo(
    () => [
      ...extras,
      ...markExtras,
      ...(ownPanel.extra ? [ownPanel.extra] : []),
    ],
    [extras, markExtras, ownPanel.extra],
  );
  const { mapNow } = ownPanel;
  const preparePanel = useMemo(() => {
    if (!panelInput) return undefined;
    return async (): Promise<
      { fields: Record<string, string | Blob> } | { error: string }
    > => {
      if (panelInput.mode === 'FLAT')
        return {
          fields: {
            lightLogo: JSON.stringify({
              logoId: panelInput.logo.id,
              roles: panelInput.roles,
              colours: panelInput.colours,
              place: panelInput.place,
            }),
          },
        };
      const map = await mapNow();
      if (!map)
        return {
          error: t('Your panel is still being made: try again in a moment'),
        };
      return {
        fields: {
          lightMode: panelInput.mode,
          ...(panelInput.colours
            ? { lightColours: JSON.stringify(panelInput.colours) }
            : {}),
          lightMap: new Blob([map as BlobPart], { type: 'application/gzip' }),
        },
      };
    };
  }, [panelInput, mapNow]);

  // A logo dragged on the model itself.
  const moveSlot = useCallback(
    (slotId: string, place: NonNullable<SlotChoice['place']>) =>
      setSlotChoices((all) => ({
        ...all,
        [slotId]: { ...all[slotId], place },
      })),
    [],
  );

  // The editor over the whole page, and what the pointer does on the model there.
  const [studio, setStudio] = useState<StudioPage | null>(null);
  const [tool, setTool] = useState<Tool>('line');
  const [brush, setBrush] = useState<Brush>({
    colour: '',
    width: 1.6,
    motif: 'HEART',
    size: 8,
    turn: 0,
  });
  // Only colours the print has now.
  const inkColours = useMemo(
    () => (slotsOffer?.colours ?? []).filter((c) => inkNow(c.id) === c.id),
    [slotsOffer, inkNow],
  );
  // On the faces with writing it starts in the writing's colour, which shows on them.
  const firstInk = (faces && drawingPlace?.colour) || inkColours[0]?.id;
  const ink = inkNow(brush.colour || (firstInk ?? ''));
  const stroke = useRef({ id: 0, going: false });
  const onDraw = useCallback(
    (pick: ModelPick, done: boolean) => {
      const now = stroke.current;
      if (!now.going) now.id++;
      now.going = !done;
      const spot = pick.own();
      const id = now.id;
      const off =
        !!faces && tool !== 'erase' && !faceAt(faces, spot.origin, spot.normal);
      setMissed(off);
      if (off) return;
      // Bent to the surface once it is let go: feeling it takes a moment.
      const relief =
        tool === 'sticker' && done && !faces
          ? reliefOf(
              pick.relief(brush.size, brush.turn, DRAWING.reliefSide),
              brush.size,
            )
          : undefined;
      setMarks((all) =>
        tool === 'erase'
          ? erasedAt(all, spot)
          : tool === 'sticker'
            ? stuckOn(all, id, { ...brush, colour: ink }, spot, relief)
            : drawnTo(all, id, { ...brush, colour: ink }, spot),
      );
    },
    [tool, brush, ink, faces],
  );
  const drawing = studio === 'draw' && drawable && tool !== 'turn';
  const main = useStudio(studio !== null, () => setStudio(null));

  // Re-price as choices change; typing a name waits for a pause.
  const { submit: requestPrice } = pricing;
  const complete = missing.length === 0;
  useEffect(() => {
    if (!complete) return;
    const timer = setTimeout(
      () =>
        void requestPrice(
          {
            intent: 'live-price',
            options: optionsJson,
            slots: slotsJson,
            ...(lightJson ? { light: lightJson } : {}),
          },
          { method: 'post' },
        ),
      250,
    );
    return () => clearTimeout(timer);
  }, [requestPrice, optionsJson, slotsJson, lightJson, complete]);

  const quoted =
    pricing.data && 'unitPrice' in pricing.data ? pricing.data.unitPrice : null;
  const priceError =
    pricing.data && 'error' in pricing.data ? pricing.data.error : null;
  const unitPrice = quoted ?? product.price;
  const lbpPrice = lbp
    ? new CurrencyConverter(lbp, lbp.rate).convert(unitPrice)
    : null;
  // A one-colour model shows in the chosen colour; a 3MF's parts each in their own choice.
  const color = product.options
    .filter((o) => !o.recolours)
    .flatMap((o) => o.choices)
    .find(
      (c) => c.swatchHex && Object.values(choices).includes(c.id),
    )?.swatchHex;
  const recolour = useMemo(
    () => modelColours(product, choices),
    [product, choices],
  );
  const { modelKey } = product;
  const long = isLong(options);
  const nameable = !!slotsOffer?.slots.some((s) => s.editable);
  const has: Record<StudioPage, boolean> = {
    looks: long || product.looks.length > 0,
    shape: options.some(
      (o) => !o.recolours && o.groupId !== PRODUCT_SIZE_GROUP_ID,
    ),
    colours: options.some(
      (o) => o.recolours || o.groupId === PRODUCT_SIZE_GROUP_ID,
    ),
    draw: drawable,
    name: nameable,
  };
  const pages = (Object.keys(STUDIO_PAGES) as StudioPage[]).filter(
    (p) => has[p],
  );
  // What the page itself leaves to the editor, each with what is there.
  const some = (all: readonly ProductOption[]) =>
    all.length > 3
      ? t(
          '{0} and {1} more',
          all
            .slice(0, 3)
            .map((o) => t(o.name))
            .join(', '),
          all.length - 3,
        )
      : all.map((o) => t(o.name)).join(', ');
  const about: Partial<Record<StudioPage, string>> = {
    ...(long && {
      shape: some(
        options.filter(
          (o) => !o.recolours && o.groupId !== PRODUCT_SIZE_GROUP_ID,
        ),
      ),
      colours: some(options.filter((o) => o.recolours)),
      name: t('Your words or your logo on it'),
    }),
    draw: t('Draw on it, add hearts and stars'),
  };
  const on = (page: StudioPage) =>
    studio === null ? !long || !modelKey || page === 'looks' : studio === page;

  return (
    <main
      ref={main}
      className={
        studio
          ? 'fixed inset-0 z-50 grid grid-rows-[minmax(0,45fr)_minmax(0,55fr)] bg-background lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-1'
          : `${PAGE_WIDTH} flex flex-col gap-x-12 gap-y-8 pb-10 sm:pt-8 lg:grid lg:grid-cols-[minmax(0,7fr)_minmax(22rem,5fr)]`
      }
    >
      {/* Edge to edge on phones, and in view above a long list of choices; beside the details,
          and sticky, on wider screens. */}
      <div
        className={
          studio
            ? 'min-h-0'
            : `-mx-4 sm:mx-0 lg:sticky lg:top-24 lg:self-start ${long ? 'max-lg:sticky max-lg:top-16 max-lg:z-10 sm:max-lg:top-18 max-lg:bg-background' : ''}`
        }
      >
        {modelKey || product.imageKeys.length > 0 ? (
          <ProductMedia
            small={long}
            fill={studio !== null}
            name={t(product.name)}
            photos={product.imageKeys}
            focus={
              optionsJson + slotsJson + (ownPanel.extra ? 'own-panel' : '')
            }
            model={
              modelKey
                ? (className) => (
                    <ModelViewer
                      modelKey={modelKey}
                      label={t(product.name)}
                      color={color ?? undefined}
                      recolour={recolour}
                      picked={picked}
                      extras={shownExtras}
                      movable={movable}
                      onMove={moveSlot}
                      onPieces={setPieces}
                      onDrag={drawing ? onDraw : undefined}
                      held={studio !== null}
                      eyeLevel={product.likeness}
                      // A logo or a picture to place: it must not turn away from whoever is
                      // placing it.
                      still={
                        studio !== null ||
                        marks.length > 0 ||
                        movable.length > 0 ||
                        panelInput !== null
                      }
                      parts={parts}
                      lit={lit}
                      lamp={lamp}
                      controls={
                        light && (
                          <>
                            <LightSwitch on={lit} onChange={setLit} />
                            {light.panel && (
                              <ViewToggle pressed={out} onChange={setOut}>
                                {t('Take the panel out')}
                              </ViewToggle>
                            )}
                          </>
                        )
                      }
                      className={className}
                    />
                  )
                : null
            }
          />
        ) : (
          <div
            aria-hidden="true"
            className={`grid aspect-square place-items-center bg-surface font-display text-5xl font-bold text-text-muted ${viewSize(false)}`}
          >
            {product.material.code}
          </div>
        )}
      </div>

      <div
        className={
          studio
            ? 'flex min-h-0 flex-col border-border max-lg:border-t lg:border-s'
            : 'grid content-start gap-6 lg:py-4'
        }
      >
        {studio ? (
          <StudioHeader
            name={t(product.piece?.name ?? product.name)}
            pages={pages}
            page={studio}
            onPage={setStudio}
            onClose={() => setStudio(null)}
          />
        ) : (
          <ProductHeading product={product}>
            {product.size && (
              <p className="text-sm">
                {t('Size:')} <bdi dir="ltr">{formatSizeCm(product.size)}</bdi>{' '}
                <span className="text-text-muted">
                  {t('(width × depth × height)')}
                </span>
              </p>
            )}
            {product.designer && (
              <p className="text-sm">
                {t('Designed by')} {product.designer}
              </p>
            )}
          </ProductHeading>
        )}

        <div
          className={
            studio
              ? 'grid min-h-0 flex-1 content-start gap-6 overflow-y-auto px-4 py-5 sm:px-6'
              : 'contents'
          }
        >
          {!studio && (
            <>
              <StylePicker
                styles={product.styles}
                current={product.slug}
                choices={named(product, choices)}
              />
              {modelKey && (drawable || long) && (
                <StudioTiles pages={pages} about={about} onOpen={setStudio} />
              )}
            </>
          )}

          {(on('looks') || on('shape') || on('colours')) && (
            <OptionList
              page={
                studio === 'looks' || studio === 'shape' || studio === 'colours'
                  ? studio
                  : undefined
              }
              options={options}
              choices={choices}
              onChoose={(o, v) =>
                setChoices((c) => choose(product, c, o, v) ?? c)
              }
              looks={product.looks}
              wears={(look) => isWearing(product, choices, look)}
              onLook={(look) =>
                setChoices((c) => wearing(product, c, look.picks))
              }
              onSurprise={() => setChoices((c) => surprise(product, c))}
              onStartAgain={() => setChoices(startingWith(product, null))}
              share={
                <ShareDesign
                  name={t(product.name)}
                  path={`/products/${product.slug}${designQuery(product, choices)}`}
                />
              }
              full={(o, v) =>
                !!o.recolours && choose(product, choices, o, v) === null
              }
            />
          )}
          {studio === 'draw' && (
            <DrawTools
              tool={tool}
              onTool={setTool}
              brush={{ ...brush, colour: ink }}
              onBrush={(patch) => setBrush((b) => ({ ...b, ...patch }))}
              colours={inkColours}
              used={usedOf(marks)}
              onFaces={!!faces}
              missed={missed}
              onUndo={() => setMarks(undone)}
              onClear={() => setMarks([])}
            />
          )}
          {on('colours') &&
            product.colouring?.max &&
            options.some((o) => o.recolours) && (
              <p className="text-sm text-text-muted">
                {t.rich(
                  'One print takes up to {0} colours. A colour that is greyed out fits once two parts share one.',
                  product.colouring.max,
                )}
              </p>
            )}

          {slotsOffer && on('name') && (
            <SlotInputs
              offer={slotsOffer}
              choices={slotChoices}
              movable={movable}
              onChange={setSlotChoices}
              onLogo={addOwnLogo}
            />
          )}
          {slotProblem && (
            <p className="text-sm text-danger">{t.message(slotProblem)}</p>
          )}
        </div>
        {light?.panel && (
          <div className={studio ? 'hidden' : 'contents'}>
            <LightMaker
              light={light}
              working={ownPanel.working}
              problem={ownPanel.problem}
              onInput={onPanel}
            />
          </div>
        )}

        <div
          className={
            studio
              ? 'flex flex-wrap items-end gap-x-5 gap-y-2 border-t border-border px-4 py-3 sm:px-6'
              : 'contents'
          }
        >
          <div aria-live="polite" className="grid gap-1">
            <p className={`font-bold ${studio ? 'text-2xl' : 'text-3xl'}`}>
              {missing.length > 0 && t('from ')}
              <Money amount={unitPrice} />
              {!studio && pricing.state !== 'idle' && (
                <span className="ms-2 text-sm font-normal text-text-muted">
                  {t('updating…')}
                </span>
              )}
            </p>
            {!studio && lbpPrice && lbp && (
              <p className="text-sm text-text-muted">
                ≈ <Money amount={lbpPrice} currency={lbp} /> {t('each')}
              </p>
            )}
            {!studio && product.isCustom && deposit && (
              <p className="text-sm">{deposit}</p>
            )}
            {priceError && (
              <p className="text-sm text-danger">{t.message(priceError)}</p>
            )}
          </div>

          {!studio && freeOffer && (
            <FreeOfferBox
              offer={freeOffer}
              productId={product.id}
              optionsJson={optionsJson}
              slotsJson={slotsJson}
              disabled={missing.length > 0}
            />
          )}

          <div className={studio ? 'min-w-0 flex-1' : 'contents'}>
            <AddToCartForm
              fields={{
                productId: product.id,
                options: optionsJson,
                slots: slotsJson,
              }}
              sameAs={`${optionsJson}${slotsJson}${ownPanel.version}`}
              prepare={preparePanel}
              waiting={
                missing.length > 0
                  ? t(
                      'Choose {0}',
                      missing.map((o) => t(o.name)).join(t(' and ')),
                    )
                  : (panelWaiting ??
                    (ownPanel.working ? t('Making your panel…') : null))
              }
              blocked={
                missing.length > 0 || panelWaiting !== null || ownPanel.working
              }
            />
          </div>
        </div>
        {!studio && product.likeness && (
          <LikenessBox
            slug={product.slug}
            colours={options
              .filter((o) => o.groupId !== PRODUCT_SIZE_GROUP_ID)
              .map((o) => [o.name, named(product, choices)[o.name] ?? ''])}
          />
        )}
        {!studio && store && (
          <WhatsAppLink
            phone={store.whatsappPhone}
            message={t('Hello Forgea! A question about "{0}".', product.name)}
            className={buttonClass('secondary', 'justify-self-start')}
          >
            {t('Ask about this on WhatsApp')}
          </WhatsAppLink>
        )}
      </div>
    </main>
  );
}
