import type { Language } from './language';
import type { Dictionary } from './translator';

/**
 * The server writes pages in every language; a browser downloads the Arabic only when its page is
 * in Arabic (entry.client.tsx), so a visitor in English carries none of it.
 */
let arabic: Dictionary | null = import.meta.env.SSR
  ? (await import('./arabic')).arabic
  : null;

export const dictionaryOf = (language: Language): Dictionary | null =>
  language === 'ar' ? arabic : null;

export async function loadArabic(): Promise<void> {
  arabic ??= (await import('./arabic')).arabic;
}
