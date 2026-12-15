// `print.field`: needs, label fallback, references, the hidden field and `showLabel`.
import { describe, expect, it } from 'vitest';
import { printField } from '../../src/blocks/field.ts';
import { F, fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printField.settings.safeParse(s).success;
const print = (settings: unknown, lang = 'en') =>
  printField.print(printField.settings.parse(settings), fakeCtx({ lang }), {});

describe('print.field settings', () => {
  it('accepts a field with up to two references and defaults showLabel to true', () => {
    expect(printField.settings.parse({ fieldId: F.number })).toEqual({
      fieldId: F.number,
      showLabel: true,
    });
    expect(ok({ fieldId: F.countryName, via: [F.customer, F.country] })).toBe(true);
    expect(ok({ fieldId: F.number, via: [], label: { en: 'No.' }, showLabel: false })).toBe(true);
  });

  it('refuses three references, a field id that is no id, a bad label', () => {
    expect(ok({ fieldId: F.number, via: [F.customer, F.country, F.customer] })).toBe(false);
    expect(ok({ fieldId: 'number' })).toBe(false);
    expect(ok({ fieldId: F.number, via: ['x'] })).toBe(false);
    expect(ok({ fieldId: F.number, label: { en: '' } })).toBe(false);
    expect(ok({ fieldId: F.number, label: { en: 'x'.repeat(201) } })).toBe(false);
    expect(ok({})).toBe(false);
  });
});

describe('print.field needs', () => {
  it('asks for the printed record with the field, and the references followed', () => {
    const plain = printField.settings.parse({ fieldId: F.number });
    expect(printField.needs?.(plain, SCOPE)).toEqual([
      { source: 'records', kind: 'record', typeId: INVOICE, id: INV1, fields: [F.number] },
    ]);
    const via = printField.settings.parse({ fieldId: F.countryName, via: [F.customer, F.country] });
    expect(printField.needs?.(via, SCOPE)).toEqual([
      {
        source: 'records',
        kind: 'record',
        typeId: INVOICE,
        id: INV1,
        fields: [F.countryName],
        via: [F.customer, F.country],
      },
    ]);
    expect(printField.needs?.(plain, { user: { id: null }, now: SCOPE.now })).toEqual([]);
  });
});

describe('print.field print', () => {
  it('prints the label and the formatted value', () => {
    expect(print({ fieldId: F.number })).toEqual({
      kind: 'field',
      label: 'Number',
      value: 'INV-0042',
    });
    expect(print({ fieldId: F.number }, 'nl')).toEqual({
      kind: 'field',
      label: 'Nummer',
      value: 'INV-0042',
    });
    expect(print({ fieldId: F.total })).toEqual({
      kind: 'field',
      label: 'Total',
      value: '€123.45',
    });
    expect(print({ fieldId: F.customer })).toEqual({
      kind: 'field',
      label: 'Customer',
      value: 'Acme B.V.',
    });
  });

  it('prints its own label in the reader language, or no label', () => {
    expect(print({ fieldId: F.number, label: { en: 'No.', nl: 'Nr.' } }, 'nl')).toEqual({
      kind: 'field',
      label: 'Nr.',
      value: 'INV-0042',
    });
    expect(print({ fieldId: F.number, showLabel: false })).toEqual({
      kind: 'field',
      label: '',
      value: 'INV-0042',
    });
  });

  it('follows one and two references', () => {
    expect(print({ fieldId: F.companyName, via: [F.customer] })).toEqual({
      kind: 'field',
      label: 'Company name',
      value: 'Acme B.V.',
    });
    expect(print({ fieldId: F.countryName, via: [F.customer, F.country] })).toEqual({
      kind: 'field',
      label: 'Country name',
      value: 'Netherlands',
    });
  });

  it('prints a hidden field with its label and an empty value', () => {
    expect(print({ fieldId: F.secret })).toEqual({ kind: 'field', label: 'Margin', value: '' });
  });

  it('prints an empty value when a reference is not a reference or a record is missing', () => {
    expect(print({ fieldId: F.companyName, via: [F.number] })).toEqual({
      kind: 'field',
      label: '',
      value: '',
    });
    const ctx = fakeCtx({ records: [] });
    const s = printField.settings.parse({ fieldId: F.number });
    expect(printField.print(s, ctx, {})).toEqual({ kind: 'field', label: 'Number', value: '' });
  });
});
