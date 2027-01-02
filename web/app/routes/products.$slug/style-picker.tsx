import { useT } from '~/features/language/use-t';
import type { ProductStyle } from '@forgea/types';
import { Link } from 'react-router';
import type { NamedChoices } from './part-colours';

/**
 * The styles of a piece (a boy figure's hair: Short, Curly), each made as its own product:
 * choosing one shows it in the same place, in the colours already chosen, and going back leaves
 * the piece, not the style before.
 */
export function StylePicker({
  styles,
  current,
  choices,
}: {
  styles: readonly ProductStyle[];
  /** The style shown now, by its address. */
  current: string;
  choices: NamedChoices;
}) {
  const t = useT();
  if (styles.length < 2) return null;
  return (
    <nav aria-label={t('Style')}>
      <p className="mb-2 text-sm font-semibold">{t('Style')}</p>
      <ul className="flex flex-wrap gap-2">
        {styles.map((s) => {
          const here = s.slug === current;
          return (
            <li key={s.slug}>
              <Link
                to={`/products/${s.slug}`}
                state={{ choices }}
                replace
                aria-current={here ? 'page' : undefined}
                preventScrollReset
                prefetch="intent"
                className={`block rounded-pill border px-3 py-1.5 text-sm ${
                  here
                    ? 'border-accent bg-accent/10 font-semibold'
                    : 'border-border hover:border-text-muted'
                }`}
              >
                {t(s.label)}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
