import { metaT, useT } from '~/features/language/use-t';
import type { OrderSettings } from '@forgea/pricing';
import type { CartView, CurrencyQuote, LightPanelView } from '@forgea/types';
import {
  AddCartItemDto,
  LightLogoPanelDto,
  UpdateCartItemDto,
} from '@forgea/validation';
import { useState } from 'react';
import { data, Link } from 'react-router';
import { buttonClass } from '~/components/ui/button';
import { OrderSummary } from '~/features/cart/order-summary';
import { useLiveQuote } from '~/features/cart/live-quote';
import { OptionsPicker } from '~/features/cart/options-picker';
import { jsonField, validateForm } from '~/lib/forms.server';
import type { ApiClient } from '~/lib/api-client.server';
import { apiContext } from '~/lib/request.server';
import { readUploadForm } from '~/lib/upload-guard.server';
import type { Route } from './+types/route';
import { CartLineRow } from './cart-line';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return [{ title: t('Your cart — Forgea') }];
}

export async function loader({ context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  const [cart, settings, currencies] = await Promise.all([
    api.get<CartView>('/cart'),
    api.get<OrderSettings>('/pricing/order-settings'),
    api.get<CurrencyQuote[]>('/currencies'),
  ]);
  if (!cart.ok || !settings.ok || !currencies.ok) {
    // A rate limit stays a 429 ("one moment"); anything else means the API is unavailable.
    const limited = [cart, settings, currencies].some((r) => r.status === 429);
    throw new Response('The cart is unavailable right now', {
      status: limited ? 429 : 503,
    });
  }
  return {
    cart: cart.data,
    settings: settings.data,
    currencies: currencies.data,
  };
}

/** add | update | remove — used by the cart page and by "Add to cart" buttons elsewhere. */
export async function action({ request, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  // "Add to cart" may carry the customer's own light panel (made in their browser).
  const form = await readUploadForm(request, null);
  const intent = form.get('intent');
  const lineId = encodeURIComponent(String(form.get('lineId') ?? ''));

  if (intent === 'add') {
    const panel = await lightPanelOf(api, form);
    if (panel && 'error' in panel)
      return data({ error: panel.error }, { status: panel.status });
    const parsed = validateForm(AddCartItemDto, {
      productId: form.get('productId'),
      quantity: form.get('quantity') ?? 1,
      // The product page sends its choices as JSON: [{ groupId, valueId | text }].
      options: jsonField(form, 'options') ?? [],
      // Its text and logos as the customer made them theirs.
      slots: jsonField(form, 'slots') ?? [],
      // Its own light panel, just stored.
      ...(panel ? { light: { panelId: panel.id } } : {}),
      // Claiming the free offer running for it (the API checks it).
      ...(form.get('freeOfferId')
        ? { freeOfferId: form.get('freeOfferId') }
        : {}),
      // A personalised piece's design (text, fonts, colours), also as JSON.
      ...(jsonField(form, 'design')
        ? {
            design: jsonField(form, 'design'),
            // The browser's measurement of it, when the preview built it.
            ...(jsonField(form, 'measured')
              ? { measured: jsonField(form, 'measured') }
              : {}),
          }
        : {}),
    });
    if (!parsed.ok)
      return data({ error: 'This product can’t be added' }, { status: 400 });
    const r = await api.post('/cart/items', parsed.value);
    return r.ok
      ? { ok: true }
      : data({ error: r.message }, { status: r.status });
  }
  if (intent === 'update') {
    const parsed = validateForm(UpdateCartItemDto, {
      quantity: form.get('quantity'),
    });
    if (!parsed.ok)
      return data(
        { error: 'Choose a quantity from 1 to 999' },
        { status: 400 },
      );
    const r = await api.patch(`/cart/items/${lineId}`, parsed.value);
    return r.ok
      ? { ok: true }
      : data({ error: r.message }, { status: r.status });
  }
  if (intent === 'remove') {
    const r = await api.delete(`/cart/items/${lineId}`);
    return r.ok
      ? { ok: true }
      : data({ error: r.message }, { status: r.status });
  }
  return data({ error: 'Unknown action' }, { status: 400 });
}

/**
 * The customer's own light panel sent with "Add to cart", stored by the API for the line: a
 * picture panel's map (gzipped; the picture itself never leaves their browser), or their logo
 * placed in flat colours; with the colours they chose. Null when the line has none.
 */
async function lightPanelOf(
  api: ApiClient,
  form: FormData,
): Promise<{ id: string } | { error: string; status: number } | null> {
  const productId = String(form.get('productId') ?? '');
  const map = form.get('lightMap');
  const mode = form.get('lightMode');
  if (map instanceof File && typeof mode === 'string') {
    const upload = new FormData();
    upload.set('productId', productId);
    upload.set('mode', mode);
    const mixed = jsonField(form, 'lightColours');
    if (mixed && typeof mixed === 'object') {
      // The two colours a blended panel is mixed from (the API checks them).
      if ('MAGENTA' in mixed) upload.set('firstColour', String(mixed.MAGENTA));
      if ('GOLD' in mixed) upload.set('secondColour', String(mixed.GOLD));
    }
    upload.set('file', map, 'panel.gz');
    const r = await api.postForm<LightPanelView>('/light-panels', upload);
    return r.ok ? { id: r.data.id } : { error: r.message, status: r.status };
  }
  const logo = jsonField(form, 'lightLogo');
  if (!logo || typeof logo !== 'object') return null;
  const parsed = validateForm(LightLogoPanelDto, { ...logo, productId });
  if (!parsed.ok) return { error: 'Check your logo on the panel', status: 400 };
  const r = await api.post<LightPanelView>('/light-panels/logo', parsed.value);
  return r.ok ? { id: r.data.id } : { error: r.message, status: r.status };
}

export default function Cart({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { cart, settings, currencies } = loaderData;
  const [options, setOptions] = useState({
    delivery: true,
    rush: false,
    currency: 'USD',
  });
  const live = useLiveQuote(
    cart.lines,
    settings,
    options,
    currencies,
    options.currency,
  );

  if (cart.lines.length === 0) {
    return (
      <main className="mx-auto grid max-w-3xl gap-4 px-4 py-16">
        <h1 className="font-display text-4xl font-bold">
          {t('Your cart is empty')}
        </h1>
        <p className="text-text-muted">
          {t('Find something in the shop, or tell us about a custom piece.')}
        </p>
        <p>
          <Link to="/shop" className={buttonClass()}>
            {t('Go to the shop')}
          </Link>
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto grid max-w-6xl gap-8 px-4 py-10 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <section
        aria-labelledby="cart-heading"
        className="grid content-start gap-4"
      >
        <h1 id="cart-heading" className="font-display text-4xl font-bold">
          {t('Your cart')}
        </h1>
        <ul className="grid gap-3">
          {cart.lines.map((line) => (
            <li key={line.id}>
              <CartLineRow line={line} />
            </li>
          ))}
        </ul>
      </section>
      <aside className="grid content-start gap-4">
        <OptionsPicker
          value={options}
          currencies={currencies}
          onChange={setOptions}
        />
        {live && <OrderSummary live={live} />}
        <Link
          to={`/checkout?${new URLSearchParams({
            delivery: String(options.delivery),
            rush: String(options.rush),
            currency: options.currency,
          })}`}
          className={buttonClass('primary', 'w-full py-3 text-base')}
        >
          {t('Checkout')}
        </Link>
      </aside>
    </main>
  );
}
