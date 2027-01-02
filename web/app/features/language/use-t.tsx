import { createContext, type ReactNode, useContext, useMemo } from 'react';
import { dictionaryOf } from './dictionary';
import type { Language } from './language';
import { createTranslator, type Translator } from './translator';

const english = createTranslator(null);
const LanguageContext = createContext<{ language: Language; t: Translator }>({
  language: 'en',
  t: english,
});

export function LanguageProvider({
  language,
  children,
}: {
  language: Language;
  children: ReactNode;
}) {
  const value = useMemo(
    () => ({ language, t: createTranslator(dictionaryOf(language)) }),
    [language],
  );
  return <LanguageContext value={value}>{children}</LanguageContext>;
}

/** Writes texts in the page's language: `t('Add to cart')`. */
export const useT = (): Translator => useContext(LanguageContext).t;

export const useLanguage = (): Language => useContext(LanguageContext).language;

/** The translator for a route's `meta`, which runs outside the page: from the root loader's data. */
export function metaT(
  matches: ReadonlyArray<{ id: string; loaderData?: unknown } | undefined>,
): Translator {
  const data = matches.find((m) => m?.id === 'root')?.loaderData;
  const arabic =
    !!data &&
    typeof data === 'object' &&
    'language' in data &&
    data.language === 'ar';
  return arabic ? createTranslator(dictionaryOf('ar')) : english;
}
