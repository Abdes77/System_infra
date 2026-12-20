// Rule checks on the model (design part 15, 4.2, D14, D17, D19): `checkInvoice` reports, by rule
// id, the EN 16931 core rules, the Peppol BIS Billing 3.0 rules and the Swedish rules this platform
// can break, before any XML exists. It is not the official Schematron (that needs an XSLT 2
// processor, design section 8). The rules were read on the Peppol BIS Billing 3.0 rule pages
// (`ubl-tc434`, `ubl-peppol`); the messages are written here. `RULE_IDS` is exactly the set of
// rules the planted faults of `test/faults.ts` prove (docs/DECISIONS.md, T15XS07, T15XS08).
//
// Input is never trusted: a member that is missing, of the wrong type, blank, `NaN` or not a safe
// integer amount counts as absent. Absent amounts are reported by their presence rule; the sum
// rules that need them are skipped then, except where absent cannot equal the expected value
// (a row's taxable amount or tax, the VAT total). Sums and VAT are exact (`BigInt`), VAT rounded
// half away from zero to minor units (D14), without the official tolerance of one unit.

import { luhnOk } from './luhn.ts';
import type { EInvoice } from './model.ts';
import { parseParticipantId } from './participant.ts';

export interface RuleIssue {
  rule: string;
  path: string;
  message: string;
  severity: 'error' | 'warning';
}

/** The rules `checkInvoice` reports, each proven by a planted fault. */
export const RULE_IDS: readonly string[] = Object.freeze([
  'BR-02',
  'BR-03',
  'BR-05',
  'BR-06',
  'BR-07',
  'BR-09',
  'BR-11',
  'BR-12',
  'BR-13',
  'BR-14',
  'BR-15',
  'BR-16',
  'BR-21',
  'BR-22',
  'BR-23',
  'BR-24',
  'BR-25',
  'BR-26',
  'BR-27',
  'BR-CO-10',
  'BR-CO-13',
  'BR-CO-14',
  'BR-CO-15',
  'BR-CO-16',
  'BR-CO-17',
  'BR-CO-18',
  'BR-CO-25',
  'BR-S-01',
  'BR-S-02',
  'BR-S-05',
  'BR-S-08',
  'BR-S-09',
  'BR-S-10',
  'BR-Z-01',
  'BR-Z-02',
  'BR-Z-05',
  'BR-Z-08',
  'BR-Z-09',
  'BR-Z-10',
  'BR-E-01',
  'BR-E-02',
  'BR-E-05',
  'BR-E-08',
  'BR-E-09',
  'BR-E-10',
  'BR-AE-01',
  'BR-AE-02',
  'BR-AE-05',
  'BR-AE-08',
  'BR-AE-09',
  'BR-AE-10',
  'BR-IC-01',
  'BR-IC-02',
  'BR-IC-05',
  'BR-IC-08',
  'BR-IC-09',
  'BR-IC-10',
  'BR-IC-11',
  'BR-IC-12',
  'BR-G-01',
  'BR-G-02',
  'BR-G-05',
  'BR-G-08',
  'BR-G-09',
  'BR-G-10',
  'BR-O-01',
  'BR-O-02',
  'BR-O-08',
  'BR-O-09',
  'BR-O-10',
  'BR-O-11',
  'BR-O-12',
  'BR-53',
  'BR-55',
  'BR-61',
  'BR-62',
  'BR-63',
  'BR-DEC-09',
  'BR-DEC-12',
  'BR-DEC-13',
  'BR-DEC-14',
  'BR-DEC-15',
  'BR-DEC-18',
  'BR-DEC-19',
  'BR-DEC-20',
  'BR-DEC-23',
  'BR-DEC-24',
  'PEPPOL-EN16931-R003',
  'PEPPOL-EN16931-R005',
  'PEPPOL-EN16931-R010',
  'PEPPOL-EN16931-R020',
  'PEPPOL-EN16931-R120',
  'PEPPOL-COMMON-R040',
  'PEPPOL-COMMON-R041',
  'PEPPOL-COMMON-R042',
  'PEPPOL-COMMON-R043',
  'PEPPOL-COMMON-R049',
  'SE-R-001',
  'SE-R-002',
  'SE-R-003',
  'SE-R-004',
  'SE-R-005',
  'SE-R-006',
  'SE-R-007',
  'SE-R-008',
  'SE-R-009',
  'SE-R-010',
  'SE-R-013',
]);

/** The rules flagged `warning` on the rule pages; every other rule is `fatal`, an error. */
const WARNINGS: ReadonlySet<string> = new Set(['SE-R-007', 'SE-R-008', 'SE-R-009', 'SE-R-010']);

type Bag = Record<string, unknown>;

/** The VAT categories with rules here, the prefix of their rule ids and their name. */
type Category = 'S' | 'Z' | 'E' | 'AE' | 'K' | 'G' | 'O';
const CATEGORIES: readonly Category[] = ['S', 'Z', 'E', 'AE', 'K', 'G', 'O'];
const PREFIX: Record<Category, string> = {
  S: 'BR-S',
  Z: 'BR-Z',
  E: 'BR-E',
  AE: 'BR-AE',
  K: 'BR-IC',
  G: 'BR-G',
  O: 'BR-O',
};
const NAME: Record<Category, string> = {
  S: 'standard rated',
  Z: 'zero rated',
  E: 'exempt from VAT',
  AE: 'reverse charge',
  K: 'intra-Community supply',
  G: 'export outside the EU',
  O: 'not subject to VAT',
};

/** The Swedish standard rates (SE-R-006). */
const SWEDISH_RATES: readonly number[] = [25, 12, 6];
const F_SKATT = 'Godkänd för F-skatt';
const ZERO = BigInt(0);
const ONE = BigInt(1);
const TWO = BigInt(2);
const TEN = BigInt(10);
const HUNDRED = BigInt(100);

function bag(value: unknown): Bag {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Bag) : {};
}

function present(value: unknown): boolean {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function list(value: unknown): Bag[] {
  return Array.isArray(value) ? Array.from(value, bag) : [];
}

/** Text with its white space normalised, or null when not a string or blank. */
function text(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const t = value.replace(/\s+/g, ' ').trim();
  return t === '' ? null : t;
}

/** An amount in minor units: a safe integer, else absent. */
function amount(value: unknown): bigint | null {
  return typeof value === 'number' && Number.isSafeInteger(value) ? BigInt(value) : null;
}

/** A count of minor digits: an integer from 0 to 20, else absent. */
function digitsOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 20
    ? value
    : null;
}

interface Dec {
  n: bigint; // the digits as an integer
  s: number; // the number of decimals
}

/** Decimal text (`12.5`, `-3`, `25`) as an exact value, else absent. */
function decimal(value: unknown): Dec | null {
  const t = text(value);
  if (t === null) return null;
  const m = /^([+-]?)([0-9]+)(?:\.([0-9]+))?$/.exec(t);
  if (!m) return null;
  const frac = m[3] ?? '';
  const n = BigInt(`${m[2]}${frac}`);
  return { n: m[1] === '-' ? -n : n, s: frac.length };
}

function pow10(k: number): bigint {
  return TEN ** BigInt(k);
}

function sameDec(a: Dec, b: Dec): boolean {
  return a.n * pow10(b.s) === b.n * pow10(a.s);
}

function decEquals(a: Dec, whole: number): boolean {
  return a.n === BigInt(whole) * pow10(a.s);
}

function abs(v: bigint): bigint {
  return v < ZERO ? -v : v;
}

/** `num / den` rounded half away from zero (`den` positive). */
function roundDiv(num: bigint, den: bigint): bigint {
  const a = abs(num);
  let q = a / den;
  if ((a % den) * TWO >= den) q += ONE;
  return num < ZERO ? -q : q;
}

/** VAT of a taxable amount at a rate, in minor units, rounded half away from zero (D14). */
function vatOf(taxable: bigint, rate: Dec): bigint {
  return roundDiv(taxable * rate.n, HUNDRED * pow10(rate.s));
}

/** A calendar date `YYYY-MM-DD`. */
function isDate(value: unknown): boolean {
  const t = text(value);
  if (t === null) return false;
  const m = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/.exec(t);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d;
}

/** Numeric in the sense of XPath `number()`: an optional sign, digits and an optional fraction. */
function numeric(value: string): boolean {
  return /^[+-]?([0-9]+(\.[0-9]*)?|\.[0-9]+)$/.test(value);
}

function categoryOf(value: unknown): Category | null {
  const t = text(value);
  return t !== null && (CATEGORIES as readonly string[]).includes(t) ? (t as Category) : null;
}

/** Peppol identifier check of an id under a scheme (PEPPOL-COMMON-R040 to R043, R049). */
const SCHEME_RULES: Record<string, { rule: string; what: string }> = {
  '0088': { rule: 'PEPPOL-COMMON-R040', what: 'a GLN with a valid GS1 check digit' },
  '0192': {
    rule: 'PEPPOL-COMMON-R041',
    what: 'a Norwegian organisation number of nine digits with a valid check digit',
  },
  '0184': {
    rule: 'PEPPOL-COMMON-R042',
    what: 'a Danish CVR number of eight digits, with or without the DK prefix',
  },
  '0208': {
    rule: 'PEPPOL-COMMON-R043',
    what: 'a Belgian enterprise number of ten digits with a valid modulo 97 check',
  },
  '0007': {
    rule: 'PEPPOL-COMMON-R049',
    what: 'a Swedish organisation number of ten digits with a valid Luhn check digit',
  },
};

class Issues {
  readonly items: RuleIssue[] = [];

  add(rule: string, path: string, message: string): void {
    this.items.push({ rule, path, message, severity: WARNINGS.has(rule) ? 'warning' : 'error' });
  }
}

/**
 * Checks an invoice or credit note on the model and returns its rule issues: document rules
 * first, then the lines in order, then the tax rows in order. Never throws.
 */
export function checkInvoice(doc: EInvoice): RuleIssue[] {
  const d = bag(doc);
  const head = new Issues();
  const lineIssues = new Issues();
  const rowIssues = new Issues();

  const seller = bag(d.seller);
  const buyer = bag(d.buyer);
  const totals = bag(d.totals);
  const lines = list(d.lines);
  const rows = list(d.taxRows);
  const digits = digitsOf(d.digits);
  const decimalsWrong = digits === null || digits > 2;
  const decimalsText = digits === null ? 'an unknown number of' : String(digits);
  const sellerCountry = text(seller.country);
  const swedish = sellerCountry === 'SE';

  // Mandatory items, BR-02 to BR-16.
  if (text(d.number) === null) head.add('BR-02', 'number', 'The invoice number (BT-1) is missing.');
  if (!isDate(d.issueDate)) {
    head.add('BR-03', 'issueDate', 'The issue date (BT-2) is missing or not a date YYYY-MM-DD.');
  }
  const currency = text(d.currency);
  if (currency === null) {
    head.add('BR-05', 'currency', 'The invoice currency code (BT-5) is missing.');
  }
  if (text(seller.name) === null) {
    head.add('BR-06', 'seller.name', 'The seller name (BT-27) is missing.');
  }
  if (text(buyer.name) === null) {
    head.add('BR-07', 'buyer.name', 'The buyer name (BT-44) is missing.');
  }
  if (sellerCountry === null) {
    head.add('BR-09', 'seller.country', 'The seller country code (BT-40) is missing.');
  }
  if (text(buyer.country) === null) {
    head.add('BR-11', 'buyer.country', 'The buyer country code (BT-55) is missing.');
  }
  const lineNet = amount(totals.lineNet);
  const taxExclusive = amount(totals.taxExclusive);
  const taxTotal = amount(totals.tax);
  const taxInclusive = amount(totals.taxInclusive);
  const payable = amount(totals.payable);
  if (lineNet === null) {
    head.add('BR-12', 'totals.lineNet', 'The sum of line net amounts (BT-106) is missing.');
  }
  if (taxExclusive === null) {
    head.add('BR-13', 'totals.taxExclusive', 'The total without VAT (BT-109) is missing.');
  }
  if (taxInclusive === null) {
    head.add('BR-14', 'totals.taxInclusive', 'The total with VAT (BT-112) is missing.');
  }
  if (payable === null) {
    head.add('BR-15', 'totals.payable', 'The amount due for payment (BT-115) is missing.');
  }
  if (lines.length === 0) head.add('BR-16', 'lines', 'The invoice has no invoice line (BG-25).');

  // Sums, BR-CO-10 to BR-CO-18, and the due date or terms, BR-CO-25.
  const nets = lines.map((l) => amount(l.netAmount));
  if (lineNet !== null && nets.every((n) => n !== null)) {
    const sum = nets.reduce<bigint>((a, n) => a + (n ?? ZERO), ZERO);
    if (lineNet !== sum) {
      head.add(
        'BR-CO-10',
        'totals.lineNet',
        'The sum of line net amounts (BT-106) does not equal the sum of the line net amounts (BT-131).',
      );
    }
  }
  if (taxExclusive !== null && lineNet !== null && taxExclusive !== lineNet) {
    head.add(
      'BR-CO-13',
      'totals.taxExclusive',
      'The total without VAT (BT-109) does not equal the sum of line net amounts (BT-106).',
    );
  }
  const rowTaxes = rows.map((r) => amount(r.tax));
  if (
    taxTotal === null ||
    (rowTaxes.every((t) => t !== null) &&
      taxTotal !== rowTaxes.reduce<bigint>((a, t) => a + (t ?? ZERO), ZERO))
  ) {
    head.add(
      'BR-CO-14',
      'totals.tax',
      'The VAT total (BT-110) is missing or does not equal the sum of the VAT category tax amounts (BT-117).',
    );
  }
  if (
    taxInclusive !== null &&
    taxExclusive !== null &&
    taxTotal !== null &&
    taxInclusive !== taxExclusive + taxTotal
  ) {
    head.add(
      'BR-CO-15',
      'totals.taxInclusive',
      'The total with VAT (BT-112) does not equal the total without VAT (BT-109) plus the VAT total (BT-110).',
    );
  }
  if (payable !== null && taxInclusive !== null && payable !== taxInclusive) {
    head.add(
      'BR-CO-16',
      'totals.payable',
      'The amount due for payment (BT-115) does not equal the total with VAT (BT-112).',
    );
  }
  if (rows.length === 0) {
    head.add('BR-CO-18', 'taxRows', 'The invoice has no VAT breakdown (BG-23).');
  }
  if (
    d.typeCode === 380 &&
    payable !== null &&
    payable > ZERO &&
    !isDate(d.dueDate) &&
    text(d.paymentTerms) === null
  ) {
    head.add(
      'BR-CO-25',
      'dueDate',
      'An invoice with a positive amount due (BT-115) needs a due date (BT-9) or payment terms (BT-20).',
    );
  }

  // Tax currency, preceding invoice, payment account, endpoint schemes.
  const taxCurrency = text(d.taxCurrency);
  const taxInTaxCurrency = amount(d.taxTotalInTaxCurrency);
  if (taxCurrency !== null && taxInTaxCurrency === null) {
    head.add(
      'BR-53',
      'taxTotalInTaxCurrency',
      'A VAT accounting currency (BT-6) needs the VAT total in that currency (BT-111).',
    );
  }
  if (present(d.preceding) && text(bag(d.preceding).number) === null) {
    head.add(
      'BR-55',
      'preceding.number',
      'The preceding invoice reference (BG-3) lacks the preceding invoice number (BT-25).',
    );
  }
  const pay = present(d.paymentMeans) ? bag(d.paymentMeans) : null;
  const payCode = pay ? text(typeof pay.code === 'number' ? String(pay.code) : pay.code) : null;
  const accountId = pay ? text(pay.accountId) : null;
  if (pay && (payCode === '30' || payCode === '58') && accountId === null) {
    head.add(
      'BR-61',
      'paymentMeans.accountId',
      'A credit transfer (BT-81 code 30 or 58) needs the payment account identifier (BT-84).',
    );
  }
  const sellerEndpoint = text(seller.endpointId);
  const buyerEndpoint = text(buyer.endpointId);
  if (sellerEndpoint !== null && text(seller.endpointScheme) === null) {
    head.add(
      'BR-62',
      'seller.endpointScheme',
      'The seller electronic address (BT-34) lacks its scheme identifier.',
    );
  }
  if (buyerEndpoint !== null && text(buyer.endpointScheme) === null) {
    head.add(
      'BR-63',
      'buyer.endpointScheme',
      'The buyer electronic address (BT-49) lacks its scheme identifier.',
    );
  }

  // Decimals of the printed document amounts (two at most).
  const dec = (rule: string, path: string, term: string, value: bigint | null): void => {
    if (decimalsWrong && value !== null) {
      head.add(rule, path, `The ${term} is written with ${decimalsText} decimals, more than two.`);
    }
  };
  dec('BR-DEC-09', 'totals.lineNet', 'sum of line net amounts (BT-106)', lineNet);
  dec('BR-DEC-12', 'totals.taxExclusive', 'total without VAT (BT-109)', taxExclusive);
  dec('BR-DEC-13', 'totals.tax', 'VAT total (BT-110)', taxTotal);
  dec('BR-DEC-14', 'totals.taxInclusive', 'total with VAT (BT-112)', taxInclusive);
  if (taxCurrency !== null && taxInTaxCurrency !== null) {
    const taxDigits = digitsOf(d.taxDigits);
    if (taxDigits === null || taxDigits > 2) {
      head.add(
        'BR-DEC-15',
        'taxTotalInTaxCurrency',
        `The VAT total in the VAT accounting currency (BT-111) is written with ${
          taxDigits === null ? 'an unknown number of' : taxDigits
        } decimals, more than two.`,
      );
    }
  }
  dec('BR-DEC-18', 'totals.payable', 'amount due for payment (BT-115)', payable);

  // Peppol rules on the document.
  if (text(d.buyerReference) === null && text(d.orderReference) === null) {
    head.add(
      'PEPPOL-EN16931-R003',
      'buyerReference',
      'Neither a buyer reference (BT-10) nor a purchase order reference (BT-13) is given.',
    );
  }
  if (taxCurrency !== null && taxCurrency === currency) {
    head.add(
      'PEPPOL-EN16931-R005',
      'taxCurrency',
      'The VAT accounting currency (BT-6) equals the invoice currency (BT-5); leave it out instead.',
    );
  }
  if (buyerEndpoint === null) {
    head.add(
      'PEPPOL-EN16931-R010',
      'buyer.endpointId',
      'The buyer electronic address (BT-49) is missing.',
    );
  }
  if (sellerEndpoint === null) {
    head.add(
      'PEPPOL-EN16931-R020',
      'seller.endpointId',
      'The seller electronic address (BT-34) is missing.',
    );
  }

  // Peppol identifier formats of both parties.
  const idCheck = (path: string, term: string, id: string | null, schemeValue: unknown): void => {
    const scheme = text(schemeValue);
    const found = scheme === null ? undefined : SCHEME_RULES[scheme];
    if (id === null || scheme === null || !found) return;
    if (parseParticipantId(`${scheme}:${id}`) === null) {
      head.add(found.rule, path, `The ${term} under scheme ${scheme} is not ${found.what}.`);
    }
  };
  idCheck(
    'seller.endpointId',
    'seller electronic address (BT-34)',
    sellerEndpoint,
    seller.endpointScheme,
  );
  idCheck(
    'seller.legalId',
    'seller legal registration identifier (BT-30)',
    text(seller.legalId),
    seller.legalIdScheme,
  );
  idCheck(
    'buyer.endpointId',
    'buyer electronic address (BT-49)',
    buyerEndpoint,
    buyer.endpointScheme,
  );
  idCheck(
    'buyer.legalId',
    'buyer legal registration identifier (BT-47)',
    text(buyer.legalId),
    buyer.legalIdScheme,
  );

  // Category rules on the document: the -01 breakdown count and the -02 identifiers.
  const lineCats = lines.map((l) => categoryOf(l.category));
  const rowCats = rows.map((r) => categoryOf(r.category));
  const sellerVat = text(seller.vatId);
  const sellerTaxId = sellerVat ?? text(seller.taxRegistrationId);
  const buyerVat = text(buyer.vatId);
  for (const cat of CATEGORIES) {
    if (!lineCats.includes(cat)) continue;
    const p = PREFIX[cat];
    const count = rowCats.filter((c) => c === cat).length;
    if (cat === 'S' ? count < 1 : count !== 1) {
      head.add(
        `${p}-01`,
        'taxRows',
        `Lines ${NAME[cat]} (BT-151 ${cat}) need ${
          cat === 'S' ? 'at least one' : 'exactly one'
        } VAT breakdown row (BG-23) of that category; there ${count === 1 ? 'is' : 'are'} ${count}.`,
      );
    }
    const sellerOk = cat === 'Z' || cat === 'E' || cat === 'AE' ? sellerTaxId : sellerVat;
    if (cat !== 'O' && sellerOk === null) {
      head.add(
        `${p}-02`,
        'seller.vatId',
        cat === 'Z' || cat === 'E' || cat === 'AE'
          ? `Lines ${NAME[cat]} need the seller VAT identifier (BT-31) or tax registration identifier (BT-32).`
          : `Lines ${NAME[cat]} need the seller VAT identifier (BT-31).`,
      );
    }
    if (cat === 'AE' && buyerVat === null && text(buyer.legalId) === null) {
      head.add(
        'BR-AE-02',
        'buyer.vatId',
        'Reverse charge lines need the buyer VAT identifier (BT-48) or legal registration identifier (BT-47).',
      );
    }
    if (cat === 'K' && buyerVat === null) {
      head.add(
        'BR-IC-02',
        'buyer.vatId',
        'Intra-Community supply lines need the buyer VAT identifier (BT-48).',
      );
    }
    if (cat === 'O' && sellerVat !== null) {
      head.add(
        'BR-O-02',
        'seller.vatId',
        'Lines not subject to VAT exclude the seller VAT identifier (BT-31).',
      );
    }
    if (cat === 'O' && buyerVat !== null) {
      head.add(
        'BR-O-02',
        'buyer.vatId',
        'Lines not subject to VAT exclude the buyer VAT identifier (BT-48).',
      );
    }
  }
  if (rowCats.includes('K')) {
    if (!isDate(d.deliveryDate)) {
      head.add(
        'BR-IC-11',
        'deliveryDate',
        'An intra-Community supply needs the actual delivery date (BT-72).',
      );
    }
    if (text(d.deliveryCountry) === null) {
      head.add(
        'BR-IC-12',
        'deliveryCountry',
        'An intra-Community supply needs the deliver-to country code (BT-80).',
      );
    }
  }

  // Swedish seller, SE-R-001 to SE-R-013.
  if (swedish) {
    if (sellerVat?.startsWith('SE')) {
      if (sellerVat.length !== 14) {
        head.add(
          'SE-R-001',
          'seller.vatId',
          'A Swedish seller VAT identifier (BT-31) has 14 characters, SE and twelve digits.',
        );
      }
      if (!/^[0-9]+$/.test(sellerVat.slice(2, 14))) {
        head.add(
          'SE-R-002',
          'seller.vatId',
          'The twelve characters after SE in a Swedish seller VAT identifier (BT-31) are digits.',
        );
      }
    }
    const orgNo = text(seller.legalId);
    if (orgNo !== null) {
      if (!numeric(orgNo)) {
        head.add(
          'SE-R-003',
          'seller.legalId',
          'A Swedish seller organisation number (BT-30) is numeric.',
        );
      }
      if (orgNo.length !== 10) {
        head.add(
          'SE-R-004',
          'seller.legalId',
          'A Swedish seller organisation number (BT-30) has ten characters.',
        );
      }
      if (!luhnOk(orgNo)) {
        head.add(
          'SE-R-013',
          'seller.legalId',
          'The last digit of the Swedish seller organisation number (BT-30) is not a valid Luhn check digit.',
        );
      }
    }
    const taxReg = text(seller.taxRegistrationId);
    if (taxReg !== null && taxReg !== F_SKATT) {
      head.add(
        'SE-R-005',
        'seller.taxRegistrationId',
        `A Swedish seller tax registration identifier (BT-32) reads '${F_SKATT}'.`,
      );
    }
    const scheme = pay ? pay.accountScheme : null;
    if (
      payCode === '30' &&
      accountId !== null &&
      (scheme === 'plusgiro' || scheme === 'bankgiro')
    ) {
      const plus = scheme === 'plusgiro';
      if (!numeric(accountId)) {
        head.add(
          plus ? 'SE-R-007' : 'SE-R-008',
          'paymentMeans.accountId',
          `A ${plus ? 'plusgiro' : 'bankgiro'} number (BT-84) is numeric.`,
        );
      }
      const [min, max] = plus ? [2, 8] : [7, 8];
      if (accountId.length < min || accountId.length > max) {
        head.add(
          plus ? 'SE-R-010' : 'SE-R-009',
          'paymentMeans.accountId',
          `A ${plus ? 'plusgiro' : 'bankgiro'} number (BT-84) has ${min} to ${max} characters.`,
        );
      }
    }
  }

  // Line rules, in line order.
  const oRow = rowCats.includes('O');
  const tolerance = pow10(digits ?? 2) * TWO; // 0.02 of a unit, in hundredths of a minor unit
  lines.forEach((l, i) => {
    const at = (member: string): string => `lines[${i}].${member}`;
    const n = i + 1;
    if (text(l.id) === null)
      lineIssues.add('BR-21', at('id'), `Line ${n} has no line identifier (BT-126).`);
    const quantity = decimal(l.quantity);
    if (quantity === null) {
      lineIssues.add('BR-22', at('quantity'), `Line ${n} has no invoiced quantity (BT-129).`);
    }
    if (text(l.unitCode) === null) {
      lineIssues.add('BR-23', at('unitCode'), `Line ${n} has no unit of measure code (BT-130).`);
    }
    const net = nets[i] ?? null;
    if (net === null) {
      lineIssues.add('BR-24', at('netAmount'), `Line ${n} has no line net amount (BT-131).`);
    }
    if (text(l.itemName) === null) {
      lineIssues.add('BR-25', at('itemName'), `Line ${n} has no item name (BT-153).`);
    }
    const price = amount(l.price);
    if (price === null) {
      lineIssues.add('BR-26', at('price'), `Line ${n} has no item net price (BT-146).`);
    } else if (price < ZERO) {
      lineIssues.add('BR-27', at('price'), `Line ${n} has a negative item net price (BT-146).`);
    }
    const discount = amount(l.discount) ?? ZERO;
    if (quantity !== null && price !== null && net !== null) {
      const scale = pow10(quantity.s);
      const diff = net * scale - (quantity.n * price - discount * scale);
      if (abs(diff) * HUNDRED > tolerance * scale) {
        lineIssues.add(
          'PEPPOL-EN16931-R120',
          at('netAmount'),
          `Line ${n}: the line net amount (BT-131) differs by more than 0.02 from quantity (BT-129) times net price (BT-146) less the allowance (BT-136).`,
        );
      }
    }
    const cat = lineCats[i] ?? null;
    if (cat !== null && cat !== 'O') {
      const rate = decimal(l.rate);
      const ok = rate !== null && (cat === 'S' ? rate.n > ZERO : rate.n === ZERO);
      if (!ok) {
        lineIssues.add(
          `${PREFIX[cat]}-05`,
          at('rate'),
          cat === 'S'
            ? `Line ${n} is standard rated, so its VAT rate (BT-152) is greater than zero.`
            : `Line ${n} is ${NAME[cat]}, so its VAT rate (BT-152) is 0.`,
        );
      }
    }
    if (oRow && cat !== 'O') {
      lineIssues.add(
        'BR-O-12',
        at('category'),
        `Line ${n} has a VAT category (BT-151) other than O on an invoice with a not-subject VAT breakdown (BT-118 O).`,
      );
    }
    if (decimalsWrong && net !== null) {
      lineIssues.add(
        'BR-DEC-23',
        at('netAmount'),
        `Line ${n}: the line net amount (BT-131) is written with ${decimalsText} decimals, more than two.`,
      );
    }
    if (decimalsWrong && discount !== ZERO) {
      lineIssues.add(
        'BR-DEC-24',
        at('discount'),
        `Line ${n}: the line allowance amount (BT-136) is written with ${decimalsText} decimals, more than two.`,
      );
    }
    if (swedish && cat === 'S') {
      const rate = decimal(l.rate);
      if (rate !== null && !SWEDISH_RATES.some((r) => decEquals(rate, r))) {
        lineIssues.add(
          'SE-R-006',
          at('rate'),
          `Line ${n}: a Swedish seller's standard VAT rate (BT-152) is 6, 12 or 25.`,
        );
      }
    }
  });

  // Tax row rules, in row order.
  rows.forEach((r, j) => {
    const at = (member: string): string => `taxRows[${j}].${member}`;
    const n = j + 1;
    const cat = rowCats[j] ?? null;
    const rate = decimal(r.rate);
    const taxable = amount(r.taxable);
    const tax = rowTaxes[j] ?? null;
    if (cat !== null) {
      const p = PREFIX[cat];
      // -08: the taxable amount is the sum of the category's line nets (per rate for S).
      const matching = lines
        .map((l, i) => ({ net: nets[i] ?? null, ok: lineCats[i] === cat, rate: decimal(l.rate) }))
        .filter(
          (x) =>
            x.ok && (cat !== 'S' || (rate !== null && x.rate !== null && sameDec(x.rate, rate))),
        );
      if (cat !== 'S' || rate !== null) {
        if (matching.every((x) => x.net !== null)) {
          const sum = matching.reduce<bigint>((a, x) => a + (x.net ?? ZERO), ZERO);
          if (taxable !== sum) {
            rowIssues.add(
              `${p}-08`,
              at('taxable'),
              `VAT breakdown row ${n} (${NAME[cat]}): the taxable amount (BT-116) does not equal the sum of its lines' net amounts (BT-131).`,
            );
          }
        }
      }
      // -09: the tax amount (S: taxable times rate; the others: zero).
      if (cat === 'S') {
        if (rate !== null && taxable !== null && tax !== vatOf(taxable, rate)) {
          rowIssues.add(
            'BR-S-09',
            at('tax'),
            `VAT breakdown row ${n} (standard rated): the tax amount (BT-117) does not equal the taxable amount (BT-116) times the rate (BT-119).`,
          );
        }
      } else if (tax !== ZERO) {
        rowIssues.add(
          `${p}-09`,
          at('tax'),
          `VAT breakdown row ${n} (${NAME[cat]}): the tax amount (BT-117) is not 0.`,
        );
      }
    }
    // BR-CO-17: every row with a rate (O is written without one).
    if (cat !== 'O') {
      if (rate === null) {
        rowIssues.add(
          'BR-CO-17',
          at('rate'),
          `VAT breakdown row ${n}: without a VAT rate (BT-119) its tax amount (BT-117) cannot be confirmed.`,
        );
      } else if (taxable !== null && tax !== vatOf(taxable, rate)) {
        rowIssues.add(
          'BR-CO-17',
          at('tax'),
          `VAT breakdown row ${n}: the tax amount (BT-117) does not equal the taxable amount (BT-116) times the rate (BT-119), rounded.`,
        );
      }
    }
    if (cat !== null) {
      const p = PREFIX[cat];
      const hasCode = text(r.exemptionCode) !== null;
      const reason = hasCode || text(r.exemptionText) !== null;
      if ((cat === 'S' || cat === 'Z') && reason) {
        rowIssues.add(
          `${p}-10`,
          at(hasCode ? 'exemptionCode' : 'exemptionText'),
          `VAT breakdown row ${n} (${NAME[cat]}) has an exemption reason (BT-120, BT-121); it must have none.`,
        );
      }
      if (cat !== 'S' && cat !== 'Z' && !reason) {
        rowIssues.add(
          `${p}-10`,
          at('exemptionCode'),
          `VAT breakdown row ${n} (${NAME[cat]}) needs an exemption reason code (BT-121) or text (BT-120).`,
        );
      }
    }
    if (oRow && cat !== 'O') {
      rowIssues.add(
        'BR-O-11',
        at('category'),
        `VAT breakdown row ${n} stands beside a not-subject row (BT-118 O), which must be the only one.`,
      );
    }
    if (decimalsWrong && taxable !== null) {
      rowIssues.add(
        'BR-DEC-19',
        at('taxable'),
        `VAT breakdown row ${n}: the taxable amount (BT-116) is written with ${decimalsText} decimals, more than two.`,
      );
    }
    if (decimalsWrong && tax !== null) {
      rowIssues.add(
        'BR-DEC-20',
        at('tax'),
        `VAT breakdown row ${n}: the tax amount (BT-117) is written with ${decimalsText} decimals, more than two.`,
      );
    }
    if (swedish && cat === 'S' && rate !== null && !SWEDISH_RATES.some((x) => decEquals(rate, x))) {
      rowIssues.add(
        'SE-R-006',
        at('rate'),
        `VAT breakdown row ${n}: a Swedish seller's standard VAT rate (BT-119) is 6, 12 or 25.`,
      );
    }
  });

  return [...head.items, ...lineIssues.items, ...rowIssues.items];
}
