import { metaT, useT } from '~/features/language/use-t';
import type { Profile } from '@forgea/types';
import { ChangePasswordDto, UpdateProfileDto } from '@forgea/validation';
import { PASSWORD_MIN_LENGTH } from '@forgea/validation/constants';
import { data, Link, redirect, useFetcher } from 'react-router';
import { PAGE_WIDTH } from '~/components/layout/page-width';
import { Button } from '~/components/ui/button';
import { Field, FormAlert } from '~/components/ui/field';
import { signInFor } from '~/features/auth/sign-in-links.server';
import { type FieldErrors, textFields, validateForm } from '~/lib/forms.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return [
    { title: t('My account — Forgea') },
    { name: 'robots', content: 'noindex' },
  ];
}

export async function loader({ url, context }: Route.LoaderArgs) {
  const api = context.get(apiContext);
  if (!api.hasSession) throw redirect(signInFor(url));
  const me = await api.me();
  if (me.status === 401) throw redirect(signInFor(url));
  if (!me.ok) throw new Response(me.message, { status: me.status });
  return { profile: me.data };
}

type Result = { ok?: true; errors?: FieldErrors; message?: string };

/** profile (name, phone) | password (change it) */
export async function action({ request, url, context }: Route.ActionArgs) {
  const api = context.get(apiContext);
  const form = await request.formData();
  const intent = form.get('intent');

  const parsed =
    intent === 'password'
      ? validateForm(ChangePasswordDto, {
          currentPassword: form.get('currentPassword'),
          newPassword: form.get('newPassword'),
        })
      : validateForm(UpdateProfileDto, textFields(form, ['name', 'phone']));
  if (!parsed.ok) {
    return data<Result>({ errors: parsed.errors }, { status: 400 });
  }
  const r =
    intent === 'password'
      ? await api.post<Profile>('/auth/password/change', parsed.value)
      : await api.patch<Profile>('/auth/me', parsed.value);
  if (r.status === 401) throw redirect(signInFor(url));
  return r.ok
    ? data<Result>({ ok: true })
    : data<Result>({ message: r.message }, { status: r.status });
}

export default function Account({ loaderData }: Route.ComponentProps) {
  const t = useT();
  const { profile } = loaderData;
  return (
    <main className={`${PAGE_WIDTH} grid max-w-2xl gap-8 py-10`}>
      <header className="grid gap-2">
        <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-none font-extrabold tracking-tight">
          {t('My account')}
        </h1>
        <p className="text-text-muted">
          {profile.email}
          {profile.emailVerified
            ? t(' · confirmed')
            : t(
                ' · not confirmed yet (we email you a code next time you sign in)',
              )}
        </p>
        <p className="flex gap-4 text-sm">
          <Link to="/orders" className="underline underline-offset-4">
            {t('My orders')}
          </Link>
          <Link to="/requests" className="underline underline-offset-4">
            {t('My requests')}
          </Link>
        </p>
      </header>
      <ProfilePanel profile={profile} />
      <PasswordPanel hasPassword={profile.hasPassword} />
    </main>
  );
}

function ProfilePanel({ profile }: { profile: Profile }) {
  const t = useT();
  const fetcher = useFetcher<Result>();
  const errors = fetcher.data?.errors ?? {};
  return (
    <section className="grid gap-3 rounded-lg bg-surface p-6">
      <h2 className="font-display text-xl font-bold">{t('Your details')}</h2>
      <p className="text-sm text-text-muted">
        {t('Used for your orders and for the courier to call you.')}
      </p>
      <fetcher.Form method="post" className="grid gap-4 sm:grid-cols-2">
        <input type="hidden" name="intent" value="profile" />
        <Field
          label={t('Name')}
          name="name"
          required
          autoComplete="name"
          defaultValue={profile.name ?? ''}
          error={errors['name']}
        />
        <Field
          label={t('Phone')}
          name="phone"
          type="tel"
          required
          autoComplete="tel"
          defaultValue={profile.phone ?? ''}
          error={errors['phone']}
        />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            {t('Save')}
          </Button>
          {fetcher.data?.ok && (
            <span className="text-sm text-success">{t('Saved')}</span>
          )}
          <FormAlert message={fetcher.data?.message} />
        </div>
      </fetcher.Form>
    </section>
  );
}

function PasswordPanel({ hasPassword }: { hasPassword: boolean }) {
  const t = useT();
  const fetcher = useFetcher<Result>();
  const errors = fetcher.data?.errors ?? {};
  if (!hasPassword) {
    return (
      <section className="grid gap-3 rounded-lg bg-surface p-6">
        <h2 className="font-display text-xl font-bold">{t('Password')}</h2>
        <p className="text-sm text-text-muted">
          {t('You sign in with Google. To also sign in with a password,')}{' '}
          <Link to="/forgot-password" className="underline underline-offset-4">
            {t('ask for a link to set one')}
          </Link>
          .
        </p>
      </section>
    );
  }
  return (
    <section className="grid gap-3 rounded-lg bg-surface p-6">
      <h2 className="font-display text-xl font-bold">
        {t('Change your password')}
      </h2>
      <p className="text-sm text-text-muted">
        {t('Every other device is signed out; this one stays signed in.')}
      </p>
      <fetcher.Form
        method="post"
        key={fetcher.data?.ok ? 'done' : 'form'}
        className="grid gap-4 sm:grid-cols-2"
      >
        <input type="hidden" name="intent" value="password" />
        <Field
          label={t('Current password')}
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
          error={errors['currentPassword']}
        />
        <Field
          label={t('New password')}
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          required
          hint={t('At least {0} characters.', PASSWORD_MIN_LENGTH)}
          error={errors['newPassword']}
        />
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" disabled={fetcher.state !== 'idle'}>
            {t('Change password')}
          </Button>
          {fetcher.data?.ok && (
            <span className="text-sm text-success">{t('Changed')}</span>
          )}
          <FormAlert message={fetcher.data?.message} />
        </div>
      </fetcher.Form>
    </section>
  );
}
