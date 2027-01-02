import { metaT, useT } from '~/features/language/use-t';
import type { PendingConfirmation, Profile } from '@forgea/types';
import { LoginDto } from '@forgea/validation';
import {
  data,
  Form,
  Link,
  redirect,
  useNavigation,
  useSearchParams,
} from 'react-router';
import { Button } from '~/components/ui/button';
import { Field, FormAlert } from '~/components/ui/field';
import { GoogleButton } from '~/features/auth/google-button';
import {
  googleSignInUrl,
  leaveIfSignedIn,
  nextPath,
} from '~/features/auth/sign-in-links.server';
import { type FieldErrors, textFields, validateForm } from '~/lib/forms.server';
import { toCodePage } from '~/features/auth/pending-confirmation.server';
import { apiContext } from '~/lib/request.server';
import type { Route } from './+types/route';
import { signInError } from '~/features/auth/sign-in-error.server';

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return [{ title: t('Sign in — Forgea') }];
}

export async function loader({ url, context }: Route.LoaderArgs) {
  // Already signed in (back from Google, or an old tab): straight on, never the form again.
  await leaveIfSignedIn(context.get(apiContext), url);
  // Google sign-in sends its reason back here as ?error=…&sig=…: shown only when the API
  // signed it, so a link can't put its own words on the sign-in page.
  const error = signInError(url);
  return {
    googleUrl: googleSignInUrl(url),
    error,
    // Coming from checkout: say why we ask, and that the cart is kept.
    forCheckout: nextPath(url).startsWith('/checkout'),
  };
}

export async function action({ request, url, context }: Route.ActionArgs) {
  const form = await request.formData();
  const parsed = validateForm(
    LoginDto,
    textFields(form, ['email', 'password'] as const),
  );
  if (!parsed.ok)
    return data({ errors: parsed.errors, message: undefined }, { status: 400 });

  const r = await context
    .get(apiContext)
    .post<Profile | PendingConfirmation>('/auth/login', parsed.value);
  if (!r.ok)
    return data({ errors: {}, message: r.message }, { status: r.status });
  // The right password, but the address was never confirmed: a code is on its way.
  if ('ticket' in r.data) return toCodePage(r.data, nextPath(url));
  return redirect(nextPath(url));
}

export default function SignIn({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const t = useT();
  const [params] = useSearchParams();
  const submitting = useNavigation().state === 'submitting';
  const errors: FieldErrors = actionData?.errors ?? {};

  return (
    <main className="mx-auto grid max-w-sm gap-6 px-4 py-16">
      <h1 className="font-display text-4xl font-bold">{t('Sign in')}</h1>
      {loaderData.forCheckout && (
        <p className="text-sm text-text-muted">
          {t(
            'Sign in or create an account to place your order. Your cart is kept.',
          )}
        </p>
      )}
      <FormAlert
        message={actionData?.message ?? loaderData.error ?? undefined}
      />
      <GoogleButton href={loaderData.googleUrl} />
      <p className="text-center text-xs text-text-muted">
        {t('or with your email')}
      </p>
      <Form method="post" className="grid gap-4" noValidate>
        <Field
          label={t('Email')}
          name="email"
          type="email"
          autoComplete="email"
          required
          error={errors['email']}
        />
        <Field
          label={t('Password')}
          name="password"
          type="password"
          autoComplete="current-password"
          required
          error={errors['password']}
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? t('Signing in…') : t('Sign in')}
        </Button>
        <Link
          to="/forgot-password"
          className="justify-self-start text-sm underline underline-offset-4"
        >
          {t('Forgot your password?')}
        </Link>
      </Form>
      <p className="text-sm text-text-muted">
        {t.rich(
          'New here? {0}. It takes a minute.',
          <Link
            to={`/register${params.size ? `?${params}` : ''}`}
            className="underline underline-offset-4"
          >
            {t('Create an account')}
          </Link>,
        )}
      </p>
    </main>
  );
}
