// `print.fields`: 1 to 30 fields in 1 to 3 columns, filled row by row.
import { describe, expect, it } from 'vitest';
import { printFields } from '../../src/blocks/fields.ts';
import { F, fakeCtx, INV1, INVOICE, SCOPE } from './fake-ctx.ts';

const ok = (s: unknown) => printFields.settings.safeParse(s).success;
const many = (n: number) => Array.from({ length: n }, () => ({ fieldId: F.number }));

describe('print.fields settings', () => {
  it('accepts 1 to 30 fields in 1, 2 or 3 columns', () => {
    expect(ok({ fields: many(1), columns: 1 })).toBe(true);
    expect(ok({ fields: many(30), columns: 3 })).toBe(true);
    expect(
      ok({ fields: [{ fieldId: F.countryName, via: [F.customer, F.country] }], columns: 2 }),
    ).toBe(true);
  });

  it('refuses no field, 31 fields, 0 or 4 columns, three references', () => {
    expect(ok({ fields: [], columns: 1 })).toBe(false);
    expect(ok({ fields: many(31), columns: 1 })).toBe(false);
    expect(ok({ fields: many(1), columns: 0 })).toBe(false);
    expect(ok({ fields: many(1), columns: 4 })).toBe(false);
    expect(ok({ fields: many(1) })).toBe(false);
    const via = [F.customer, F.country, F.customer];
    expect(ok({ fields: [{ fieldId: F.number, via }], columns: 1 })).toBe(false);
  });
});

describe('print.fields needs', () => {
  it('asks for one record need per path, with its fields', () => {
    const s = printFields.settings.parse({
      fields: [
        { fieldId: F.number },
        { fieldId: F.companyName, via: [F.customer] },
        { fieldId: F.total },
        { fieldId: F.number },
        { fieldId: F.country, via: [F.customer] },
      ],
      columns: 2,
    });
    expect(printFields.needs?.(s, SCOPE)).toEqual([
      {
        source: 'records',
        kind: 'record',
        typeId: INVOICE,
        id: INV1,
        fields: [F.number, F.total],
      },
      {
        source: 'records',
        kind: 'record',
        typeId: INVOICE,
        id: INV1,
        fields: [F.companyName, F.country],
        via: [F.customer],
      },
    ]);
  });
});

describe('print.fields print', () => {
  it('prints one column as a stack', () => {
    const s = printFields.settings.parse({ fields: [{ fieldId: F.number }], columns: 1 });
    expect(printFields.print(s, fakeCtx(), {})).toEqual({
      kind: 'stack',
      children: [{ kind: 'field', label: 'Number', value: 'INV-0042' }],
    });
  });

  it('fills the columns row by row', () => {
    const s = printFields.settings.parse({
      fields: [
        { fieldId: F.number },
        { fieldId: F.total },
        { fieldId: F.secret },
        { fieldId: F.companyName, via: [F.customer] },
        { fieldId: F.issued },
      ],
      columns: 3,
    });
    const f = (label: string, value: string) => ({ kind: 'field', label, value });
    expect(printFields.print(s, fakeCtx(), {})).toEqual({
      kind: 'columns',
      widths: [1, 1, 1],
      children: [
        { kind: 'stack', children: [f('Number', 'INV-0042'), f('Company name', 'Acme B.V.')] },
        { kind: 'stack', children: [f('Total', '€123.45'), f('Issued', 'Mar 4, 2026')] },
        { kind: 'stack', children: [f('Margin', '')] },
      ],
    });
  });
});
