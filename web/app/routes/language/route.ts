import { safeNext } from '@forgea/types';
import { data, redirect } from 'react-router';
import { isLanguage } from '~/features/language/language';
import { saveLanguage } from '~/features/language/language.server';
import type { Route } from './+types/route';

/** Keeps the visitor's language and goes back to the page they were on, now written in it. */
export async function action({ request }: Route.ActionArgs) {
  const form = await request.formData();
  const language = form.get('language');
  if (!isLanguage(language)) throw data('Unknown language', { status: 400 });
  const returnTo = form.get('returnTo');
  return redirect(safeNext(typeof returnTo === 'string' ? returnTo : null), {
    headers: { 'Set-Cookie': saveLanguage(language) },
  });
}
