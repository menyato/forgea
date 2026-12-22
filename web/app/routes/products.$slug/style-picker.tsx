import type { ProductStyle } from '@forgea/types';
import { Link } from 'react-router';
import type { NamedChoices } from './part-colours';

/**
 * The styles of the product's family ("Woman": Classic, Shawl; "Boy": Curly), each its own
 * page: moving to one keeps the colours chosen.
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
  if (styles.length < 2) return null;
  const groups = [...new Set(styles.map((s) => s.group))];
  return (
    <nav aria-label="Style" className="grid gap-3">
      {groups.map((group) => (
        <div key={group ?? ''}>
          <p className="mb-2 text-sm font-semibold">{group ?? 'Style'}</p>
          <ul className="flex flex-wrap gap-2">
            {styles
              .filter((s) => s.group === group)
              .map((s) => {
                const here = s.slug === current;
                return (
                  <li key={s.slug}>
                    <Link
                      to={`/products/${s.slug}`}
                      state={{ choices }}
                      aria-current={here ? 'page' : undefined}
                      preventScrollReset
                      prefetch="intent"
                      className={`block rounded-pill border px-3 py-1.5 text-sm ${
                        here
                          ? 'border-accent bg-accent/10 font-semibold'
                          : 'border-border hover:border-text-muted'
                      }`}
                    >
                      {s.label}
                    </Link>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
