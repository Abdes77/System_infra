// The sample invoices against their record inputs (design part 15, 3.2, 4.2 and D14): every member
// has a record source, and the record inputs recomputed with `@erp/tax` and `@erp/money` give exactly
// the sample's line nets, tax rows and totals.
import { describe, expect, it } from 'vitest';
import { convertAmount, currencyDigits } from '../../money/src/index.ts';
import { calculateDocument, toDecimalString } from '../../tax/src/index.ts';
import { ocrOk } from '../src/index.ts';
import { luhnOk } from '../src/luhn.ts';
import type { EInvoice } from '../src/model.ts';
import { SAMPLE_INPUTS, SAMPLE_NAMES, SAMPLES, type SampleInput } from './samples.ts';

function sample(name: string): { doc: EInvoice; input: SampleInput } {
  const doc = SAMPLES[name];
  const input = SAMPLE_INPUTS[name];
  if (!doc || !input) throw new Error(`no sample or no input for ${name}`);
  return { doc, input };
}

/** ISO 7064 MOD 11,10: the check digit of a German VAT number. */
function germanVatOk(vatId: string): boolean {
  const m = /^DE([0-9]{8})([0-9])$/.exec(vatId);
  if (!m) return false;
  let product = 10;
  for (const ch of m[1] as string) {
    let sum = (Number(ch) + product) % 10;
    if (sum === 0) sum = 10;
    product = (2 * sum) % 11;
  }
  const check = 11 - product;
  return String(check === 10 ? 0 : check) === m[2];
}

/** ISO 13616: an IBAN's check digits (mod 97 = 1). */
function ibanOk(iban: string): boolean {
  if (!/^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = (iban.slice(4) + iban.slice(0, 4)).replace(/[A-Z]/g, (c) =>
    String(c.charCodeAt(0) - 55),
  );
  return BigInt(moved) % 97n === 1n;
}

describe('samples', () => {
  it('has the two samples of T15XS03, each with its record input', () => {
    expect(SAMPLE_NAMES).toContain('domestic-se');
    expect(SAMPLE_NAMES).toContain('reverse-charge-de');
    expect([...SAMPLE_NAMES].sort()).toEqual(Object.keys(SAMPLES).sort());
    expect(Object.keys(SAMPLE_INPUTS).sort()).toEqual([...SAMPLE_NAMES].sort());
  });

  for (const name of SAMPLE_NAMES) {
    describe(name, () => {
      const { doc, input } = sample(name);

      it('has the one Swedish seller with valid numbers', () => {
        const first = sample(SAMPLE_NAMES[0] as string).doc;
        expect(doc.seller).toEqual(first.seller);
        const s = doc.seller;
        expect(s.country).toBe('SE');
        expect(s.legalId).toMatch(/^[0-9]{10}$/);
        expect(luhnOk(s.legalId as string)).toBe(true);
        expect(s.legalIdScheme).toBe('0007');
        expect(s.vatId).toBe(`SE${s.legalId}01`);
        expect(s.endpointScheme).toBe('0007');
        expect(s.endpointId).toBe(s.legalId);
        expect(s.name).toMatch(/&/);
        expect(s.name).toMatch(/[ÅÄÖåäö]/);
      });

      it('leaves the members without a record source null', () => {
        for (const p of [doc.seller, doc.buyer]) {
          expect(p.city).toBeNull();
          expect(p.postalCode).toBeNull();
          expect(p.taxRegistrationId).toBeNull();
          expect(p.addressLines.length).toBeLessThanOrEqual(3);
        }
        expect(doc.seller.email).toBeNull();
        expect(doc.paymentTerms).toBeNull();
        for (const l of doc.lines) expect(l.description).toBeNull();
      });

      it('meets the Peppol musts the platform always fills', () => {
        expect(doc.buyer.endpointId).toBeTruthy();
        expect(doc.buyer.endpointScheme).toMatch(/^[0-9]{4}$/);
        expect(doc.buyerReference || doc.orderReference).toBeTruthy();
        expect(doc.dueDate).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
        expect(doc.typeCode === 380 ? doc.preceding === null : doc.preceding !== null).toBe(true);
        if (doc.buyer.country === 'SE') {
          expect(luhnOk(doc.buyer.legalId as string)).toBe(true);
          expect(doc.buyer.legalIdScheme).toBe('0007');
          expect(doc.buyer.vatId).toBe(`SE${doc.buyer.legalId}01`);
        } else {
          expect(doc.buyer.legalIdScheme).toBeNull();
        }
        if (doc.buyer.country === 'DE') expect(germanVatOk(doc.buyer.vatId as string)).toBe(true);
      });

      it('takes digits, tax currency and delivery country from their sources', () => {
        expect(doc.digits).toBe(currencyDigits(doc.currency));
        const cats = new Set(doc.taxRows.map((r) => r.category));
        expect(doc.deliveryCountry).toBe(cats.has('K') || cats.has('G') ? doc.buyer.country : null);
        if (doc.taxCurrency === null) {
          expect(doc.taxDigits).toBeNull();
          expect(doc.taxTotalInTaxCurrency).toBeNull();
          expect(input.exchangeRate).toBeUndefined();
        } else {
          const rate = input.exchangeRate as string;
          expect(doc.taxCurrency).not.toBe(doc.currency);
          expect(doc.taxDigits).toBe(currencyDigits(doc.taxCurrency));
          const sum = doc.taxRows.reduce(
            (a, r) => a + convertAmount(r.tax, doc.currency, doc.taxCurrency as string, rate),
            0,
          );
          expect(doc.taxTotalInTaxCurrency).toBe(sum);
        }
      });

      it('has payment means that match an account of the settings', () => {
        const pm = doc.paymentMeans;
        expect(pm).not.toBeNull();
        if (!pm) return;
        expect(pm.accountId).toBeTruthy();
        expect(pm.accountScheme).not.toBeNull();
        if (pm.code === '58') {
          expect(pm.accountScheme).toBe('iban');
          expect(doc.currency).toBe('EUR');
        } else {
          expect(pm.code).toBe('30');
        }
        if (pm.accountScheme === 'iban') {
          expect(ibanOk(pm.accountId as string)).toBe(true);
          expect(pm.bic).toMatch(/^[A-Z]{6}[A-Z0-9]{2}([A-Z0-9]{3})?$/);
        } else {
          expect(pm.bic).toBeNull();
        }
        if (pm.accountScheme === 'bankgiro') {
          expect(pm.accountId).toMatch(/^[0-9]{7,8}$/);
          expect(luhnOk(pm.accountId as string)).toBe(true);
        }
        if (pm.paymentId !== null) expect(ocrOk(pm.paymentId)).toBe(true);
      });

      it('gives an exemption reason exactly on the rows EN 16931 asks one for', () => {
        // BR-E-10, BR-AE-10, BR-IC-10, BR-G-10, BR-O-10 require a reason (the samples give the
        // code); BR-S-10, BR-Z-10, BR-AF-10, BR-AG-10 forbid one.
        const needsReason = new Set(['E', 'AE', 'K', 'G', 'O']);
        for (const r of doc.taxRows) {
          if (needsReason.has(r.category)) {
            expect(r.exemptionCode).toBeTruthy();
          } else {
            expect(r.exemptionCode).toBeNull();
            expect(r.exemptionText).toBeNull();
          }
        }
      });

      it('recomputes lines, tax rows and totals from the record input', () => {
        const calc = calculateDocument(input.lines);
        expect(doc.lines).toHaveLength(input.lines.length);
        doc.lines.forEach((line, i) => {
          const src = input.lines[i];
          const net = calc.lines[i]?.net;
          if (!src || net === undefined) throw new Error(`no input for line ${i}`);
          expect(line.id).toBe(String(i + 1));
          expect(line.quantity).toBe(toDecimalString(src.quantity, 6));
          expect(line.price).toBe(src.unitPrice);
          expect(line.netAmount).toBe(net);
          expect(line.category).toBe(src.category);
          expect(line.rate).toBe(src.rate);
          if (src.discountPercent !== null) {
            expect(toDecimalString(src.discountPercent, 4)).not.toBeNull();
            expect(line.discount).toBe(Math.round(src.quantity * src.unitPrice) - net);
          } else {
            expect(line.discount).toBeNull();
          }
        });
        expect(doc.taxRows.map((r) => [r.category, r.rate, r.taxable, r.tax])).toEqual(
          calc.breakdown.map((r) => [r.category, r.rate, r.taxable, r.tax]),
        );
        expect(doc.totals).toEqual({
          lineNet: calc.netTotal,
          taxExclusive: calc.netTotal,
          tax: calc.taxTotal,
          taxInclusive: calc.total,
          payable: calc.total,
        });
      });
    });
  }
});

describe('domestic-se', () => {
  const { doc } = sample('domestic-se');
  it('is a Swedish invoice in SEK with two rates, a discount and bankgiro with OCR', () => {
    expect(doc.typeCode).toBe(380);
    expect(doc.currency).toBe('SEK');
    expect(doc.buyer.country).toBe('SE');
    expect(doc.buyerReference).toBeTruthy();
    expect(doc.note).toBeTruthy();
    expect(doc.lines).toHaveLength(3);
    expect(doc.lines.filter((l) => l.category === 'S' && l.rate === '25')).toHaveLength(2);
    expect(doc.lines.filter((l) => l.category === 'S' && l.rate === '12')).toHaveLength(1);
    expect(doc.lines.filter((l) => (l.discount ?? 0) > 0)).toHaveLength(1);
    expect(doc.taxRows).toHaveLength(2);
    expect(doc.paymentMeans).toMatchObject({ code: '30', accountScheme: 'bankgiro', bic: null });
    expect(doc.paymentMeans?.paymentId).toMatch(/^[0-9]+$/);
  });
});

describe('reverse-charge-de', () => {
  const { doc } = sample('reverse-charge-de');
  it('is services to a German business under reverse charge, paid by IBAN', () => {
    expect(doc.currency).toBe('SEK');
    expect(doc.buyer.country).toBe('DE');
    expect(doc.buyer.vatId).toMatch(/^DE[0-9]{9}$/);
    expect(doc.buyer.endpointScheme).toBe('9930');
    expect(doc.buyerReference).toBeNull();
    expect(doc.orderReference).toBeTruthy();
    expect(doc.taxRows).toEqual([
      {
        category: 'AE',
        rate: '0',
        taxable: doc.totals.taxExclusive,
        tax: 0,
        exemptionCode: 'VATEX-EU-AE',
        exemptionText: 'Reverse charge',
      },
    ]);
    expect(doc.paymentMeans).toMatchObject({ code: '30', accountScheme: 'iban' });
    expect(doc.paymentMeans?.bic).toBeTruthy();
  });
});
