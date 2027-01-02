import { metaT, useT } from '~/features/language/use-t';
import type { PendingConfirmation } from '@forgea/types';
import { PASSWORD_MIN_LENGTH, RegisterDto } from '@forgea/validation';
import { data, Form, Link, useNavigation } from 'react-router';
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

export function meta({ matches }: Route.MetaArgs) {
  const t = metaT(matches);
  return [{ title: t('Create an account — Forgea') }];
}

export async function loader({ url, context }: Route.LoaderArgs) {
  // Already signed in: straight on, never the form again.
  await leaveIfSignedIn(context.get(apiContext), url);
  return {
    googleUrl: googleSignInUrl(url),
    minLength: PASSWORD_MIN_LENGTH,
  };
}

export async function action({ request, url, context }: Route.ActionArgs) {
  const form = await request.formData();
  const parsed = validateForm(
    RegisterDto,
    textFields(form, ['name', 'email', 'password'] as const),
  );
  if (!parsed.ok)
    return data({ errors: parsed.errors, message: undefined }, { status: 400 });

  const r = await context
    .get(apiContext)
    .post<PendingConfirmation>('/auth/register', parsed.value);
  if (!r.ok)
    return data({ errors: {}, message: r.message }, { status: r.status });
  // Not signed in yet: the code we just emailed finishes it.
  return toCodePage(r.data, nextPath(url));
}

export default function Register({
  loaderData,
  actionData,
}: Route.ComponentProps) {
  const t = useT();
  const submitting = useNavigation().state === 'submitting';
  const errors: FieldErrors = actionData?.errors ?? {};

  return (
    <main className="mx-auto grid max-w-sm gap-6 px-4 py-16">
      <h1 className="font-display text-4xl font-bold">
        {t('Create an account')}
      </h1>
      <p className="text-sm text-text-muted">
        {t(
          'Browsing is open to everyone. An account lets you order, keeps your orders in one place and remembers your phone number for next time.',
        )}
      </p>
      <FormAlert message={actionData?.message} />
      <GoogleButton href={loaderData.googleUrl} />
      <p className="text-center text-xs text-text-muted">
        {t('or with your email')}
      </p>
      <Form method="post" className="grid gap-4" noValidate>
        <Field
          label={t('Name (optional)')}
          name="name"
          autoComplete="name"
          error={errors['name']}
        />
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
          autoComplete="new-password"
          required
          minLength={loaderData.minLength}
          hint={t(
            'At least {0} characters. A short sentence works well.',
            loaderData.minLength,
          )}
          error={errors['password']}
        />
        <Button type="submit" disabled={submitting}>
          {submitting ? t('Creating account…') : t('Create account')}
        </Button>
      </Form>
      <p className="text-sm text-text-muted">
        {t('Already have one?')}{' '}
        <Link to="/sign-in" className="underline underline-offset-4">
          {t('Sign in')}
        </Link>
      </p>
    </main>
  );
}
