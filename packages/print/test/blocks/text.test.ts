// `print.text` and the segment parser `textSegments`.
import { describe, expect, it } from 'vitest';
import { textSegments } from '../../src/blocks/index.ts';
import { printText } from '../../src/blocks/text.ts';
import { fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printText.settings.safeParse(s).success;
const segs = (n: number) => Array.from({ length: n }, (_, i) => `{= f${i} }`).join(' ');

describe('print.text settings', () => {
  it('accepts a language map of up to 4,000 characters and 20 formulas', () => {
    expect(ok({ text: { en: 'x'.repeat(4000) } })).toBe(true);
    expect(ok({ text: { en: '😀'.repeat(4000) } })).toBe(true);
    expect(ok({ text: { en: segs(20) } })).toBe(true);
    expect(ok({ text: { en: 'Hi', nl: 'Hoi' }, style: 'title', align: 'end', bold: true })).toBe(
      true,
    );
  });

  it('refuses a longer text, 21 formulas, an empty map, a bad style or alignment', () => {
    expect(ok({ text: { en: 'x'.repeat(4001) } })).toBe(false);
    expect(ok({ text: { en: segs(21) } })).toBe(false);
    expect(ok({ text: { en: 'fine', nl: segs(21) } })).toBe(false);
    expect(ok({ text: {} })).toBe(false);
    expect(ok({ text: { en: '' } })).toBe(false);
    expect(ok({ text: { EN_x: 'x' } })).toBe(false);
    expect(ok({ text: { en: 'x' }, style: 'huge' })).toBe(false);
    expect(ok({ text: { en: 'x' }, align: 'left' })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe('print.text needs', () => {
  it('asks for one formula per segment of every language, once each', () => {
    const s = printText.settings.parse({
      text: { en: 'Due {= DUE }, {= TOTAL }', nl: 'Vervalt {= DUE }' },
    });
    expect(printText.needs?.(s, SCOPE)).toEqual([
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'DUE' },
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'TOTAL' },
    ]);
  });

  it('asks for nothing without formulas or without a printed record', () => {
    const plain = printText.settings.parse({ text: { en: 'Thank you' } });
    expect(printText.needs?.(plain, SCOPE)).toEqual([]);
    const s = printText.settings.parse({ text: { en: '{= A }' } });
    expect(printText.needs?.(s, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });
});

describe('print.text print', () => {
  it('prints the text in the reader language with the formulas filled', () => {
    const s = printText.settings.parse({
      text: { en: 'Valid until {= TEXT(valid) }.', nl: 'Geldig tot {= TEXT(valid) }.' },
      style: 'heading',
      align: 'center',
      bold: true,
    });
    const ctx = fakeCtx({
      lang: 'nl-BE',
      formulas: { 'TEXT(valid)': { text: '1 mei', value: 1 } },
    });
    expect(printText.print(s, ctx, {})).toEqual({
      kind: 'text',
      text: 'Geldig tot 1 mei.',
      style: 'heading',
      align: 'center',
      bold: true,
    });
    expect(ctx.calls.formulas).toEqual([{ typeId: INVOICE, id: INV1, formula: 'TEXT(valid)' }]);
  });

  it('prints a formula without a result as empty text', () => {
    const s = printText.settings.parse({ text: { en: 'A{= HIDDEN }B' } });
    expect(printText.print(s, fakeCtx(), {})).toEqual({ kind: 'text', text: 'AB' });
  });

  it('falls back from the language to its base, English and the first', () => {
    const p = (text: Record<string, string>, lang: string) =>
      printText.print(printText.settings.parse({ text }), fakeCtx({ lang }), {});
    expect(p({ en: 'Hi', 'pt-BR': 'Oi' }, 'pt-BR')).toEqual({ kind: 'text', text: 'Oi' });
    expect(p({ en: 'Hi', pt: 'Olá' }, 'pt-BR')).toEqual({ kind: 'text', text: 'Olá' });
    expect(p({ nl: 'Hoi', en: 'Hi' }, 'fr')).toEqual({ kind: 'text', text: 'Hi' });
    expect(p({ nl: 'Hoi', de: 'Hallo' }, 'fr')).toEqual({ kind: 'text', text: 'Hoi' });
  });
});

describe('textSegments', () => {
  it('splits text and formulas in order', () => {
    expect(textSegments('Hello {= NAME }, due {=DUE}!')).toEqual([
      { text: 'Hello ' },
      { formula: 'NAME' },
      { text: ', due ' },
      { formula: 'DUE' },
      { text: '!' },
    ]);
    expect(textSegments('{= A }{= B }')).toEqual([{ formula: 'A' }, { formula: 'B' }]);
    expect(textSegments('')).toEqual([]);
    expect(textSegments('no formulas { here }')).toEqual([{ text: 'no formulas { here }' }]);
  });

  it('keeps an unclosed {= as plain text', () => {
    expect(textSegments('Total {= SUM(x) ')).toEqual([{ text: 'Total {= SUM(x) ' }]);
    expect(textSegments('{= A } and {= B')).toEqual([{ formula: 'A' }, { text: ' and {= B' }]);
    expect(textSegments('{= "unclosed }')).toEqual([{ text: '{= "unclosed }' }]);
  });

  it('nests braces and skips braces inside formula strings', () => {
    expect(textSegments('{= F({x}) } end')).toEqual([{ formula: 'F({x})' }, { text: ' end' }]);
    expect(textSegments('{= CONCAT("}", "a""}") }')).toEqual([{ formula: 'CONCAT("}", "a""}")' }]);
    expect(textSegments('{= {{ }')).toEqual([{ text: '{= {{ }' }]);
  });

  it('keeps an empty formula as plain text', () => {
    expect(textSegments('a {= } b {=}')).toEqual([{ text: 'a {= } b {=}' }]);
    expect(textSegments('{=   }{= X }')).toEqual([{ text: '{=   }' }, { formula: 'X' }]);
  });
});
