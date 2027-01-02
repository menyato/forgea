/** The languages the shop speaks. The dashboard is in English only. */
const LANGUAGES = ['en', 'ar'] as const;
export type Language = (typeof LANGUAGES)[number];

export const isLanguage = (value: unknown): value is Language =>
  typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value);

export const otherLanguage = (language: Language): Language =>
  language === 'ar' ? 'en' : 'ar';

/** Each language's name in itself, as its speakers look for it. */
export const LANGUAGE_NAMES: Readonly<Record<Language, string>> = {
  en: 'English',
  ar: 'العربية',
};

/**
 * The language a browser asks for first (its Accept-Language header), when the shop speaks it;
 * English otherwise.
 */
export function preferredLanguage(header: string | null): Language {
  const first = header?.split(',')[0]?.trim().slice(0, 2).toLowerCase();
  return isLanguage(first) ? first : 'en';
}

/** How dates are written in each: Lebanon writes numbers 1, 2, 3 in both. */
export const DATE_LOCALES: Readonly<Record<Language, string>> = {
  en: 'en-GB',
  ar: 'ar-LB-u-nu-latn',
};
