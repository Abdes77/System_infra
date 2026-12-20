// `print.totals`: labelled values of the printed record as key-value rows.
import { describe, expect, it } from 'vitest';
import { printTotals } from '../../src/blocks/totals.ts';
import { formatMoney } from '../../src/format.ts';
import { F, fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printTotals.settings.safeParse(s).success;
const rows = (n: number) => Array.from({ length: n }, () => ({ fieldId: F.total }));

describe('print.totals settings', () => {
  it('accepts 1 to 12 rows and fills align end', () => {
    expect(printTotals.settings.parse({ rows: rows(1) })).toEqual({ rows: rows(1), align: 'end' });
    expect(ok({ rows: rows(12), align: 'start' })).toBe(true);
    expect(ok({ rows: [{ formula: 'total * 0.21', label: { en: 'VAT' }, strong: true }] })).toBe(
      true,
    );
  });

  it('refuses 0 or 13 rows, both or neither source, a bad align or formula', () => {
    expect(ok({ rows: [] })).toBe(false);
    expect(ok({ rows: rows(13) })).toBe(false);
    expect(ok({ rows: [{ fieldId: F.total, formula: 'x' }] })).toBe(false);
    expect(ok({ rows: [{ label: { en: 'x' } }] })).toBe(false);
    expect(ok({ rows: rows(1), align: 'center' })).toBe(false);
    expect(ok({ rows: [{ formula: '' }] })).toBe(false);
    expect(ok({ rows: [{ formula: 'x'.repeat(4001) }] })).toBe(false);
    expect(ok({ rows: [{ fieldId: 'total' }] })).toBe(false);
  });
});

describe('print.totals', () => {
  const s = printTotals.settings.parse({
    rows: [
      { fieldId: F.number },
      { fieldId: F.secret, label: { en: 'Margin' } },
      { formula: 'total * 0.21', label: { en: 'VAT', nl: 'BTW' } },
      { fieldId: F.total, label: { en: 'Total' }, strong: true },
      { formula: 'total * 0.21' },
    ],
  });

  it('needs the record with its fields and one formula need per formula', () => {
    expect(printTotals.needs?.(s, SCOPE)).toEqual([
      {
        source: 'records',
        kind: 'record',
        typeId: INVOICE,
        id: INV1,
        fields: [F.number, F.secret, F.total],
      },
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'total * 0.21' },
    ]);
    const formulasOnly = printTotals.settings.parse({ rows: [{ formula: 'a' }, { formula: 'b' }] });
    expect(printTotals.needs?.(formulasOnly, SCOPE)).toEqual([
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'a' },
      { source: 'formula', typeId: INVOICE, id: INV1, formula: 'b' },
    ]);
    expect(printTotals.needs?.(s, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });

  it('prints the rows: values, hidden values empty, formulas, strong rows', () => {
    const ctx = fakeCtx({
      lang: 'nl',
      formulas: { 'total * 0.21': { text: '€25.92', value: 2592 } },
    });
    const node = printTotals.print(s, ctx, {});
    expect(node).toEqual({
      kind: 'keyValues',
      align: 'end',
      rows: [
        { label: 'Nummer', value: 'INV-0042' },
        { label: 'Margin', value: '' },
        { label: 'BTW', value: '€25.92' },
        {
          label: 'Total',
          value: formatMoney({ amount: 12345, currency: 'EUR' }, 'nl'),
          strong: true,
        },
        { label: 'total * 0.21', value: '€25.92' },
      ],
    });
  });

  it('prints empty values without a printed record', () => {
    const ctx = fakeCtx({ scope: { user: { id: null }, now: SCOPE.now } });
    const one = printTotals.settings.parse({ rows: [{ formula: 'x' }], align: 'start' });
    expect(printTotals.print(one, ctx, {})).toEqual({
      kind: 'keyValues',
      align: 'start',
      rows: [{ label: 'x', value: '' }],
    });
    expect(ctx.calls.formulas).toEqual([]);
  });
});
