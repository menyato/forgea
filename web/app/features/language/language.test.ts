import { describe, expect, it } from 'vitest';
import { preferredLanguage } from './language';
import { readLanguage } from './language.server';
import { createTranslator } from './translator';

const visit = (headers: Record<string, string>) =>
  readLanguage(new Request('https://forgea-lab.com/', { headers }));

describe("the page's language", () => {
  it("is the browser's own, when the shop speaks it", () => {
    expect(preferredLanguage('ar-LB,ar;q=0.9,en;q=0.8')).toBe('ar');
    expect(preferredLanguage('en-US,ar;q=0.9')).toBe('en');
    expect(preferredLanguage('fr-FR,ar;q=0.9')).toBe('en');
    expect(preferredLanguage(null)).toBe('en');
  });

  it('is the one chosen on the site before that', () => {
    const browser = { 'Accept-Language': 'ar-LB' };
    expect(visit(browser)).toBe('ar');
    expect(visit({ ...browser, Cookie: 'a=b; forgea_language=en' })).toBe('en');
    expect(visit({ ...browser, Cookie: 'forgea_language=xx' })).toBe('ar');
  });
});

describe('createTranslator', () => {
  const t = createTranslator({
    'Add {0} to {1}': 'إلى {1} أضف {0}',
    'At most {0} characters': '{0} حرفًا على الأكثر',
    '{0}: remove it from your cart': '{0}: احذفها',
    Vase: 'مزهرية',
  });

  it('puts the values where the sentence needs them', () => {
    expect(t('Add {0} to {1}', 'X', 2)).toBe('إلى 2 أضف X');
    expect(createTranslator(null)('Add {0} to {1}', 'X', 2)).toBe('Add X to 2');
  });

  it('shows a text nobody translated as it is', () => {
    expect(t('New vase')).toBe('New vase');
    expect(t('constructor')).toBe('constructor');
  });

  it('finds a message that already holds its values', () => {
    expect(t.message('At most 12 characters')).toBe('12 حرفًا على الأكثر');
    expect(t.message('Vase: remove it from your cart')).toBe('مزهرية: احذفها');
    expect(t.message('Something (new) + odd?')).toBe('Something (new) + odd?');
  });
});
