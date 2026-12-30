// Whether one line of a platform's monthly invoice fits what we counted and what we booked (Q41.1262, TADM
// contract section 6, point 30, and section 7). Pure: the caller reads the figures, stores the verdict and
// puts the task. A line has three parts that are never added up here: media, which is the customer's
// spending; the country fee of some platforms; tax. Fee and tax are our cost. Only media is compared with
// what was counted, so that neither a fee nor tax can cover a difference. Whatever is not known counts as a
// difference. Sums run in BigInt; an amount that is no safe whole number throws.
//
// Three comparisons, each at 1 %, and none of them widens another: media with what was counted, the ledger
// with what was counted, and media with the ledger. Without the third, an invoice 1 % above the figures and
// a ledger 1 % below them would fit, and we would pay 2 % more than the customer was booked.
import { abs, big, max, min, num } from './deposit-amount.ts';

/** Amounts are whole minor units of the line's currency; `counted` and `ledger` name their own. */
export interface InvoiceInput {
  /** What the figures of the platform say was spent, without fee and tax. `complete`: every day of the month is settled. */
  counted: { minor: number; currency: string; complete: boolean } | null;
  /** `invoicedMinor`: before tax, with the fee. `surchargeMinor`: the fee the invoice names; null: it names none. */
  line: {
    invoicedMinor: number;
    surchargeMinor: number | null;
    taxMinor: number;
    currency: string;
  };
  /** From spending by country and the dated rates; null: not known. Without places that have a fee: 0 and 0. */
  expected: { lowMinor: number; highMinor: number } | null;
  /** What the customer's ledger has booked for the month; null: not known. */
  ledger: { minor: number; currency: string } | null;
  /** Tax in basis points of the invoiced amount, of the account's last accepted line; null: none was accepted yet. */
  knownTaxBp: number | null;
}

export type InvoiceWhy =
  | 'currency'
  | 'not_counted'
  | 'incomplete'
  | 'more'
  | 'less'
  | 'surcharge_unexpected'
  | 'surcharge_unknown'
  | 'surcharge_unsure'
  | 'ledger'
  | 'not_booked'
  | 'tax_unusual';

export interface InvoiceVerdict {
  /** `why` is empty. */
  ok: boolean;
  /** Every difference that was found, each once. */
  why: InvoiceWhy[];
  /**
   * The line without the fee: the one the invoice names, else the one amount that was expected. Null
   * while the fee is not known for certain.
   */
  mediaMinor: number | null;
  /**
   * Invoiced less counted: the largest difference that the fee leaves open. Null while it cannot be
   * told: nothing to compare with, an amount in another currency, a fee of which nothing is known.
   */
  unexplainedMinor: number | null;
  /** Fee and tax; the tax alone while `mediaMinor` is null. */
  ourCostMinor: number;
}

/** An amount or a rate that is never below 0. */
function from0(amount: number): bigint {
  const value = big(amount);
  if (value < 0n) throw new RangeError('this amount cannot be below 0');
  return value;
}

/** 1 % of an amount, rounded down; 0 of nothing and of less than nothing. */
const percentOf = (amount: bigint) => max(0n, amount) / 100n;

/**
 * Whether media and what was counted lie more than 1 % apart: 1 % of the smaller of the two, so that no
 * line fits here that the rule of `funds.compare` (1 % of the invoice) or 1 % of our own count calls wrong.
 */
const apart = (media: bigint, counted: bigint) =>
  abs(media - counted) > percentOf(min(media, counted));

/**
 * The rate of the accepted line, give or take 1 % of the invoiced amount. Tax is a whole number of units, so
 * less than one unit is no other rate: of 0.03 the tax may be 0.01.
 */
function taxFits(tax: bigint, invoiced: bigint, knownBp: bigint | null): boolean {
  if (knownBp === null) return tax === 0n;
  // Both sides times 10,000, so that nothing is rounded.
  return abs(tax * 10_000n - knownBp * invoiced) <= max(invoiced * 100n, 9_999n);
}

/**
 * Judges one line. `ok` only when all figures are there, complete and in one currency, and media, fee,
 * ledger and tax each fit by themselves.
 */
export function judgeInvoice(input: InvoiceInput): InvoiceVerdict {
  const { counted, line, ledger } = input;
  // All of them first, so that a wrong amount throws also where it would not be looked at.
  const invoiced = from0(line.invoicedMinor);
  const named = line.surchargeMinor === null ? null : from0(line.surchargeMinor);
  const tax = from0(line.taxMinor);
  const knownBp = input.knownTaxBp === null ? null : from0(input.knownTaxBp);
  const expected = input.expected && {
    low: from0(input.expected.lowMinor),
    high: from0(input.expected.highMinor),
  };
  const spent = counted && big(counted.minor);
  const booked = ledger && big(ledger.minor);
  if (named !== null && named > invoiced) {
    throw new RangeError('the fee is a part of what was invoiced');
  }
  if (expected && expected.low > expected.high) {
    throw new RangeError('the lowest fee expected is above the highest');
  }

  const found = new Set<InvoiceWhy>();
  const lineCompares = counted !== null && counted.currency === line.currency;
  if ([counted, ledger].some((one) => one !== null && one.currency !== line.currency)) {
    found.add('currency');
  }
  if (counted === null) found.add('not_counted');
  else if (!counted.complete) found.add('incomplete');

  // Media. A fee that is named is exact; else it may be anything that was expected. With the lowest fee
  // the most of the line is media, with the highest the least. When nothing is known of the fee, the most
  // is the line without one, and the least cannot be told.
  const fee = named === null ? expected : { low: named, high: named };
  const mediaMost = invoiced - (fee?.low ?? 0n);
  const mediaLeast = fee && invoiced - fee.high;
  let unexplained: bigint | null = null;
  let open = fee === null || fee.low !== fee.high;
  if (spent !== null && lineCompares) {
    // More only when even the highest fee leaves too much, less only when even the lowest leaves too little.
    if (mediaLeast !== null && mediaLeast > spent && apart(mediaLeast, spent)) found.add('more');
    if (mediaMost < spent && apart(mediaMost, spent)) found.add('less');
    if (mediaLeast !== null) {
      const [least, most] = [mediaLeast - spent, mediaMost - spent];
      // As far one way as the other: what we may have paid too much.
      unexplained = abs(least) > abs(most) ? least : most;
      // What fits lies in one piece around what was counted: two ends that fit leave nothing open between them.
      open = least !== most && (apart(mediaLeast, spent) || apart(mediaMost, spent));
    }
  }

  // The ledger, against the figures and against the line.
  let ledgerDiffers = false;
  if (booked !== null && spent !== null && counted?.currency === ledger?.currency) {
    if (abs(booked - spent) > percentOf(spent)) ledgerDiffers = true;
    else if (lineCompares && mediaLeast !== null && !found.has('more') && !found.has('less')) {
      // Invoice and ledger each fit the figures, one above and one below them. What we are asked to pay
      // and what the customer was booked are compared by the rule of `funds.compare`: 1 % of the invoice's
      // media. With a ledger that equals the figures this never says more than `more` and `less` do.
      const paidMore = (media: bigint) => media - booked > percentOf(media);
      const bookedMore = (media: bigint) => booked - media > percentOf(media);
      if (paidMore(mediaLeast) || bookedMore(mediaMost)) ledgerDiffers = true;
      // Only some fee of the range sets the two apart: the fee has to be named before the line can fit.
      else if (paidMore(mediaMost) || bookedMore(mediaLeast)) open = true;
    }
  }

  // The fee by itself: no tolerance, because it is not the customer's and nobody else looks at it.
  if (named !== null) {
    if (expected === null) found.add('surcharge_unknown');
    else if (named < expected.low || named > expected.high) found.add('surcharge_unexpected');
  } else if (open) {
    found.add('surcharge_unsure');
  }

  if (booked === null) found.add('not_booked');
  else if (ledgerDiffers) found.add('ledger');
  if (!taxFits(tax, invoiced, knownBp)) found.add('tax_unusual');

  // An expected fee that is more than the whole line is certainly not in it.
  const certain = fee && fee.low === fee.high && fee.low <= invoiced ? fee.low : null;
  return {
    ok: found.size === 0,
    why: [...found],
    mediaMinor: certain === null ? null : num(invoiced - certain),
    unexplainedMinor: unexplained === null || found.has('currency') ? null : num(unexplained),
    ourCostMinor: num((certain ?? 0n) + tax),
  };
}
