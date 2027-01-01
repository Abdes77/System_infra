// `printText` (step T10AS04; design part 10, 2.18 and 4.2): the texts printed on paper, from the
// server's own catalog (the server may not import `@erp/i18n`). A language without a catalog
// falls back to English; a key English lacks throws.
import { describe, expect, it } from 'vitest';
import { printText } from '../../src/print/index.ts';
import en from '../../src/print/locales/en.json' with { type: 'json' };

describe('printText', () => {
  it('has every paper text the print blocks and the formatter use', () => {
    const keys = [
      'pageNumber',
      'empty',
      'yes',
      'no',
      'logo',
      'filesOne',
      'filesOther',
      'unknownEntity',
    ];
    for (const key of keys) {
      expect(typeof printText(`print:${key}`), key).toBe('string');
    }
    expect(Object.keys(en.print).sort()).toEqual([...keys].sort());
  });

  it('keeps the placeholders the renderer and the formatter fill', () => {
    expect(printText('print:pageNumber', 'en')).toBe('Page {page} of {pages}');
    expect(printText('print:filesOne', 'en')).toBe('{{count}} file');
    expect(printText('print:filesOther')).toBe('{{count}} files');
  });

  it('fills the variables it is given, in either form', () => {
    expect(printText('print:pageNumber', 'en', { page: 2, pages: 5 })).toBe('Page 2 of 5');
    expect(printText('print:pageNumber', 'en', { page: 2 })).toBe('Page 2 of {pages}');
    expect(printText('print:filesOther', 'en', { count: 3 })).toBe('3 files');
  });

  it('takes the form for one, which the screen has too', () => {
    for (const lang of ['en', 'fr', 'ar-XB', 'not a tag']) {
      expect(printText('reports:firstRows', lang, { count: 1 })).toBe('First row');
      expect(printText('reports:firstRows', lang, { count: 2 })).toBe('First 2 rows');
    }
    // A text without forms, and a count that is no number.
    expect(printText('print:filesOther', 'en', { count: 1 })).toBe('1 files');
    expect(printText('reports:firstRows', 'en', { count: '1' })).toBe('First 1 rows');
  });

  it('answers in English for a language without a catalog', () => {
    expect(printText('print:yes', 'fr')).toBe('Yes');
    expect(printText('print:no', 'ar-XB')).toBe('No');
    expect(printText('print:logo', 'not a tag')).toBe('Logo');
  });

  it('throws for a key English lacks', () => {
    expect(() => printText('print:nothing')).toThrow(/no text for "print:nothing"/);
    expect(() => printText('pageNumber')).toThrow();
    expect(() => printText('records:pageNumber')).toThrow();
    expect(() => printText('print:pageNumber.more')).toThrow();
    expect(() => printText('print:toString')).toThrow();
    expect(() => printText('print')).toThrow();
  });
});
