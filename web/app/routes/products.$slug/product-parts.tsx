import { useT } from '~/features/language/use-t';
import type { ProductPiece } from '@forgea/types';
import { CART_QUANTITY_MAX } from '@forgea/validation/constants';
import { type ReactNode, useState } from 'react';
import { Link, useFetcher } from 'react-router';
import { Busy } from '~/components/brand/busy';
import { Button, buttonClass } from '~/components/ui/button';

/**
 * What every product page shares, whatever the piece (a catalog product, a text design, a board
 * designed freely): its breadcrumb and title, and the cart form's quantity, button and answer.
 */

/** The breadcrumb, the product's name (a style's piece's) and description; `children` add to the header. */
export function ProductHeading({
  product,
  children,
}: {
  product: {
    name: string;
    piece: ProductPiece | null;
    description: string;
    category: { slug: string; name: string } | null;
  };
  children?: ReactNode;
}) {
  const t = useT();
  return (
    <>
      <nav aria-label={t('Breadcrumb')} className="text-sm text-text-muted">
        <Link to="/shop" className="hover:underline">
          {t('Shop')}
        </Link>
        {product.category && (
          <>
            {' / '}
            <Link
              to={`/shop?category=${product.category.slug}`}
              className="hover:underline"
            >
              {t(product.category.name)}
            </Link>
          </>
        )}
      </nav>
      <header className="grid gap-2">
        <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold tracking-tight text-balance">
          {t(product.piece?.name ?? product.name)}
        </h1>
        <Description text={t(product.description)} />
        {children}
      </header>
    </>
  );
}

/** Longer than this, a description starts as its first lines. */
const SHORT = 180;

function Description({ text }: { text: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const folds = text.length > SHORT;
  return (
    <div className="max-w-[60ch]">
      <p
        dir="auto"
        className={`text-text-muted ${folds && !open ? 'line-clamp-3' : ''} ${folds ? '' : 'text-lg'}`}
      >
        {text}
      </p>
      {folds && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="min-h-11 text-sm font-semibold underline underline-offset-4"
        >
          {open ? t('Read less') : t('Read more')}
        </button>
      )}
    </div>
  );
}

/**
 * The product put in the cart: `fields` are what the cart is told (the product, its options,
 * design, slots; empty ones are left out), with how many. "Added" shows while `sameAs` (the
 * design, or the choices) is what went in: another size or colour is a new line. `waiting`
 * says what is still missing; `blocked` keeps the button off.
 */
export function AddToCartForm({
  fields,
  sameAs,
  waiting,
  blocked,
  prepare,
}: {
  fields: Record<string, string | null | undefined>;
  sameAs: string;
  waiting: string | null;
  blocked: boolean;
  /**
   * Made just before it is sent (a light panel made from the customer's picture): more fields,
   * files among them, or why it can't be added yet.
   */
  prepare?:
    | (() => Promise<
        { fields: Record<string, string | Blob> } | { error: string }
      >)
    | undefined;
}) {
  const [quantity, setQuantity] = useState(1);
  const cart = useFetcher<{ ok?: boolean; error?: string }>();
  const [addedFor, setAddedFor] = useState<string | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [notReady, setNotReady] = useState<string | null>(null);
  const added =
    cart.state === 'idle' && cart.data?.ok === true && addedFor === sameAs;
  return (
    <>
      <cart.Form
        method="post"
        action="/cart"
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          setAddedFor(sameAs);
          setNotReady(null);
          if (!prepare) return;
          e.preventDefault();
          const form = new FormData(e.currentTarget);
          setPreparing(true);
          void prepare()
            .then((r) => {
              if ('error' in r) return setNotReady(r.error);
              for (const [name, value] of Object.entries(r.fields))
                if (value instanceof Blob) form.set(name, value, `${name}.gz`);
                else form.set(name, value);
              void cart.submit(form, {
                method: 'post',
                action: '/cart',
                encType: 'multipart/form-data',
              });
            })
            .finally(() => setPreparing(false));
        }}
      >
        <input type="hidden" name="intent" value="add" />
        {Object.entries(fields).map(
          ([name, value]) =>
            value && (
              <input key={name} type="hidden" name={name} value={value} />
            ),
        )}
        <QuantityField value={quantity} onChange={setQuantity} />
        <AddToCartButton
          waiting={waiting}
          disabled={blocked}
          busy={preparing || cart.state !== 'idle'}
          added={added}
        />
      </cart.Form>
      <CartAnswer error={notReady ?? cart.data?.error} added={added} />
    </>
  );
}

/** How many to add (the cart form's `quantity`). */
function QuantityField({
  value,
  onChange,
}: {
  value: number;
  onChange: (quantity: number) => void;
}) {
  const t = useT();
  return (
    <label className="grid gap-1 text-sm">
      <span>{t('Quantity')}</span>
      <input
        type="number"
        name="quantity"
        autoComplete="off"
        min={1}
        max={CART_QUANTITY_MAX}
        value={value}
        onChange={(e) => onChange(Number(e.currentTarget.value) || 1)}
        className="w-20 rounded-md border border-border bg-surface px-2 py-2"
      />
    </label>
  );
}

/**
 * The cart form's button: what is still missing (`waiting`, e.g. "Type your text first"), else
 * adding, added, or "Add to cart".
 */
function AddToCartButton({
  waiting,
  disabled,
  busy,
  added,
}: {
  waiting: string | null;
  disabled: boolean;
  busy: boolean;
  added: boolean;
}) {
  const t = useT();
  return (
    <Button
      type="submit"
      disabled={disabled || busy}
      className="flex-1 py-2.5 text-base"
    >
      {waiting ??
        (busy ? (
          <Busy label={t('Adding…')} />
        ) : added ? (
          t('Added — add another')
        ) : (
          t('Add to cart')
        ))}
    </Button>
  );
}

/** What the cart said: its refusal, or that the piece is in it. */
function CartAnswer({
  error,
  added,
}: {
  error: string | undefined;
  added: boolean;
}) {
  const t = useT();
  return (
    <>
      {error && <p className="text-sm text-danger">{t.message(error)}</p>}
      {added && (
        <p className="text-sm">
          {t('In your cart.')}{' '}
          <Link to="/cart" className={buttonClass('quiet')}>
            {t('View cart')}
          </Link>
        </p>
      )}
    </>
  );
}
