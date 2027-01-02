import { serverEnv } from '~/lib/env.server';
import { dictionaryOf } from './dictionary';
import { isLanguage, type Language, preferredLanguage } from './language';
import { createTranslator, type Translator } from './translator';

const NAME = 'forgea_language';
const YEAR = 60 * 60 * 24 * 365;

/** The language a request's page is written in: the visitor's choice, else their browser's. */
export function readLanguage(request: Request): Language {
  const cookies = request.headers.get('Cookie') ?? '';
  const chosen = new RegExp(`(?:^|;\\s*)${NAME}=(\\w+)`).exec(cookies)?.[1];
  return isLanguage(chosen)
    ? chosen
    : preferredLanguage(request.headers.get('Accept-Language'));
}

/** Writes texts in the language of a request's page, where a loader makes them. */
export const translatorOf = (request: Request): Translator =>
  createTranslator(dictionaryOf(readLanguage(request)));

/** The Set-Cookie header that keeps a visitor's choice. */
export function saveLanguage(language: Language): string {
  const secure = serverEnv().PUBLIC_WEB_URL.startsWith('https:');
  return `${NAME}=${language}; Path=/; Max-Age=${YEAR}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** Whether a cookie is this one: the page cache may share a page that differs only by it. */
export const isLanguageCookie = (name: string) => name === NAME;
