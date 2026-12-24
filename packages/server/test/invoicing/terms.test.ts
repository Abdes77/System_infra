// Due date and payment reference (step T15IS06a). Pure functions: no database.
import { ocrOk, swedishOcr } from '@erp/einvoice';
import { describe, expect, it } from 'vitest';
import { dueDate, paymentReference, supplyOf, TermsError } from '../../src/invoicing/terms.ts';

describe('dueDate', () => {
  it('adds calendar days', () => {
    expect(dueDate('2026-06-15', 0)).toBe('2026-06-15');
    expect(dueDate('2026-06-15', 30)).toBe('2026-07-15');
  });

  it('counts 29 February, a year end and 365 days', () => {
    expect(dueDate('2028-02-28', 1)).toBe('2028-02-29');
    expect(dueDate('2027-02-28', 1)).toBe('2027-03-01');
    expect(dueDate('2028-02-29', 365)).toBe('2029-02-28');
    expect(dueDate('2026-12-31', 1)).toBe('2027-01-01');
    expect(dueDate('2026-12-15', 30)).toBe('2027-01-14');
    expect(dueDate('2027-01-01', 365)).toBe('2028-01-01');
    expect(dueDate('2028-01-01', 365)).toBe('2028-12-31');
  });

  it('refuses terms outside 0 to 365 whole days', () => {
    for (const days of [-1, 366, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => dueDate('2026-06-15', days)).toThrow(RangeError);
    }
  });

  it('refuses a text that is no date', () => {
    for (const date of ['2027-02-29', '2026-13-01', '2026-00-10', '2026-6-15', '', '9999-12-31x']) {
      expect(() => dueDate(date, 1)).toThrow(RangeError);
    }
    expect(() => dueDate('9999-12-31', 1)).toThrow(RangeError);
    expect(dueDate('0099-12-31', 1)).toBe('0100-01-01');
  });
});

describe('supplyOf', () => {
  it('names the supply of a product kind, and none without a known kind', () => {
    expect(supplyOf('goods')).toBe('goods');
    expect(supplyOf('service')).toBe('services');
    for (const kind of [null, '', 'services', 'Goods', 'bundle']) {
      expect(supplyOf(kind)).toBeNull();
    }
  });
});

describe('paymentReference', () => {
  it('makes an OCR reference from the digits of the number', () => {
    const reference = paymentReference('INV-FY2027-000123', { ocr: true });
    expect(reference).toBe(swedishOcr('2027000123'));
    expect(reference).toHaveLength(11);
    expect(ocrOk(reference)).toBe(true);
  });

  it('takes at most 24 digits, the check digit being the 25th', () => {
    const longest = paymentReference(`INV-${'7'.repeat(24)}`, { ocr: true });
    expect(longest).toHaveLength(25);
    expect(ocrOk(longest)).toBe(true);
  });

  it.each([`INV-${'7'.repeat(25)}`, 'INV-ABC', ''])('refuses %j as an OCR', (number) => {
    let thrown: unknown;
    try {
      paymentReference(number, { ocr: true });
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(TermsError);
    expect((thrown as TermsError).code).toBe('ocr_not_possible');
  });

  it('quotes the number itself without OCR', () => {
    expect(paymentReference('INV-FY2027-000123', { ocr: false })).toBe('INV-FY2027-000123');
  });
});
