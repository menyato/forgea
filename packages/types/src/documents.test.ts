import { describe, expect, it } from 'vitest';
import {
  documentSettings,
  documentShows,
  documentWord,
  DOCUMENT_DEFAULTS,
  DOCUMENT_KINDS,
  DOCUMENT_PARTS,
  dollarsInWords,
} from './documents.js';

describe('printed forms', () => {
  it('nothing stored: the standard forms', () => {
    for (const stored of [null, undefined, 'x', [], {}])
      expect(documentSettings(stored)).toEqual(DOCUMENT_DEFAULTS);
    for (const kind of DOCUMENT_KINDS)
      for (const [part, [, shown]] of Object.entries(DOCUMENT_PARTS[kind]))
        expect(documentShows(DOCUMENT_DEFAULTS, kind, part as never)).toBe(
          shown,
        );
  });

  it("keeps the owner's words and parts, and drops what it doesn't know", () => {
    const s = documentSettings({
      business: { name: ' Forgea ', phone: 5, extra: 'x' },
      look: { logo: 'huge', logoWidthMm: 900, accent: '#ABCDEF' },
      forms: {
        INVOICE: {
          paper: 'A5',
          footer: '',
          words: { title: 'Facture', total: 'Total', nope: 'x' },
          parts: { tax: false, due: true, nope: true },
        },
      },
    });
    expect(s.business.name).toBe('Forgea');
    expect(s.business.phone).toBe('');
    expect(s.look).toMatchObject({
      logo: 'full',
      logoWidthMm: 90,
      accent: '#abcdef',
    });
    expect(s.forms.INVOICE).toMatchObject({
      paper: 'A5',
      footer: '',
      words: { title: 'Facture' },
      parts: { tax: false },
    });
    expect(documentWord(s, 'INVOICE', 'title')).toBe('Facture');
    expect(documentWord(s, 'INVOICE', 'total')).toBe('Total');
    expect(documentShows(s, 'INVOICE', 'tax')).toBe(false);
    expect(documentShows(s, 'INVOICE', 'due')).toBe(true);
    // Saved again, it stays the same.
    expect(documentSettings(s)).toEqual(s);
  });

  it('writes amounts in words', () => {
    expect(dollarsInWords('125.50')).toBe(
      'One hundred twenty-five US dollars and fifty cents',
    );
    expect(dollarsInWords('1.01')).toBe('One US dollar and one cent');
    expect(dollarsInWords('0.00')).toBe('Zero US dollars');
    expect(dollarsInWords('12019.00')).toBe(
      'Twelve thousand nineteen US dollars',
    );
  });
});
