import { describe, expect, it } from 'vitest';
import { createTranslator } from '~/features/language/translator';
import { likenessOf, likenessPath, likenessText } from './likeness';

const at = (path: string) => new URL(path, 'https://shop.test');

describe('a piece made like someone', () => {
  it('carries the style and the colours to the request form', () => {
    const path = likenessPath('figure-woman-classic', [
      ['Hijab', 'Fire Engine Red'],
      ['Skin', 'Light Brown'],
      ['Stand', ''],
    ]);
    expect(likenessOf(at(path))).toEqual({
      slug: 'figure-woman-classic',
      colours: ['Hijab: Fire Engine Red', 'Skin: Light Brown'],
    });
  });

  it('takes nothing odd from a typed address', () => {
    expect(likenessOf(at('/custom'))).toBeNull();
    expect(likenessOf(at('/custom?like=../admin'))).toBeNull();
    const many = Array.from({ length: 40 }, (_, i) => `in=P${i}: x`).join('&');
    expect(likenessOf(at(`/custom?like=a&${many}`))?.colours).toHaveLength(32);
    expect(
      likenessOf(at(`/custom?like=a&in=${'x'.repeat(500)}`))?.colours,
    ).toEqual([]);
  });

  it('starts the description with both', () => {
    const text = likenessText(
      'Boy figure',
      ['Hair: Black'],
      createTranslator(null),
    );
    expect(text).toContain('Boy figure');
    expect(text).toContain('Hair: Black');
  });
});
