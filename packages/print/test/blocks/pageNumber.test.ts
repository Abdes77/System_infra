// `print.pageNumber`: its own text or the catalog text `print:pageNumber`.
import { describe, expect, it } from 'vitest';
import { printPageNumber } from '../../src/blocks/pageNumber.ts';
import { fakeCtx } from './fake-ctx.ts';

const ok = (s: unknown) => printPageNumber.settings.safeParse(s).success;

describe('print.pageNumber', () => {
  it('accepts no text or a language map', () => {
    expect(ok({})).toBe(true);
    expect(ok({ text: { en: '{page} / {pages}' } })).toBe(true);
  });

  it('refuses an empty map, an empty text or one over 200 characters', () => {
    expect(ok({ text: {} })).toBe(false);
    expect(ok({ text: { en: '' } })).toBe(false);
    expect(ok({ text: { en: 'x'.repeat(201) } })).toBe(false);
  });

  it('prints the catalog text by default and its own text in the reader language', () => {
    expect(printPageNumber.needs).toBeUndefined();
    expect(printPageNumber.print({}, fakeCtx(), {})).toEqual({
      kind: 'pageNumber',
      text: 'Page {page} of {pages}',
    });
    const s = printPageNumber.settings.parse({ text: { en: '{page}/{pages}', nl: 'Blad {page}' } });
    expect(printPageNumber.print(s, fakeCtx({ lang: 'nl' }), {})).toEqual({
      kind: 'pageNumber',
      text: 'Blad {page}',
    });
  });
});
