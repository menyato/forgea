import { useT } from '~/features/language/use-t';
import { Link } from 'react-router';
import { buttonClass } from '~/components/ui/button';
import { likenessPath } from '~/features/custom-requests/likeness';

/**
 * This piece made to look like someone: a custom request that starts in the style and colours
 * picked here. The studio sculpts the face from the photo; nothing is made of it by itself.
 */
export function LikenessBox({
  slug,
  colours,
}: {
  slug: string;
  /** Each part and the colour picked for it. */
  colours: readonly (readonly [part: string, colour: string])[];
}) {
  const t = useT();
  return (
    <section className="grid gap-3 rounded-lg bg-surface p-5">
      <h2 className="font-display text-xl font-bold">
        {t('Make it look like someone')}
      </h2>
      <p className="text-sm text-text-muted">
        {t(
          'Send us a photo. We sculpt their face by hand in this style and these colours, and you see the figure in 3D before you pay anything.',
        )}
      </p>
      <Link
        to={likenessPath(slug, colours)}
        className={buttonClass('secondary', 'justify-self-start')}
      >
        {t('Start with a photo')}
      </Link>
    </section>
  );
}
