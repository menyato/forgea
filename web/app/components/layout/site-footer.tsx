import { useT } from '~/features/language/use-t';
import { PAYMENT_METHOD_LABELS, type StoreSettings } from '@forgea/types';
import { Link } from 'react-router';
import { PrintingLogo } from '~/components/brand/printing-logo';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import { PAGE_WIDTH } from './page-width';

/** A list of links a thumb can hit: taller on a phone than they look. */
const LINKS =
  'grid content-start gap-2 max-sm:gap-0 max-sm:[&>a]:flex max-sm:[&>a]:min-h-11 max-sm:[&>a]:items-center';

/** Who we are, how to reach us and how to pay — the questions people scroll down for. */
export function SiteFooter({ store }: { store: StoreSettings | null }) {
  const t = useT();
  return (
    <footer className="mt-16 border-t border-border">
      <div
        className={`${PAGE_WIDTH} grid gap-8 py-10 text-sm text-text-muted sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:gap-16`}
      >
        <div className="grid content-start gap-3">
          <PrintingLogo variant="compact" className="w-25" />
          <p className="max-w-[40ch]">
            {t(
              'Forgea Lab: design and 3D printing in Lebanon. Every piece is printed to order.',
            )}
          </p>
        </div>
        <div className={LINKS}>
          <p className="font-semibold text-text">{t('Shop')}</p>
          <Link to="/shop" className="hover:text-text hover:underline">
            {t('Everything we make')}
          </Link>
          <Link to="/orders" className="hover:text-text hover:underline">
            {t('My orders')}
          </Link>
          <Link to="/privacy" className="hover:text-text hover:underline">
            {t('Privacy')}
          </Link>
        </div>
        <div className={LINKS}>
          <p className="font-semibold text-text">{t('Talk to us')}</p>
          {store && (
            <WhatsAppLink
              phone={store.whatsappPhone}
              message={t('Hello Forgea! I have a question.')}
              className="hover:text-text hover:underline"
            >
              {t('WhatsApp')}&nbsp;<bdi dir="ltr">{store.whatsappPhone}</bdi>
            </WhatsAppLink>
          )}
          <Link to="/contact" className="hover:text-text hover:underline">
            {t('Tell us your idea')}
          </Link>
          <p>
            {t('Payment:')}{' '}
            {Object.values(PAYMENT_METHOD_LABELS)
              .map((m) => t(m))
              .join(t(', or '))
              .toLowerCase()}
          </p>
        </div>
      </div>
    </footer>
  );
}
