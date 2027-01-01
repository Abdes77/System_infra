// What an invoice or a credit note amounts to and what stands against its figures (design part 15,
// D11, D14 and D16; Q15.63 and Q15.66). The draft's figures, the job and the posting give the same
// rows to the same function, so they agree; what else a posting refuses stands in `post.ts`. Pure:
// no database, no clock, no rights. The caller reads the rows and says which values it may not see.
import type { CountryPack } from '@erp/country-packs';
import {
  type CalcLine,
  type Calculation,
  calculateDocument,
  type LanguageMap,
  lineNet,
  TaxCalcError,
  type TaxCategory,
  toDecimalString,
} from '@erp/tax';
import { type AmountRow, amountSum, type CreditedRow, creditAmounts } from './amounts.ts';
import {
  needsVatCheck,
  type TaxContext,
  type TaxDoc,
  type TaxDocLine,
  type TaxEngine,
  type TaxRow,
} from './tax-engine.ts';
import { supplyOf } from './terms.ts';

/** The most lines a document may have. */
export const MAX_LINES = 1000;
const COUNTRY = /^[A-Z]{2}$/;
const REGIONS = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
/** Codes the list of regions names beside the countries: unions, zones and ones for tests. */
const NO_COUNTRY: ReadonlySet<string> = new Set(['EU', 'EZ', 'QO', 'UN', 'XA', 'XB', 'ZZ']);
/**
 * Whether `code` is a country of ISO 3166-1, in its form of today, or `XI`, which the tax rules know,
 * or `XK`. With them stand the codes ISO only keeps reserved for a part of a country: `AC`, `CP`,
 * `CQ`, `DG`, `EA`, `IC` and `TA`. Each names a place outside the VAT area of the EU, so goods sent
 * there are an export, and for the Canary Islands (`IC`) and Ceuta and Melilla (`EA`) their country
 * `ES` would be wrong. Any other pair of letters would count as a country outside the EU, and the
 * sale as an export without VAT: `EL`, which a Greek VAT number starts with but whose country is
 * `GR`.
 */
const isCountry = (code: string): boolean =>
  code === 'XI' ||
  (COUNTRY.test(code) &&
    !NO_COUNTRY.has(code) &&
    REGIONS.of(code) !== undefined &&
    new Intl.Locale(`und-${code}`).region === code);
/** What `tax_rate` of a line and `rate` of a tax row can hold: numeric(7,4), never below zero. */
const STORABLE_RATE = /^\d{1,3}(\.\d{1,4})?$/;

export interface InvoiceLine {
  id: string;
  position: number | null;
  quantity: number | null;
  /** minor units */
  unitPrice: number | null;
  currency: string | null;
  discountPercent: number | null;
  /** `null`: it would come from the product's kind and the caller may not see that. */
  supply: 'goods' | 'services' | null;
  /** Whose country taxes it when it is a service: `supplier` or `customer`; any text as stored. */
  place: string;
  taxCode: string | null;
  /** `hidden`: the caller may not see that value of the product; what it holds is not used. */
  product: {
    taxCode: string | null;
    kind: string | null;
    hidden: { taxCode: boolean; kind: boolean };
  } | null;
}

/** What a row says about its exemption: by language as computed, or the one text a row stored. */
export type ExemptionText = LanguageMap | string | null;

/** A tax row of the posted invoice: its amounts and what it said about the tax. */
export type InvoiceRow = CreditedRow &
  Pick<TaxRow, 'taxCode' | 'exemptionCode'> & { exemptionText: ExemptionText };

export interface CreditedInvoice {
  /** The posted lines, each with the code that was decided for it. */
  lines: readonly { taxCode: string; category: TaxCategory; rate: string }[];
  rows: readonly InvoiceRow[];
  /** The rows of all earlier credit notes of the invoice. */
  earlier: readonly CreditedRow[];
}

export interface InvoiceInput {
  kind: 'invoice' | 'credit_note';
  engine: TaxEngine;
  /** built for the tax point, `taxPointOf` */
  taxContext: TaxContext;
  entity: {
    country: string;
    baseCurrency: string;
    registrations: TaxDoc['seller']['registrations'];
    /** `YYYY-MM-DD` */
    today: string;
  };
  header: { currency: string | null; issueDate: string | null; deliveryDate: string | null };
  /** `hidden`: the value would come from the customer and the caller may not see it. */
  buyer: {
    country: string | null;
    vatNumber: string | null;
    hidden: { country: boolean; vatNumber: boolean };
  };
  vatValid: boolean | null;
  lines: readonly InvoiceLine[];
  /** what a credit note credits */
  credited?: CreditedInvoice;
}

export interface ComputedLine {
  id: string;
  net: number | null;
  category: TaxCategory | null;
  rate: string | null;
  taxCode: string | null;
  /** why the code was decided; `null` on a credit note, which repeats the invoice's tax */
  reason: string | null;
  issue?: string;
  /** What a person should confirm before posting; it stops nothing. Absent when there is nothing. */
  warnings?: string[];
}

/** The base amounts, or what is left of them, are set only on a credit note's row (`creditAmounts`). */
export type ComputedRow = Omit<TaxRow, 'exemptionText'> & {
  /** A stored text on a credit note's row: `exemptionTextOf` gives the one text of either form. */
  exemptionText: ExemptionText;
} & Pick<AmountRow, 'taxableBase' | 'taxBase' | 'taxableBaseLeft' | 'taxBaseLeft'>;

export interface ComputedInvoice {
  currency: string;
  taxPoint: string;
  lines: ComputedLine[];
  breakdown: ComputedRow[];
  netTotal: number | null;
  taxTotal: number | null;
  total: number | null;
  /** of a credit note: every row of the invoice is used up */
  complete?: boolean;
  issues: { path: string; code: string }[];
}

/** The day whose rates apply: the delivery date, else the issue date, else today. */
export function taxPointOf(
  header: Pick<InvoiceInput['header'], 'deliveryDate' | 'issueDate'>,
  today: string,
): string {
  return header.deliveryDate ?? header.issueDate ?? today;
}

/**
 * The language a document says its exemptions in: that of the seller's country pack for a buyer at
 * home or without a country, else English. `buyerCountry` is the one computed with, so the
 * customer's where the invoice names none.
 */
export function documentLanguage(
  pack: Pick<CountryPack, 'locale'>,
  entityCountry: string,
  buyerCountry: string | null,
): string {
  const home = !buyerCountry || buyerCountry === entityCountry;
  return (home ? pack.locale?.language : undefined) ?? 'en';
}

/**
 * The one text of a tax row's exemption, as a posted document stores it: in `language`
 * (`documentLanguage`), else in English, else in the first language there is. A text already stored
 * is repeated word for word.
 */
export function exemptionTextOf(text: ExemptionText, language: string): string | null {
  if (text === null || typeof text === 'string') return text;
  return text[language] ?? text.en ?? Object.values(text)[0] ?? null;
}

type Issue = ComputedInvoice['issues'][number];

/**
 * The buyer as the tax rules may see it, or what stands against using it. A hidden value is never
 * read: without this, `determineTax` would take the buyer for a consumer at home.
 */
function judgeBuyer(input: InvoiceInput): { buyer: TaxDoc['buyer'] } | { issue: Issue } {
  const { entity, buyer } = input;
  const issue = (path: string, code: string) => ({ issue: { path, code } });
  if (buyer.hidden.country) return issue('buyer_country', 'required');
  const country = buyer.country || null;
  // The seller's own needs no list: it has a pack, and a sale at home is no export.
  if (country !== null && country !== entity.country && !isCountry(country)) {
    return issue('buyer_country', 'invalid_country');
  }
  const hidden = buyer.hidden.vatNumber;
  if (hidden && country !== null && country !== entity.country) {
    return issue('buyer_vat_number', 'buyer_vat_required');
  }
  return {
    buyer: {
      country,
      region: null,
      postalCode: null,
      vatNumber: hidden ? null : buyer.vatNumber,
      vatValid: hidden ? null : input.vatValid,
    },
  };
}

/** A line with the code it asks for, or the issue of its own values. */
type Read = { id: string } & ({ line: TaxDocLine } | { issue: string });

const PLACES = ['supplier', 'customer'] as const;

/**
 * Whose country taxes the line; undefined for a word nobody knows (a tenant may add an option to the
 * product's field). Goods are taxed as goods whatever stands there, and a credit note repeats the tax
 * of its invoice.
 */
const placeOf = (
  line: InvoiceLine,
  kind: InvoiceInput['kind'],
): TaxDocLine['servicePlace'] | undefined =>
  kind === 'credit_note' || line.supply !== 'services'
    ? 'supplier'
    : PLACES.find((one) => one === line.place);

function readLine(line: InvoiceLine, currency: string, kind: InvoiceInput['kind']): Read {
  const { id, quantity, unitPrice, product } = line;
  const refuse = (issue: string) => ({ id, issue });
  if (quantity === null || unitPrice === null) return refuse('required');
  if (quantity === 0) return refuse('quantity_zero');
  if (line.currency !== null && line.currency !== currency) return refuse('currency_mix');
  // A credit note repeats the invoice's tax, so today's product kind says nothing about it.
  if (kind === 'invoice' && product !== null && !product.hidden.kind) {
    const supply = supplyOf(product.kind);
    if (supply !== null && line.supply !== null && supply !== line.supply) {
      return refuse('supply_mismatch');
    }
  }
  if (line.taxCode === null && product?.hidden.taxCode === true) return refuse('tax_code_required');
  // Goods and services are taxed differently, so a hidden kind is not read as either.
  if (kind === 'invoice' && line.supply === null) return refuse('supply_required');
  const servicePlace = placeOf(line, kind);
  if (servicePlace === undefined) return refuse('service_place_invalid');
  const sound: TaxDocLine = {
    lineId: id,
    taxCode: line.taxCode ?? product?.taxCode ?? null,
    quantity,
    unitPrice,
    discountPercent: line.discountPercent,
    // Only a credit note comes here without one, and its tax is that of the invoice.
    supply: line.supply ?? 'services',
    servicePlace,
    taxClass: null,
  };
  const unfit = netIssue(sound);
  return unfit === null ? { id, line: sound } : refuse(unfit);
}

/** Why the net of a line cannot be computed, else `null`. */
function netIssue(line: TaxDocLine): string | null {
  try {
    lineNet(line);
    return null;
  } catch (error) {
    if (!(error instanceof TaxCalcError)) throw error;
    return error.code;
  }
}

/** By position (none last), then id. */
export function inOrder<T extends Pick<InvoiceLine, 'id' | 'position'>>(lines: readonly T[]): T[] {
  const place = (line: T) => line.position ?? Number.MAX_VALUE;
  return [...lines].sort((a, b) => place(a) - place(b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const currencyOf = (input: InvoiceInput): string =>
  input.header.currency ?? input.entity.baseCurrency;

function taxDoc(input: InvoiceInput, buyer: TaxDoc['buyer'], lines: TaxDocLine[]): TaxDoc {
  const { entity, header } = input;
  return {
    taxPoint: taxPointOf(header, entity.today),
    seller: { country: entity.country, registrations: entity.registrations },
    buyer,
    lines,
  };
}

/** What was decided for the lines without an issue, and the document's amounts. */
interface Decided {
  lines: Map<string, Pick<ComputedLine, 'category' | 'rate' | 'taxCode' | 'reason' | 'warnings'>>;
  /** issues by line id */
  refused: Map<string, string>;
  /** issues of the header, and of a credit as a whole: always said */
  issues: Issue[];
  /** issues of the amounts: said only when no line has one */
  totals: Issue[];
  amounts?: Pick<ComputedInvoice, 'breakdown' | 'netTotal' | 'taxTotal' | 'total' | 'complete'>;
}

const nothing = (): Decided => ({
  lines: new Map(),
  refused: new Map(),
  issues: [],
  totals: [],
});

async function decideInvoice(input: InvoiceInput, lines: TaxDocLine[]): Promise<Decided> {
  const answer = nothing();
  const judged = judgeBuyer(input);
  const known = 'buyer' in judged;
  if (!known) answer.issues.push(judged.issue);
  if (lines.length === 0) return answer;
  const buyer: TaxDoc['buyer'] = known
    ? judged.buyer
    : { country: null, region: null, postalCode: null, vatNumber: null, vatValid: null };
  const ask = (rest: TaxDocLine[]) =>
    input.engine.compute(input.taxContext, taxDoc(input, buyer, rest), { quote: true });

  let result = await ask(lines);
  if (!known) {
    // Without the buyer only what is the same for every buyer is said of a line.
    const found = !result.ok && 'issues' in result ? result.issues : [];
    for (const { lineId, code } of found) {
      if (lineId !== null && code === 'unknown_tax_code') answer.refused.set(lineId, code);
    }
    return answer;
  }
  if (!result.ok && 'issues' in result) {
    for (const { lineId, code } of result.issues) {
      if (lineId !== null) answer.refused.set(lineId, code);
    }
    // The lines that stand keep their tax: ask again without the others.
    const rest = lines.filter((line) => !answer.refused.has(line.lineId));
    if (rest.length > 0 && rest.length < lines.length) result = await ask(rest);
  }
  if (!result.ok) {
    if ('waiting' in result) answer.totals.push({ path: 'total', code: 'tax_waiting' });
    else {
      for (const { lineId, code } of result.issues) {
        if (lineId === null) answer.totals.push({ path: 'total', code });
        else answer.refused.set(lineId, code);
      }
    }
    return answer;
  }
  for (const { lineId, category, rate, taxCode, reason, warnings } of result.lines) {
    // An engine other than ours may answer any rate, and the table would refuse the whole write
    // without a word a person can use.
    if (!STORABLE_RATE.test(rate)) {
      answer.refused.set(lineId, 'out_of_range');
      continue;
    }
    const warned = warnings === undefined ? {} : { warnings: [...warnings] };
    answer.lines.set(lineId, { category, rate, taxCode, reason, ...warned });
  }
  const { rows, netTotal, taxTotal, total } = result;
  answer.amounts = { breakdown: rows, netTotal, taxTotal, total };
  if (input.kind === 'invoice' && total < 0) {
    answer.totals.push({ path: 'total', code: 'total_negative' });
  }
  return answer;
}

/** A rate written as `calculateDocument` writes it: a stored one may carry trailing zeros. */
const plain = <T extends { rate: string }>(row: T): T => ({
  ...row,
  rate: toDecimalString(Number(row.rate), 4) ?? row.rate,
});

function decideCredit(input: InvoiceInput, lines: TaxDocLine[]): Decided {
  const answer = nothing();
  const { credited } = input;
  if (credited === undefined) {
    answer.issues.push({ path: 'credits', code: 'required' });
    return answer;
  }
  const posted = credited.lines.map(plain);
  const calcLines: CalcLine[] = [];
  const ids: string[] = [];
  for (const line of lines) {
    const code = line.taxCode ?? input.taxContext.defaultCode;
    const tax = posted.find((other) => other.taxCode === code);
    if (tax === undefined) {
      answer.refused.set(line.lineId, 'unknown_tax_code');
      continue;
    }
    const { category, rate, taxCode } = tax;
    answer.lines.set(line.lineId, { category, rate, taxCode, reason: null });
    const { quantity, unitPrice, discountPercent } = line;
    calcLines.push({ quantity, unitPrice, discountPercent, category, rate });
    ids.push(line.lineId);
  }
  if (calcLines.length === 0) return answer;

  let calc: Calculation;
  try {
    calc = calculateDocument(calcLines);
  } catch (error) {
    if (!(error instanceof TaxCalcError)) throw error;
    answer.totals.push({ path: 'total', code: error.code });
    return answer;
  }
  const original = credited.rows.map(plain);
  const amounts = creditAmounts({
    original,
    earlier: credited.earlier.map(plain),
    credit: calc.breakdown,
  });
  if (!amounts.ok) {
    for (const issue of amounts.issues) {
      // No category and rate: it is about the credit as a whole, so it stands at the header.
      if (issue.category === null) {
        answer.issues.push({ path: 'total', code: issue.code });
        continue;
      }
      for (const id of ids) {
        const line = answer.lines.get(id);
        if (line?.category === issue.category && line.rate === issue.rate) {
          answer.refused.set(id, issue.code);
        }
      }
    }
    return answer;
  }
  const breakdown = amounts.rows.map((row): ComputedRow => {
    const from = original.find((o) => o.category === row.category && o.rate === row.rate);
    const { taxCode, exemptionCode, exemptionText } = from as InvoiceRow;
    return {
      ...row,
      category: row.category as TaxCategory,
      taxCode,
      exemptionCode,
      // A stored text is repeated word for word: spread, it would fall into its letters.
      exemptionText:
        exemptionText === null || typeof exemptionText === 'string'
          ? exemptionText
          : { ...exemptionText },
    };
  });
  // Exact: two large rows beside a discount pass the safe range on the way to a sum that is in it.
  try {
    const netTotal = amountSum(breakdown.map((row) => row.taxable));
    const taxTotal = amountSum(breakdown.map((row) => row.tax));
    const total = amountSum([netTotal, taxTotal]);
    answer.amounts = { breakdown, netTotal, taxTotal, total, complete: amounts.complete };
  } catch (error) {
    if (!(error instanceof RangeError)) throw error;
    answer.totals.push({ path: 'total', code: 'out_of_range' });
  }
  return answer;
}

/**
 * Computes a document from rows already read. Every issue comes back together: those of the header
 * (with a credit that is too high or not positive as a whole), then one per line in line order, or
 * else those of the amounts (amounts of only some lines say nothing about the document). With an
 * issue on a line, or without a buyer the rules may use, there are no totals.
 */
export async function computeInvoice(input: InvoiceInput): Promise<ComputedInvoice> {
  const currency = currencyOf(input);
  const empty = {
    currency,
    taxPoint: taxPointOf(input.header, input.entity.today),
    breakdown: [],
    netTotal: null,
    taxTotal: null,
    total: null,
  };
  if (input.lines.length > MAX_LINES) {
    return { ...empty, lines: [], issues: [{ path: 'lines', code: 'too_many_lines' }] };
  }
  const read = inOrder(input.lines).map((line) => readLine(line, currency, input.kind));
  const sound = read.flatMap((r) => ('line' in r ? [r.line] : []));
  const decided =
    input.kind === 'credit_note' ? decideCredit(input, sound) : await decideInvoice(input, sound);

  const lineIssues: Issue[] = [];
  const lines = read.map((r): ComputedLine => {
    const issue = 'issue' in r ? r.issue : decided.refused.get(r.id);
    if (issue !== undefined || !('line' in r)) {
      lineIssues.push({ path: `lines.${r.id}`, code: issue as string });
      const none = { net: null, category: null, rate: null, taxCode: null, reason: null };
      return { id: r.id, ...none, issue: issue as string };
    }
    const tax = decided.lines.get(r.id);
    return {
      id: r.id,
      net: lineNet(r.line),
      category: tax?.category ?? null,
      rate: tax?.rate ?? null,
      taxCode: tax?.taxCode ?? null,
      reason: tax?.reason ?? null,
      ...(tax?.warnings === undefined ? {} : { warnings: tax.warnings }),
    };
  });

  const header = [...decided.issues];
  if (read.length === 0) header.push({ path: 'lines', code: 'no_lines' });
  return {
    ...empty,
    ...(lineIssues.length === 0 ? decided.amounts : undefined),
    lines,
    issues: [...header, ...lineIssues, ...(lineIssues.length === 0 ? decided.totals : [])],
  };
}

/** Whether `vatValid` must be asked for before `computeInvoice`; never for a credit note. */
export function vatQuestion(input: InvoiceInput): boolean {
  if (input.kind === 'credit_note' || input.lines.length > MAX_LINES) return false;
  const judged = judgeBuyer(input);
  if (!('buyer' in judged)) return false;
  const currency = currencyOf(input);
  const lines = input.lines
    .map((line) => readLine(line, currency, input.kind))
    .flatMap((r) => ('line' in r ? [r.line] : []));
  // A hidden number is no number here, so nothing is asked about it.
  return needsVatCheck(input.taxContext, taxDoc(input, judged.buyer, lines));
}
