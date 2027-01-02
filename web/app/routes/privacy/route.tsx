import { metaT, useT } from '~/features/language/use-t';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { seoMeta, siteOrigin } from '~/features/seo/seo';
import type { Route } from './+types/route';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return seoMeta({
    origin: siteOrigin(matches),
    path: '/privacy',
    title: t('Privacy — Forgea'),
    description: t(
      'What Forgea keeps about you, why, who helps us run the shop, and how to have it changed or deleted.',
    ),
  });
}

const UPDATED = '2 January 2027';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid gap-2">
      <h2 className="font-display text-xl font-bold">{title}</h2>
      <div className="grid gap-2 text-text-muted [&_strong]:text-text">
        {children}
      </div>
    </section>
  );
}

/**
 * The privacy policy, in plain words, describing what the site really does (Google asks for
 * one before "Sign in with Google" opens to everyone). Change it when what we keep changes.
 */
export default function Privacy() {
  const t = useT();
  return (
    <main className={`${PAGE_WIDTH} grid max-w-3xl gap-8 py-10`}>
      <header className="grid gap-2">
        <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold tracking-tight">
          {t('Privacy')}
        </h1>
        <p className="text-text-muted">
          {t(
            'Forgea Lab designs and 3D prints in Lebanon. This page says what we keep about you, why, and what you can ask of us. Updated {0}.',
            t(UPDATED),
          )}
        </p>
      </header>

      <Section title={t('What we keep, and why')}>
        <p>
          <strong>{t('Your account:')}</strong>{' '}
          {t(
            'your email address, your name and phone number if you give them, and a protected form of your password (never the password itself). If you sign in with Google, Google tells us your name and email address and that Google has confirmed it; we receive nothing else from your Google account.',
          )}
        </p>
        <p>
          <strong>{t('Your orders and requests:')}</strong>{' '}
          {t(
            'what you order or ask us to make, the delivery address and phone number for it, how you pay (cash on delivery or a transfer; we never see or keep card details), and any file or photo you send us for a custom piece.',
          )}
        </p>
        <p>
          <strong>{t('Your messages:')}</strong>{' '}
          {t(
            'what you write to us through the site, and quotations we send you.',
          )}
        </p>
        <p>
          <strong>{t('Security:')}</strong>{' '}
          {t(
            "when you sign in, the time, your browser and device type, and your IP address, so we and you can spot a sign-in that wasn't you.",
          )}
        </p>
        <p>
          {t(
            "We use all of this only to make and deliver what you ordered, to keep you updated, to answer you, and to keep the shop and your account safe. We don't sell it, we don't show ads, and we don't use it to build a profile of you.",
          )}
        </p>
      </Section>

      <Section title={t('Cookies')}>
        <p>
          {t(
            'We use only the cookies the shop needs to work: keeping you signed in, remembering your cart, finishing a sign-up or a Google sign-in, your language, and your light or dark theme. No advertising or tracking cookies, and no analytics that follow you to other sites.',
          )}
        </p>
      </Section>

      <Section title={t('Emails and WhatsApp')}>
        <p>
          {t(
            'We email you about your account (the sign-up code, a password reset), your orders, requests and quotations. If you give us your phone number, we may send the same order updates on WhatsApp. These are about what you asked us for, not marketing.',
          )}
        </p>
      </Section>

      <Section title={t('Who helps us run the shop')}>
        <p>
          {t.rich(
            'A few services hold or carry your data for us, only to run the shop: {0} (our server, in Europe), {1} (it delivers the site quickly and protects it from attacks), {2} (Google sign-in, and the email account our emails are sent from), and {3} (only for WhatsApp updates, if you gave your phone number). We share nothing with anyone else, unless the law requires it.',
            <strong>{t('Hostinger')}</strong>,
            <strong>{t('Cloudflare')}</strong>,
            <strong>{t('Google')}</strong>,
            <strong>{t("Meta's WhatsApp")}</strong>,
          )}
        </p>
      </Section>

      <Section title={t('How long we keep it, and backups')}>
        <p>
          {t(
            'We keep your account while you have it, and order records for as long as we need them for our accounts and the law. Encrypted backups of the shop are kept for a short time (a few days) so nothing is lost if something breaks; they are replaced automatically.',
          )}
        </p>
      </Section>

      <Section title={t('What you can ask of us')}>
        <p>
          {t.rich(
            'You can see and change your details on {0}. To get a copy of what we keep about you, to have something corrected, or to have your account and data deleted (except what the law makes us keep, such as invoices), write to {1}. We answer within 30 days.',
            <Link to="/account" className="underline underline-offset-4">
              {t('your account page')}
            </Link>,
            <a
              href="mailto:hello@forgea-lab.com"
              className="underline underline-offset-4"
            >
              {t('hello@forgea-lab.com')}
            </a>,
          )}
        </p>
      </Section>

      <Section title={t('Contact')}>
        <p>
          {t('Forgea, Lebanon ·')}{' '}
          <a
            href="mailto:hello@forgea-lab.com"
            className="underline underline-offset-4"
          >
            {t('hello@forgea-lab.com')}
          </a>
        </p>
      </Section>
    </main>
  );
}
