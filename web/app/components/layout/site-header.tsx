import { useT } from '~/features/language/use-t';
import { type Profile, Role } from '@forgea/types';
import { useEffect, useRef } from 'react';
import { Form, Link, NavLink, useLocation } from 'react-router';
import { Logo } from '~/components/brand/logo';
import { WhatsAppLink } from '~/features/contact/whatsapp-link';
import type { Theme } from '~/features/theme/theme';
import { LanguageSwitch } from '~/features/language/language-switch';
import { ThemeToggle } from '~/features/theme/theme-toggle';
import { PAGE_WIDTH } from './page-width';

const navLink = ({ isActive }: { isActive: boolean }) =>
  `rounded-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-focus-ring ${
    isActive ? 'font-semibold text-text' : 'text-text-muted'
  }`;

interface HeaderProps {
  user: Profile | null;
  cartCount: number;
  whatsappPhone: string | null;
  theme: Theme;
}

export function SiteHeader(props: HeaderProps) {
  const t = useT();
  const { cartCount } = props;
  const inDashboard = useLocation().pathname.startsWith('/admin');
  return (
    <header className="print:hidden sticky top-0 z-20 border-b border-border bg-background/90 backdrop-blur">
      <div
        className={`${PAGE_WIDTH} flex h-16 items-center justify-between gap-6 sm:h-[4.5rem]`}
      >
        <Link
          to="/"
          aria-label={t('Forgea — home')}
          className="shrink-0 rounded-sm focus-visible:outline-2 focus-visible:outline-focus-ring"
        >
          <Logo
            variant="compact"
            className="block w-22 sm:w-25 [&_svg]:h-auto [&_svg]:w-full"
          />
        </Link>

        {/* Laptop and tablet: everything in one row. */}
        <nav
          aria-label={t('Main')}
          className="hidden flex-1 items-center gap-6 text-sm md:flex"
        >
          <Links {...props} />
          <span className="flex-1" />
          {!inDashboard && (
            <LanguageSwitch className="text-text-muted underline-offset-4 hover:text-text hover:underline" />
          )}
          <Account {...props} />
        </nav>

        {/* Phone: the cart stays in reach; the rest folds into a menu. */}
        <div className="flex items-center gap-4 text-sm md:hidden [&>a]:inline-flex [&>a]:min-h-11 [&>a]:items-center">
          {!inDashboard && (
            <LanguageSwitch className="min-h-11 px-1 text-text-muted underline-offset-4 hover:underline" />
          )}
          {!inDashboard && <CartLink count={cartCount} />}
          <PhoneMenu {...props} />
        </div>
      </div>
    </header>
  );
}

function Links({ user, whatsappPhone, cartCount }: HeaderProps) {
  const t = useT();
  // In the dashboard the team works: the shop is one link away, the customer's pages aren't.
  const inDashboard = useLocation().pathname.startsWith('/admin');
  if (inDashboard)
    return (
      <>
        <NavLink to="/admin" className={navLink}>
          {t('Dashboard')}
        </NavLink>
        <NavLink to="/shop" className={navLink} end>
          {t('View the shop')}
        </NavLink>
      </>
    );
  return (
    <>
      <NavLink to="/shop" className={navLink}>
        {t('Shop')}
      </NavLink>
      <NavLink to="/design" className={navLink}>
        {t('Design yours')}
      </NavLink>
      <NavLink to="/custom" className={navLink}>
        {t('Custom order')}
      </NavLink>
      {user && (
        <NavLink to="/orders" className={navLink}>
          {t('My orders')}
        </NavLink>
      )}
      {user && (
        <NavLink to="/requests" className={navLink}>
          {t('My requests')}
        </NavLink>
      )}
      {whatsappPhone && (
        <WhatsAppLink
          phone={whatsappPhone}
          message={t('Hello Forgea! I have a question.')}
          className={navLink({ isActive: false })}
        >
          {t('WhatsApp')}
        </WhatsAppLink>
      )}
      {user && user.role !== Role.CUSTOMER && (
        <NavLink to="/admin" className={navLink}>
          {t('Dashboard')}
        </NavLink>
      )}
      <span className="hidden md:contents">
        <CartLink count={cartCount} />
      </span>
    </>
  );
}

function Account({ user, theme }: HeaderProps) {
  const t = useT();
  return (
    <>
      {user ? (
        <Form
          method="post"
          action="/sign-out"
          className="flex items-center gap-3"
        >
          <ProfileLink user={user} />
          <button
            type="submit"
            className="text-text-muted underline-offset-4 hover:text-text hover:underline"
          >
            {t('Sign out')}
          </button>
        </Form>
      ) : (
        <NavLink to="/sign-in" className={navLink}>
          {t('Sign in')}
        </NavLink>
      )}
      <ThemeToggle
        theme={theme}
        className="rounded-pill border border-border px-3 py-1 text-text-muted hover:text-text focus-visible:outline-2 focus-visible:outline-focus-ring"
      />
    </>
  );
}

/** Who is signed in: their initial in a circle and their name, opening their account. */
function ProfileLink({ user }: { user: Profile }) {
  const t = useT();
  const shown = user.name ?? user.email;
  return (
    <NavLink
      to="/account"
      className={({ isActive }) =>
        `flex min-w-0 items-center gap-2 rounded-pill py-0.5 pe-3 ps-0.5 hover:bg-surface focus-visible:outline-2 focus-visible:outline-focus-ring ${
          isActive ? 'bg-surface font-semibold' : ''
        }`
      }
    >
      <span
        aria-hidden="true"
        className="grid size-8 shrink-0 place-items-center rounded-full bg-accent text-sm font-bold text-on-accent uppercase"
      >
        {initial(shown)}
      </span>
      {/* Read as "My account: Rana" (a label would also match form fields named alike). */}
      <span className="sr-only">{t('My account:')} </span>
      <span className="max-w-[16ch] truncate">{shown}</span>
    </NavLink>
  );
}

/** The first letter of a name or address (any script), for the profile circle. */
const initial = (text: string) => Array.from(text.trim())[0] ?? '?';

function CartLink({ count }: { count: number }) {
  const t = useT();
  return (
    <NavLink
      to="/cart"
      className={navLink}
      aria-label={
        count > 0
          ? t('Cart, {0} {1}', count, count === 1 ? t('item') : t('items'))
          : t('Cart')
      }
    >
      {t('Cart')}
      {count > 0 && (
        <span className="ms-1.5 rounded-pill bg-accent px-2 py-0.5 text-xs font-semibold text-on-accent">
          {count}
        </span>
      )}
    </NavLink>
  );
}

/**
 * A disclosure, so it opens without JavaScript too. It closes itself after a navigation,
 * since the header stays on screen between pages.
 */
function PhoneMenu(props: HeaderProps) {
  const t = useT();
  const menu = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  useEffect(() => {
    if (menu.current) menu.current.open = false;
  }, [pathname]);
  return (
    <details ref={menu} className="group">
      <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-md border border-border px-4 font-medium [&::-webkit-details-marker]:hidden">
        <span className="group-open:hidden">{t('Menu')}</span>
        <span className="hidden group-open:inline">{t('Close')}</span>
      </summary>
      <nav
        aria-label={t('Main')}
        className={`absolute inset-x-0 top-full grid max-h-[calc(100dvh-4.5rem)] gap-1 overflow-y-auto border-b border-border bg-background py-4 text-base shadow-lg [&>a]:flex [&>a]:min-h-11 [&>a]:items-center ${PAGE_WIDTH}`}
      >
        <Links {...props} />
        <div className="mt-2 flex flex-wrap items-center gap-4 border-t border-border pt-4 [&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center [&_button]:min-h-11">
          <Account {...props} />
        </div>
      </nav>
    </details>
  );
}
