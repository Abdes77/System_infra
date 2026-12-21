import { describe, expect, it } from 'vitest';
import { type InvoicePostingInput, invoiceEntry } from '../../src/index.ts';
import { accountMap } from '../helpers/account-map.ts';
import { INVOICE_CASES } from './invoice-cases.ts';

const ROLES = {
  receivables: 'acc-1510',
  sales_goods: 'acc-3001',
  sales_services: 'acc-3041',
  output_vat: 'acc-2610',
};

const LINE: InvoicePostingInput['lines'][number] = {
  netBase: 1000,
  taxCode: 'SE25',
  category: 'S',
  supply: 'goods',
  revenueAccountId: null,
};
const ROW: InvoicePostingInput['taxRows'][number] = {
  taxCode: 'SE25',
  category: 'S',
  taxableBase: 1000,
  taxBase: 250,
};

function sound(): InvoicePostingInput {
  return {
    kind: 'invoice',
    customerId: 'cust-1',
    buyerVatNumber: null,
    totalBase: 1250,
    lines: [{ ...LINE }],
    taxRows: [{ ...ROW }],
  };
}

describe('invoiceEntry', () => {
  it('has the cases the step asks for', () => {
    expect(INVOICE_CASES.length).toBeGreaterThanOrEqual(60);
    expect(new Set(INVOICE_CASES.map((c) => c.name)).size).toBe(INVOICE_CASES.length);
    for (const category of ['S', 'Z', 'E', 'AE', 'K', 'G', 'O', 'L', 'M']) {
      expect(
        INVOICE_CASES.filter((c) => c.input.lines.some((l) => l.category === category)).length,
        category,
      ).toBeGreaterThanOrEqual(2);
    }
    const count = (pred: (c: (typeof INVOICE_CASES)[number]) => boolean) =>
      INVOICE_CASES.filter(pred).length;
    expect(count((c) => c.input.kind === 'credit_note')).toBeGreaterThanOrEqual(10);
    expect(
      count((c) => c.input.lines.some((l) => l.revenueAccountId !== null)),
    ).toBeGreaterThanOrEqual(5);
    const missing = INVOICE_CASES.flatMap((c) =>
      !c.expected.ok && c.expected.issue.code === 'account_missing' ? [c.expected.issue] : [],
    );
    expect(missing.length).toBeGreaterThanOrEqual(8);
    for (const role of ['receivables', 'sales_goods', 'sales_services']) {
      expect(missing.some((i) => 'role' in i && i.role === role)).toBe(true);
    }
    expect(missing.some((i) => 'taxCode' in i && i.taxCode !== undefined)).toBe(true);
    const unbalanced = INVOICE_CASES.filter(
      (c) => !c.expected.ok && c.expected.issue.code === 'source_unbalanced',
    );
    expect(unbalanced.length).toBeGreaterThanOrEqual(3);
    expect(unbalanced.some((c) => c.input.kind === 'credit_note')).toBe(true);
    expect(count((c) => c.input.lines.some((l) => l.netBase < 0))).toBeGreaterThanOrEqual(2);
    expect(
      count((c) => c.expected.ok && c.expected.lines.length < 1 + c.input.lines.length),
    ).toBeGreaterThanOrEqual(3);
    expect(count((c) => c.input.customerId === null)).toBeGreaterThanOrEqual(1);
    expect(count((c) => c.input.buyerVatNumber === null)).toBeGreaterThanOrEqual(1);
    expect(count((c) => c.input.totalBase === 0 && c.expected.ok)).toBeGreaterThanOrEqual(1);
  });

  it.each(INVOICE_CASES)('$name', ({ input, roles, taxAccounts, expected }) => {
    expect(invoiceEntry(input, accountMap(roles, taxAccounts))).toStrictEqual(expected);
  });

  it('throws RangeError for an unsafe totalBase', () => {
    const input = { ...sound(), totalBase: 2 ** 53 };
    expect(() => invoiceEntry(input, accountMap(ROLES))).toThrow(RangeError);
    expect(() => invoiceEntry({ ...sound(), totalBase: 12.5 }, accountMap(ROLES))).toThrow(
      RangeError,
    );
  });

  it('throws RangeError for an unsafe line netBase, before any refusal', () => {
    const input = { ...sound(), lines: [{ ...LINE, netBase: Number.NaN }] };
    expect(() => invoiceEntry(input, accountMap(ROLES))).toThrow(RangeError);
    // A missing receivables account does not hide the caller's bug.
    expect(() => invoiceEntry(input, accountMap({}))).toThrow(RangeError);
  });

  it('throws RangeError for an unsafe tax row amount', () => {
    const taxable = { ...sound(), taxRows: [{ ...ROW, taxableBase: Infinity }] };
    const tax = { ...sound(), taxRows: [{ ...ROW, taxBase: 0.5 }] };
    expect(() => invoiceEntry(taxable, accountMap(ROLES))).toThrow(RangeError);
    expect(() => invoiceEntry(tax, accountMap(ROLES))).toThrow(RangeError);
  });

  it('does not change its input', () => {
    const input = sound();
    const copy = structuredClone(input);
    invoiceEntry({ ...input, kind: 'credit_note' }, accountMap(ROLES));
    expect(input).toEqual(copy);
  });
});
