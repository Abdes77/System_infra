// The details `checkInvoice` settles beyond the planted faults (T15XS08, docs/DECISIONS.md): the
// order of the issues, VAT rounded half away from zero and exact, the PEPPOL-EN16931-R120
// tolerance of 0.02 scaled by `digits`, and amounts that are not safe integers counted as absent.
import { describe, expect, it } from 'vitest';
import type { EInvoice } from '../src/index.ts';
import { checkInvoice } from '../src/index.ts';
import { SAMPLES } from './samples.ts';

function copy(name: string, change: (doc: EInvoice) => void): EInvoice {
  const doc = structuredClone(SAMPLES[name] as EInvoice);
  change(doc);
  return doc;
}

function rules(doc: EInvoice): string[] {
  return checkInvoice(doc).map((i) => i.rule);
}

describe('checkInvoice details', () => {
  it('orders the issues: document rules, then lines, then tax rows', () => {
    const doc = copy('domestic-se', (d) => {
      const row = d.taxRows[1];
      const line = d.lines[2];
      if (!row || !line) throw new Error('sample changed');
      row.exemptionText = 'Exempt'; // BR-S-10 on row 2
      line.unitCode = ''; // BR-23 on line 3
      d.number = ''; // BR-02
    });
    const issues = checkInvoice(doc);
    expect(issues.map((i) => [i.rule, i.path])).toEqual([
      ['BR-02', 'number'],
      ['BR-23', 'lines[2].unitCode'],
      ['BR-S-10', 'taxRows[1].exemptionText'],
    ]);
  });

  it('points a forbidden exemption reason at the member that holds it', () => {
    const withCode = copy('domestic-se', (d) => {
      (d.taxRows[0] as EInvoice['taxRows'][number]).exemptionCode = 'VATEX-EU-AE';
    });
    expect(checkInvoice(withCode).map((i) => [i.rule, i.path])).toEqual([
      ['BR-S-10', 'taxRows[0].exemptionCode'],
    ]);
  });

  it('rounds VAT half away from zero and compares it exactly', () => {
    // 385491 x 25 % = 96372.75, written 96373; one minor unit less is an error (D14, no tolerance).
    expect(rules(SAMPLES['credit-note'] as EInvoice)).toEqual([]);
    const low = copy('credit-note', (d) => {
      const row = d.taxRows[0];
      if (!row) throw new Error('sample changed');
      row.tax -= 1;
      d.totals.tax -= 1;
      d.totals.taxInclusive -= 1;
      d.totals.payable -= 1;
    });
    expect(rules(low)).toEqual(['BR-S-09', 'BR-CO-17']);
    // Half a minor unit rounds up: 2 x 25 % = 0.5 -> 1.
    const half = copy('credit-note', (d) => {
      d.lines = [
        { ...(d.lines[0] as EInvoice['lines'][number]), quantity: '1', price: 2, netAmount: 2 },
      ];
      d.taxRows = [{ ...(d.taxRows[0] as EInvoice['taxRows'][number]), taxable: 2, tax: 1 }];
      d.totals = { lineNet: 2, taxExclusive: 2, tax: 1, taxInclusive: 3, payable: 3 };
    });
    expect(rules(half)).toEqual([]);
  });

  it('scales the R120 tolerance of 0.02 with the currency digits', () => {
    // Line 2 of export-no: 6 x 429.90 - 322.42 = 2256.98. Two minor units off is within 0.02.
    const within = copy('export-no', (d) => {
      (d.lines[1] as EInvoice['lines'][number]).discount = 32244;
    });
    expect(rules(within)).not.toContain('PEPPOL-EN16931-R120');
    // A currency without minor units: 0.02 of a unit is less than one minor unit, so exact.
    const whole = copy('export-no', (d) => {
      d.digits = 0;
      (d.lines[1] as EInvoice['lines'][number]).discount = 32243;
    });
    expect(rules(whole)).toContain('PEPPOL-EN16931-R120');
  });

  it('counts an amount that is not a safe integer as absent, and does not throw', () => {
    const doc = copy('domestic-se', (d) => {
      Reflect.set(d.totals, 'lineNet', Number.NaN);
      Reflect.set(d.totals, 'payable', '22353.40');
      Reflect.set(d.lines[0] as object, 'price', 950.5);
    });
    const found = rules(doc);
    expect(found).toEqual(expect.arrayContaining(['BR-12', 'BR-15', 'BR-26']));
    expect(found).not.toContain('BR-CO-10');
    expect(found).not.toContain('BR-CO-16');
    expect(() => checkInvoice(null as unknown as EInvoice)).not.toThrow();
    expect(() =>
      checkInvoice({ lines: [null, 3], taxRows: 'x' } as unknown as EInvoice),
    ).not.toThrow();
  });
});
