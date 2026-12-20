// Planted faults for `checkInvoice` (design part 15, 4.2, KX1). Each fault is a small change to a
// deep copy of one of the six samples of `samples.ts` and names the one rule it must trigger, with
// that rule's official flag (`fatal` is `error`). The rules were read on the Peppol BIS Billing 3.0
// rule pages (`ubl-tc434` for EN 16931, `ubl-peppol` for Peppol and Sweden), May 2026 release,
// on 9 December 2026; no rule text is copied here. Other rules may fire as well: a fault only
// promises its own. Where the official test has a tolerance the fault lies beyond it: BR-S-08,
// BR-S-09 and BR-CO-17 accept less than one whole currency unit, PEPPOL-EN16931-R120 accepts 0.02;
// BR-CO-10 to BR-CO-16 and the other categories' taxable amounts are exact, so one minor unit is a
// fault there. `rules.test.ts` runs every fault; the faults are T15XS08's fixed target.
// Erasable TypeScript, type imports only.

import type { EInvoice, Line, PaymentMeans, TaxCategory, TaxRow } from '../src/model.ts';

export type Fault = {
  name: string;
  sample: string; // a key of SAMPLES in samples.ts
  rule: string;
  severity: 'error' | 'warning';
  mutate(doc: EInvoice): void;
};

function line(doc: EInvoice, index: number): Line {
  const found = doc.lines[index];
  if (!found) throw new Error(`no line ${index}`);
  return found;
}

function row(doc: EInvoice, index: number): TaxRow {
  const found = doc.taxRows[index];
  if (!found) throw new Error(`no tax row ${index}`);
  return found;
}

function pay(doc: EInvoice): PaymentMeans {
  if (!doc.paymentMeans) throw new Error('no payment means');
  return doc.paymentMeans;
}

/** Sets a member to a value its type does not allow (null, a missing amount). */
function force(target: object, key: string, value: unknown): void {
  Reflect.set(target, key, value);
}

/** Moves the VAT total and the two totals that follow it, so that only the planted rule breaks. */
function addTax(doc: EInvoice, delta: number): void {
  doc.totals.tax += delta;
  doc.totals.taxInclusive += delta;
  doc.totals.payable += delta;
}

/** A valid zero-tax document of one category: every line and one row, totals without VAT. */
function turnTo(
  doc: EInvoice,
  category: TaxCategory,
  exemptionCode: string | null,
  exemptionText: string | null,
): void {
  for (const l of doc.lines) {
    l.category = category;
    l.rate = '0';
  }
  const taxable = doc.lines.reduce((sum, l) => sum + l.netAmount, 0);
  doc.taxRows = [{ category, rate: '0', taxable, tax: 0, exemptionCode, exemptionText }];
  doc.totals.tax = 0;
  doc.totals.taxInclusive = doc.totals.taxExclusive;
  doc.totals.payable = doc.totals.taxExclusive;
}

/** One VAT breakdown row per line of a zero-tax document (the -01 rules want exactly one). */
function rowPerLine(doc: EInvoice): void {
  const first = row(doc, 0);
  doc.taxRows = doc.lines.map((l) => ({ ...first, taxable: l.netAmount, tax: 0 }));
}

/** A currency of three minor digits (Bahraini dinar): every amount is written with three. */
function threeDigits(doc: EInvoice): void {
  doc.currency = 'BHD';
  doc.digits = 3;
}

const EXEMPT_CODE = 'VATEX-EU-132';
const EXEMPT_TEXT = 'Exempt from VAT under the Swedish VAT Act (2023:200)';

function exempt(doc: EInvoice): void {
  turnTo(doc, 'E', EXEMPT_CODE, EXEMPT_TEXT);
}

function zeroRated(doc: EInvoice): void {
  turnTo(doc, 'Z', null, null);
}

/** Not subject to VAT, as it must be: no VAT id of the seller or the buyer. */
function outsideScope(doc: EInvoice): void {
  turnTo(doc, 'O', 'VATEX-EU-O', 'Not subject to VAT');
  doc.seller.vatId = null;
  doc.buyer.vatId = null;
}

export const FAULTS: readonly Fault[] = [
  // Mandatory items, BR-02 to BR-16.
  {
    name: 'BR-02 invoice number blank',
    sample: 'domestic-se',
    rule: 'BR-02',
    severity: 'error',
    mutate(doc) {
      doc.number = ' ';
    },
  },
  {
    name: 'BR-03 issue date missing',
    sample: 'domestic-se',
    rule: 'BR-03',
    severity: 'error',
    mutate(doc) {
      doc.issueDate = '';
    },
  },
  {
    name: 'BR-05 currency missing',
    sample: 'eur-from-sek',
    rule: 'BR-05',
    severity: 'error',
    mutate(doc) {
      doc.currency = '';
    },
  },
  {
    name: 'BR-06 seller name white space only',
    sample: 'domestic-se',
    rule: 'BR-06',
    severity: 'error',
    mutate(doc) {
      doc.seller.name = '   ';
    },
  },
  {
    name: 'BR-07 buyer name missing',
    sample: 'reverse-charge-de',
    rule: 'BR-07',
    severity: 'error',
    mutate(doc) {
      doc.buyer.name = '';
    },
  },
  {
    name: 'BR-09 seller country missing',
    sample: 'domestic-se',
    rule: 'BR-09',
    severity: 'error',
    mutate(doc) {
      doc.seller.country = '';
    },
  },
  {
    name: 'BR-11 buyer country missing',
    sample: 'reverse-charge-de',
    rule: 'BR-11',
    severity: 'error',
    mutate(doc) {
      doc.buyer.country = ' ';
    },
  },
  {
    name: 'BR-12 line net total missing',
    sample: 'domestic-se',
    rule: 'BR-12',
    severity: 'error',
    mutate(doc) {
      force(doc.totals, 'lineNet', null);
    },
  },
  {
    name: 'BR-13 total without VAT missing',
    sample: 'export-no',
    rule: 'BR-13',
    severity: 'error',
    mutate(doc) {
      force(doc.totals, 'taxExclusive', null);
    },
  },
  {
    name: 'BR-14 total with VAT missing',
    sample: 'intra-eu-goods',
    rule: 'BR-14',
    severity: 'error',
    mutate(doc) {
      force(doc.totals, 'taxInclusive', null);
    },
  },
  {
    name: 'BR-15 amount due missing',
    sample: 'export-no',
    rule: 'BR-15',
    severity: 'error',
    mutate(doc) {
      force(doc.totals, 'payable', null);
    },
  },
  {
    name: 'BR-16 no invoice line',
    sample: 'domestic-se',
    rule: 'BR-16',
    severity: 'error',
    mutate(doc) {
      doc.lines = [];
    },
  },
  // Line rules, BR-21 to BR-27.
  {
    name: 'BR-21 line id blank',
    sample: 'domestic-se',
    rule: 'BR-21',
    severity: 'error',
    mutate(doc) {
      line(doc, 1).id = '';
    },
  },
  {
    name: 'BR-22 line quantity missing',
    sample: 'domestic-se',
    rule: 'BR-22',
    severity: 'error',
    mutate(doc) {
      line(doc, 0).quantity = '';
    },
  },
  {
    name: 'BR-23 line unit code missing',
    sample: 'domestic-se',
    rule: 'BR-23',
    severity: 'error',
    mutate(doc) {
      line(doc, 2).unitCode = '';
    },
  },
  {
    name: 'BR-24 line net amount missing',
    sample: 'domestic-se',
    rule: 'BR-24',
    severity: 'error',
    mutate(doc) {
      force(line(doc, 0), 'netAmount', null);
    },
  },
  {
    name: 'BR-25 item name blank',
    sample: 'domestic-se',
    rule: 'BR-25',
    severity: 'error',
    mutate(doc) {
      line(doc, 1).itemName = '  ';
    },
  },
  {
    name: 'BR-26 item price missing',
    sample: 'domestic-se',
    rule: 'BR-26',
    severity: 'error',
    mutate(doc) {
      force(line(doc, 2), 'price', null);
    },
  },
  {
    name: 'BR-27 credit note line with a negative price',
    sample: 'credit-note',
    rule: 'BR-27',
    severity: 'error',
    mutate(doc) {
      line(doc, 0).price = -95000;
    },
  },
  // Sums, BR-CO-10 to BR-CO-18, and the due date or terms, BR-CO-25.
  {
    name: 'BR-CO-10 line net total one minor unit above the lines',
    sample: 'domestic-se',
    rule: 'BR-CO-10',
    severity: 'error',
    mutate(doc) {
      doc.totals.lineNet += 1;
      doc.totals.taxExclusive += 1;
      doc.totals.taxInclusive += 1;
      doc.totals.payable += 1;
    },
  },
  {
    name: 'BR-CO-13 total without VAT one minor unit above the line net total',
    sample: 'domestic-se',
    rule: 'BR-CO-13',
    severity: 'error',
    mutate(doc) {
      doc.totals.taxExclusive += 1;
      doc.totals.taxInclusive += 1;
      doc.totals.payable += 1;
    },
  },
  {
    name: 'BR-CO-14 VAT total one minor unit above the rows',
    sample: 'domestic-se',
    rule: 'BR-CO-14',
    severity: 'error',
    mutate(doc) {
      addTax(doc, 1);
    },
  },
  {
    name: 'BR-CO-15 total with VAT one minor unit below the sum',
    sample: 'domestic-se',
    rule: 'BR-CO-15',
    severity: 'error',
    mutate(doc) {
      doc.totals.taxInclusive -= 1;
      doc.totals.payable -= 1;
    },
  },
  {
    name: 'BR-CO-16 amount due one minor unit below the total with VAT',
    sample: 'credit-note',
    rule: 'BR-CO-16',
    severity: 'error',
    mutate(doc) {
      doc.totals.payable -= 1;
    },
  },
  {
    name: 'BR-CO-17 row tax one whole unit above taxable times rate',
    sample: 'domestic-se',
    rule: 'BR-CO-17',
    severity: 'error',
    mutate(doc) {
      row(doc, 1).tax += 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-CO-17 tax on a zero-rate row',
    sample: 'reverse-charge-de',
    rule: 'BR-CO-17',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).tax = 150;
      addTax(doc, 150);
    },
  },
  {
    name: 'BR-CO-18 no VAT breakdown',
    sample: 'export-no',
    rule: 'BR-CO-18',
    severity: 'error',
    mutate(doc) {
      doc.taxRows = [];
    },
  },
  {
    name: 'BR-CO-25 no due date and no payment terms',
    sample: 'domestic-se',
    rule: 'BR-CO-25',
    severity: 'error',
    mutate(doc) {
      doc.dueDate = null;
      doc.paymentTerms = null;
    },
  },
  // Standard rate, S.
  {
    name: 'BR-S-01 standard-rated lines without a standard-rated row',
    sample: 'credit-note',
    rule: 'BR-S-01',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).category = 'Z';
    },
  },
  {
    name: 'BR-S-02 standard-rated lines and no seller VAT id',
    sample: 'domestic-se',
    rule: 'BR-S-02',
    severity: 'error',
    mutate(doc) {
      doc.seller.vatId = null;
    },
  },
  {
    name: 'BR-S-05 standard-rated line at rate 0',
    sample: 'eur-from-sek',
    rule: 'BR-S-05',
    severity: 'error',
    mutate(doc) {
      line(doc, 1).rate = '0';
    },
  },
  {
    name: 'BR-S-08 standard-rated row taxable one whole unit above its lines',
    sample: 'domestic-se',
    rule: 'BR-S-08',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).taxable = 175100;
      row(doc, 0).tax = 21012;
      addTax(doc, 12);
    },
  },
  {
    name: 'BR-S-09 standard-rated row tax one whole unit below taxable times rate',
    sample: 'eur-from-sek',
    rule: 'BR-S-09',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).tax -= 100;
      addTax(doc, -100);
    },
  },
  {
    name: 'BR-S-10 standard-rated row with an exemption reason',
    sample: 'domestic-se',
    rule: 'BR-S-10',
    severity: 'error',
    mutate(doc) {
      row(doc, 1).exemptionText = 'Exempt from VAT';
    },
  },
  // Zero rated, Z (the domestic invoice turned to Z, then broken).
  {
    name: 'BR-Z-01 two zero-rated rows',
    sample: 'domestic-se',
    rule: 'BR-Z-01',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-Z-02 zero-rated lines and no seller VAT id',
    sample: 'domestic-se',
    rule: 'BR-Z-02',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      doc.seller.vatId = null;
    },
  },
  {
    name: 'BR-Z-05 zero-rated line at rate 6',
    sample: 'domestic-se',
    rule: 'BR-Z-05',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      line(doc, 2).rate = '6';
    },
  },
  {
    name: 'BR-Z-08 zero-rated row taxable one minor unit above its lines',
    sample: 'domestic-se',
    rule: 'BR-Z-08',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      row(doc, 0).taxable += 1;
    },
  },
  {
    name: 'BR-Z-09 tax on a zero-rated row',
    sample: 'domestic-se',
    rule: 'BR-Z-09',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      row(doc, 0).tax = 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-Z-10 zero-rated row with an exemption reason',
    sample: 'domestic-se',
    rule: 'BR-Z-10',
    severity: 'error',
    mutate(doc) {
      zeroRated(doc);
      row(doc, 0).exemptionCode = EXEMPT_CODE;
    },
  },
  // Exempt, E (the credit note turned to E, then broken).
  {
    name: 'BR-E-01 two exempt rows',
    sample: 'credit-note',
    rule: 'BR-E-01',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-E-02 exempt lines and no seller VAT id or tax registration',
    sample: 'credit-note',
    rule: 'BR-E-02',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      doc.seller.vatId = null;
      doc.seller.taxRegistrationId = null;
    },
  },
  {
    name: 'BR-E-05 exempt line at rate 25',
    sample: 'credit-note',
    rule: 'BR-E-05',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      line(doc, 0).rate = '25';
    },
  },
  {
    name: 'BR-E-08 exempt row taxable one minor unit below its lines',
    sample: 'credit-note',
    rule: 'BR-E-08',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      row(doc, 0).taxable -= 1;
    },
  },
  {
    name: 'BR-E-09 tax on an exempt row',
    sample: 'credit-note',
    rule: 'BR-E-09',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      row(doc, 0).tax = 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-E-10 exempt row without an exemption reason',
    sample: 'credit-note',
    rule: 'BR-E-10',
    severity: 'error',
    mutate(doc) {
      exempt(doc);
      row(doc, 0).exemptionCode = null;
      row(doc, 0).exemptionText = null;
    },
  },
  // Reverse charge, AE.
  {
    name: 'BR-AE-01 two reverse-charge rows',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-01',
    severity: 'error',
    mutate(doc) {
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-AE-02 reverse charge and neither buyer VAT id nor legal id',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-02',
    severity: 'error',
    mutate(doc) {
      doc.buyer.vatId = null;
      doc.buyer.legalId = null;
    },
  },
  {
    name: 'BR-AE-05 reverse-charge line at rate 25',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-05',
    severity: 'error',
    mutate(doc) {
      line(doc, 1).rate = '25';
    },
  },
  {
    name: 'BR-AE-08 reverse-charge row taxable one minor unit above its lines',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-08',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).taxable += 1;
    },
  },
  {
    name: 'BR-AE-09 tax on a reverse-charge row',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-09',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).tax = 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-AE-10 reverse-charge row without an exemption reason',
    sample: 'reverse-charge-de',
    rule: 'BR-AE-10',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).exemptionCode = null;
      row(doc, 0).exemptionText = ' ';
    },
  },
  // Intra-Community supply, K (BR-IC-).
  {
    name: 'BR-IC-01 two intra-Community rows',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-01',
    severity: 'error',
    mutate(doc) {
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-IC-02 intra-Community supply without the buyer VAT id',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-02',
    severity: 'error',
    mutate(doc) {
      doc.buyer.vatId = null;
    },
  },
  {
    name: 'BR-IC-05 intra-Community line at rate 24',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-05',
    severity: 'error',
    mutate(doc) {
      line(doc, 0).rate = '24';
    },
  },
  {
    name: 'BR-IC-08 intra-Community row taxable one minor unit below its lines',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-08',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).taxable -= 1;
    },
  },
  {
    name: 'BR-IC-09 tax on an intra-Community row',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-09',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).tax = 120250;
      addTax(doc, 120250);
    },
  },
  {
    name: 'BR-IC-10 intra-Community row without an exemption reason',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-10',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).exemptionCode = null;
      row(doc, 0).exemptionText = null;
    },
  },
  {
    name: 'BR-IC-11 intra-Community supply without a delivery date',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-11',
    severity: 'error',
    mutate(doc) {
      doc.deliveryDate = null;
    },
  },
  {
    name: 'BR-IC-12 intra-Community supply without the delivery country',
    sample: 'intra-eu-goods',
    rule: 'BR-IC-12',
    severity: 'error',
    mutate(doc) {
      doc.deliveryCountry = null;
    },
  },
  // Export outside the EU, G.
  {
    name: 'BR-G-01 two export rows',
    sample: 'export-no',
    rule: 'BR-G-01',
    severity: 'error',
    mutate(doc) {
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-G-02 export without the seller VAT id (F-skatt does not count)',
    sample: 'export-no',
    rule: 'BR-G-02',
    severity: 'error',
    mutate(doc) {
      doc.seller.vatId = null;
      doc.seller.taxRegistrationId = 'Godkänd för F-skatt';
    },
  },
  {
    name: 'BR-G-05 export line at rate 25',
    sample: 'export-no',
    rule: 'BR-G-05',
    severity: 'error',
    mutate(doc) {
      line(doc, 0).rate = '25';
    },
  },
  {
    name: 'BR-G-08 export row taxable one minor unit below its lines',
    sample: 'export-no',
    rule: 'BR-G-08',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).taxable -= 1;
    },
  },
  {
    name: 'BR-G-09 tax on an export row',
    sample: 'export-no',
    rule: 'BR-G-09',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).tax = 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-G-10 export row without an exemption reason',
    sample: 'export-no',
    rule: 'BR-G-10',
    severity: 'error',
    mutate(doc) {
      row(doc, 0).exemptionCode = '';
      row(doc, 0).exemptionText = null;
    },
  },
  // Not subject to VAT, O (the reverse-charge invoice turned to O, then broken).
  {
    name: 'BR-O-01 two not-subject rows',
    sample: 'reverse-charge-de',
    rule: 'BR-O-01',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      rowPerLine(doc);
    },
  },
  {
    name: 'BR-O-02 document turned to category O keeps its VAT ids',
    sample: 'reverse-charge-de',
    rule: 'BR-O-02',
    severity: 'error',
    mutate(doc) {
      turnTo(doc, 'O', 'VATEX-EU-O', 'Not subject to VAT');
    },
  },
  {
    name: 'BR-O-08 not-subject row taxable one minor unit above its lines',
    sample: 'reverse-charge-de',
    rule: 'BR-O-08',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      row(doc, 0).taxable += 1;
    },
  },
  {
    name: 'BR-O-09 tax on a not-subject row',
    sample: 'reverse-charge-de',
    rule: 'BR-O-09',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      row(doc, 0).tax = 100;
      addTax(doc, 100);
    },
  },
  {
    name: 'BR-O-10 not-subject row without an exemption reason',
    sample: 'reverse-charge-de',
    rule: 'BR-O-10',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      row(doc, 0).exemptionCode = null;
      row(doc, 0).exemptionText = null;
    },
  },
  {
    name: 'BR-O-11 not-subject row beside a standard-rated row',
    sample: 'reverse-charge-de',
    rule: 'BR-O-11',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      doc.taxRows.push({
        category: 'S',
        rate: '25',
        taxable: 0,
        tax: 0,
        exemptionCode: null,
        exemptionText: null,
      });
    },
  },
  {
    name: 'BR-O-12 not-subject row and a standard-rated line',
    sample: 'reverse-charge-de',
    rule: 'BR-O-12',
    severity: 'error',
    mutate(doc) {
      outsideScope(doc);
      line(doc, 1).category = 'S';
      line(doc, 1).rate = '25';
    },
  },
  // Tax currency, preceding invoice, payment account, endpoint schemes.
  {
    name: 'BR-53 tax currency without the VAT total in it',
    sample: 'eur-from-sek',
    rule: 'BR-53',
    severity: 'error',
    mutate(doc) {
      doc.taxTotalInTaxCurrency = null;
    },
  },
  {
    name: 'BR-55 preceding invoice without its number',
    sample: 'credit-note',
    rule: 'BR-55',
    severity: 'error',
    mutate(doc) {
      doc.preceding = { number: ' ', issueDate: '2026-12-01' };
    },
  },
  {
    name: 'BR-61 credit transfer without an account',
    sample: 'domestic-se',
    rule: 'BR-61',
    severity: 'error',
    mutate(doc) {
      pay(doc).accountId = null;
    },
  },
  {
    name: 'BR-62 seller endpoint without its scheme',
    sample: 'domestic-se',
    rule: 'BR-62',
    severity: 'error',
    mutate(doc) {
      doc.seller.endpointScheme = null;
    },
  },
  {
    name: 'BR-63 buyer endpoint without its scheme',
    sample: 'reverse-charge-de',
    rule: 'BR-63',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointScheme = '';
    },
  },
  // Decimals: a currency of three minor digits, one fault per amount the writer prints.
  {
    name: 'BR-DEC-09 line net total with three decimals',
    sample: 'domestic-se',
    rule: 'BR-DEC-09',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-12 total without VAT with three decimals',
    sample: 'domestic-se',
    rule: 'BR-DEC-12',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-13 VAT total with three decimals',
    sample: 'reverse-charge-de',
    rule: 'BR-DEC-13',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-14 total with VAT with three decimals',
    sample: 'export-no',
    rule: 'BR-DEC-14',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-15 VAT total in the tax currency with three decimals',
    sample: 'eur-from-sek',
    rule: 'BR-DEC-15',
    severity: 'error',
    mutate(doc) {
      doc.taxCurrency = 'KWD';
      doc.taxDigits = 3;
      doc.taxTotalInTaxCurrency = 18975;
    },
  },
  {
    name: 'BR-DEC-18 amount due with three decimals',
    sample: 'export-no',
    rule: 'BR-DEC-18',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-19 row taxable amount with three decimals',
    sample: 'credit-note',
    rule: 'BR-DEC-19',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-20 row tax amount with three decimals',
    sample: 'credit-note',
    rule: 'BR-DEC-20',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-23 line net amount with three decimals',
    sample: 'credit-note',
    rule: 'BR-DEC-23',
    severity: 'error',
    mutate: threeDigits,
  },
  {
    name: 'BR-DEC-24 line allowance with three decimals',
    sample: 'intra-eu-goods',
    rule: 'BR-DEC-24',
    severity: 'error',
    mutate: threeDigits,
  },
  // Peppol rules on the document.
  {
    name: 'PEPPOL-EN16931-R003 neither buyer reference nor order reference',
    sample: 'domestic-se',
    rule: 'PEPPOL-EN16931-R003',
    severity: 'error',
    mutate(doc) {
      doc.buyerReference = null;
    },
  },
  {
    name: 'PEPPOL-EN16931-R003 order reference blank',
    sample: 'export-no',
    rule: 'PEPPOL-EN16931-R003',
    severity: 'error',
    mutate(doc) {
      doc.orderReference = '  ';
    },
  },
  {
    name: 'PEPPOL-EN16931-R005 tax currency equal to the currency',
    sample: 'eur-from-sek',
    rule: 'PEPPOL-EN16931-R005',
    severity: 'error',
    mutate(doc) {
      doc.taxCurrency = 'EUR';
    },
  },
  {
    name: 'PEPPOL-EN16931-R010 buyer without an endpoint',
    sample: 'reverse-charge-de',
    rule: 'PEPPOL-EN16931-R010',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointId = null;
      doc.buyer.endpointScheme = null;
    },
  },
  {
    name: 'PEPPOL-EN16931-R020 seller without an endpoint',
    sample: 'domestic-se',
    rule: 'PEPPOL-EN16931-R020',
    severity: 'error',
    mutate(doc) {
      doc.seller.endpointId = null;
      doc.seller.endpointScheme = null;
    },
  },
  {
    name: 'PEPPOL-EN16931-R120 line quantity changed, net kept',
    sample: 'domestic-se',
    rule: 'PEPPOL-EN16931-R120',
    severity: 'error',
    mutate(doc) {
      line(doc, 0).quantity = '12.6';
    },
  },
  {
    name: 'PEPPOL-EN16931-R120 line allowance three minor units off',
    sample: 'export-no',
    rule: 'PEPPOL-EN16931-R120',
    severity: 'error',
    mutate(doc) {
      line(doc, 1).discount = 32239;
    },
  },
  // Peppol identifier formats of both parties.
  {
    name: 'PEPPOL-COMMON-R040 GLN endpoint with a wrong check digit',
    sample: 'domestic-se',
    rule: 'PEPPOL-COMMON-R040',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointScheme = '0088';
      doc.buyer.endpointId = '7350000000001';
    },
  },
  {
    name: 'PEPPOL-COMMON-R041 Norwegian organisation number with a wrong check digit',
    sample: 'export-no',
    rule: 'PEPPOL-COMMON-R041',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointId = '923847155';
    },
  },
  {
    name: 'PEPPOL-COMMON-R042 Danish CVR number of nine characters',
    sample: 'intra-eu-goods',
    rule: 'PEPPOL-COMMON-R042',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointScheme = '0184';
      doc.buyer.endpointId = 'DK2817364';
    },
  },
  {
    name: 'PEPPOL-COMMON-R043 Belgian enterprise number with a wrong check',
    sample: 'credit-note',
    rule: 'PEPPOL-COMMON-R043',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointScheme = '0208';
      doc.buyer.endpointId = '0123456748';
    },
  },
  {
    name: 'PEPPOL-COMMON-R049 Swedish organisation number of nine digits',
    sample: 'domestic-se',
    rule: 'PEPPOL-COMMON-R049',
    severity: 'error',
    mutate(doc) {
      doc.buyer.endpointId = '559123456';
    },
  },
  // Swedish seller, SE-R-001 to SE-R-013 (011 and 012 need codes the model does not hold).
  {
    name: 'SE-R-001 Swedish VAT number of twelve characters',
    sample: 'domestic-se',
    rule: 'SE-R-001',
    severity: 'error',
    mutate(doc) {
      doc.seller.vatId = 'SE5567890123';
    },
  },
  {
    name: 'SE-R-002 Swedish VAT number with a letter in its digits',
    sample: 'domestic-se',
    rule: 'SE-R-002',
    severity: 'error',
    mutate(doc) {
      doc.seller.vatId = 'SE556789O12301';
    },
  },
  {
    name: 'SE-R-003 Swedish organisation number with a hyphen',
    sample: 'domestic-se',
    rule: 'SE-R-003',
    severity: 'error',
    mutate(doc) {
      doc.seller.legalId = '556789-0123';
    },
  },
  {
    name: 'SE-R-004 Swedish organisation number of eight digits',
    sample: 'domestic-se',
    rule: 'SE-R-004',
    severity: 'error',
    mutate(doc) {
      doc.seller.legalId = '55678901';
    },
  },
  {
    name: 'SE-R-005 Swedish tax registration that is not F-skatt',
    sample: 'domestic-se',
    rule: 'SE-R-005',
    severity: 'error',
    mutate(doc) {
      doc.seller.taxRegistrationId = 'Innehar F-skattsedel';
    },
  },
  {
    name: 'SE-R-006 Swedish standard rate of 15',
    sample: 'domestic-se',
    rule: 'SE-R-006',
    severity: 'error',
    mutate(doc) {
      line(doc, 2).rate = '15';
      row(doc, 0).rate = '15';
      row(doc, 0).tax = 26250;
      addTax(doc, 5250);
    },
  },
  {
    name: 'SE-R-007 plusgiro number with a hyphen',
    sample: 'intra-eu-goods',
    rule: 'SE-R-007',
    severity: 'warning',
    mutate(doc) {
      pay(doc).accountId = '412700-7';
    },
  },
  {
    name: 'SE-R-008 bankgiro number with a hyphen',
    sample: 'domestic-se',
    rule: 'SE-R-008',
    severity: 'warning',
    mutate(doc) {
      pay(doc).accountId = '5432-178';
    },
  },
  {
    name: 'SE-R-009 bankgiro number of six digits',
    sample: 'credit-note',
    rule: 'SE-R-009',
    severity: 'warning',
    mutate(doc) {
      pay(doc).accountId = '543217';
    },
  },
  {
    name: 'SE-R-010 plusgiro number of nine digits',
    sample: 'intra-eu-goods',
    rule: 'SE-R-010',
    severity: 'warning',
    mutate(doc) {
      pay(doc).accountId = '412700712';
    },
  },
  {
    name: 'SE-R-013 Swedish organisation number with a wrong check digit',
    sample: 'eur-from-sek',
    rule: 'SE-R-013',
    severity: 'error',
    mutate(doc) {
      doc.seller.legalId = '5567890124';
    },
  },
];
