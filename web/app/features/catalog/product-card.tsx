import { useT } from '~/features/language/use-t';
import { CurrencyConverter } from '@forgea/pricing';
import type { CurrencyQuote, ProductListItem } from '@forgea/types';
import { useState } from 'react';
import { Link } from 'react-router';
import { Money } from '~/components/money';
import { buttonClass } from '~/components/ui/button';
import { AddToCart } from '~/features/cart/add-to-cart';
import { NEUTRAL_MODEL } from '~/features/model-viewer/model-source';
import { ModelThumbnail } from '~/features/model-viewer/model-thumbnail';

/** The cards side by side: two across on a phone, as many as fit on wider screens. */
export const PRODUCT_GRID =
  'grid grid-cols-2 gap-x-3 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(min(100%,17rem),1fr))] sm:gap-x-6 sm:gap-y-10';
/** How many of them a phone shows before any scrolling. */
const IN_VIEW = 4;

/**
 * One catalog tile: the product's picture in the studio's light (its 3D model turns under a
 * mouse), then name, price and the next step. `place`: which one it is in its list.
 */
export function ProductCard({
  product,
  lbp,
  place = IN_VIEW,
}: {
  product: ProductListItem;
  lbp: CurrencyQuote | null | undefined;
  place?: number;
}) {
  const t = useT();
  const [active, setActive] = useState(false);
  const name = t(product.piece?.name ?? product.name);
  const lbpPrice = lbp
    ? new CurrencyConverter(lbp, lbp.rate).convert(product.price)
    : null;
  const materialTile = (
    <div className="grid h-full place-items-center font-display text-4xl font-bold text-text-muted">
      {product.material.code}
    </div>
  );
  return (
    <article
      className="group relative flex h-full flex-col gap-3"
      onPointerEnter={() => setActive(true)}
      onPointerLeave={() => setActive(false)}
      onFocus={() => setActive(true)}
      onBlur={() => setActive(false)}
    >
      <div className="forgea-stage aspect-square overflow-hidden rounded-lg shadow-sm transition-shadow duration-300 group-hover:shadow-lg">
        {product.modelKey ? (
          <ModelThumbnail
            modelKey={product.modelKey}
            color={product.previewColor ?? NEUTRAL_MODEL}
            turning={active}
            eager={place < IN_VIEW}
            fallback={materialTile}
          />
        ) : (
          materialTile
        )}
      </div>
      <div className="flex flex-col justify-between gap-1.5 sm:flex-row sm:gap-4">
        <div className="grid min-w-0 gap-0.5">
          <h2 className="font-display text-base leading-tight font-bold sm:text-xl">
            <Link
              to={`/products/${product.slug}`}
              className="rounded-sm after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-focus-ring group-hover:underline"
            >
              {name}
            </Link>
          </h2>
          {product.category && (
            <p className="text-xs text-text-muted sm:text-sm">
              {t(product.category.name)}
            </p>
          )}
        </div>
        <p className="shrink-0 sm:text-end">
          <span className="block text-lg font-semibold">
            {product.hasOptions && (
              <span className="text-sm font-normal text-text-muted">
                {t('from')}{' '}
              </span>
            )}
            <Money amount={product.price} />
          </span>
          {lbp && lbpPrice && (
            <span className="block text-xs text-text-muted">
              ≈ <Money amount={lbpPrice} currency={lbp} />
            </span>
          )}
        </p>
      </div>
      <p className="line-clamp-2 text-sm text-text-muted max-sm:hidden">
        {product.piece
          ? t(
              '{0} styles to choose from: {1}.',
              product.piece.styles.length,
              product.piece.styles.map((s) => t(s)).join(', '),
            )
          : t(product.description)}
      </p>
      {/* Above the card-wide link, so it stays clickable. */}
      <div className="relative mt-auto">
        {product.hasOptions ? (
          <Link
            to={`/products/${product.slug}`}
            className={buttonClass('secondary', 'w-full')}
            aria-label={
              product.personalised
                ? t('Design your {0}', name)
                : t('Choose options for {0}', name)
            }
          >
            {product.personalised ? t('Design yours') : t('Choose options')}
          </Link>
        ) : (
          <AddToCart productId={product.id} name={product.name} />
        )}
      </div>
    </article>
  );
}
