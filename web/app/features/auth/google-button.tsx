import { useT } from '~/features/language/use-t';
import { buttonClass } from '~/components/ui/button';

/** Starts Google sign-in on the API, which sends the shopper back here when done. */
export function GoogleButton({ href }: { href: string }) {
  const t = useT();
  return (
    <a href={href} className={buttonClass('secondary', 'w-full py-2.5')}>
      {t('Continue with Google')}
    </a>
  );
}
