// `print.value`: one formula as a field.
import { describe, expect, it } from 'vitest';
import { printValue } from '../../src/blocks/value.ts';
import { fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printValue.settings.safeParse(s).success;

describe('print.value settings', () => {
  it('accepts a formula of 1 to 4,000 characters and a label', () => {
    expect(ok({ formula: 'X' })).toBe(true);
    expect(ok({ formula: 'x'.repeat(4000), label: { en: 'Due' } })).toBe(true);
  });

  it('refuses an empty or longer formula and a bad label', () => {
    expect(ok({ formula: '' })).toBe(false);
    expect(ok({ formula: '   ' })).toBe(false);
    expect(ok({ formula: 'x'.repeat(4001) })).toBe(false);
    expect(ok({ formula: 'X', label: {} })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe('print.value', () => {
  const s = printValue.settings.parse({ formula: 'total * 2' });

  it('needs the formula on the printed record', () => {
    expect(printValue.needs?.(s, SCOPE)).toEqual([
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'total * 2' },
    ]);
    expect(printValue.needs?.(s, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });

  it('prints the formula text with the formula as label', () => {
    const ctx = fakeCtx({ formulas: { 'total * 2': { text: '€246.90', value: 24690 } } });
    expect(printValue.print(s, ctx, {})).toEqual({
      kind: 'field',
      label: 'total * 2',
      value: '€246.90',
    });
    expect(ctx.calls.formulas).toEqual([{ typeId: INVOICE, id: INV1, formula: 'total * 2' }]);
  });

  it('prints its label in the reader language and an empty value without a result', () => {
    const labelled = printValue.settings.parse({
      formula: 'total * 2',
      label: { en: 'Double', nl: 'Dubbel' },
    });
    expect(printValue.print(labelled, fakeCtx({ lang: 'nl' }), {})).toEqual({
      kind: 'field',
      label: 'Dubbel',
      value: '',
    });
  });
});
