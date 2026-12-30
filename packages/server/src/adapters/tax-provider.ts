// Tax-provider adapter contract (design part 15, "Country packs re-cut", R4): the one place that knows
// where US sales tax comes from. Stripe Tax is the first driver and a fake serves local work and tests
// (`tax-provider-fake.ts`, `tax-provider-stripe.ts`); both implement `TaxProvider` and run the input
// checks below before they do anything. `taxProviderChoice` is the pure rule that picks a driver from
// the environment (as `fxAdapter` does in `fx.ts`): `TAX_PROVIDER` is `stripe` or `fake`; unset is
// fail-safe, `fake` only when APP_ENV is a local environment (development, test), `stripe` otherwise.
//
// The adapter never sees tenant data: it receives the tenant's connected Stripe account id (`acct_...`,
// sent in the `Stripe-Account` header) and figures, never a tenant id, and it logs neither. Amounts are
// integers in minor units; `rate` is a decimal percent text such as "7.25".
//
// A check's detail starts with the stable word `bad_input`, names the field and the rule, and never
// holds the value: an address, a key or an id never goes into a detail.
import { roundHalfAway } from '@erp/money';

export type TaxProviderFailure = {
  ok: false;
  kind: 'unavailable' | 'invalid_address' | 'not_registered' | 'rejected';
  detail: string;
};

export interface TaxCalcRequest {
  currency: string;
  taxDate: string;
  customer: {
    line1: string;
    city: string;
    region: string;
    postalCode: string;
    country: string;
    exempt: boolean;
  };
  lines: { reference: string; amount: number; quantity: string; taxCode: string }[];
}

export type TaxBreakdownEntry = {
  level: 'country' | 'state' | 'county' | 'city' | 'district';
  country: string;
  region: string | null;
  name: string;
  code: string | null;
  rate: string;
  taxable: number;
  tax: number;
  reason: string | null;
};

export type TaxCalcLine = { reference: string; tax: number; breakdown: TaxBreakdownEntry[] };

export type TaxCalcAnswer =
  | {
      ok: true;
      calculationId: string;
      expiresAt: string;
      totalTax: number;
      lines: TaxCalcLine[];
    }
  | TaxProviderFailure;

export type TaxTransactionAnswer = { ok: true; transactionId: string } | TaxProviderFailure;

export interface TaxRecordRequest {
  calculationId: string;
  reference: string;
  /**
   * The day the document was posted (`YYYY-MM-DD`, in the seller's time zone): the reporting period
   * the tax belongs to at the provider, however late it is told. A provider's own rule may refuse a
   * day (before the tax date, or after now); then it is recorded without one, in the period of the
   * call. A day never stops a recording, so one that is no day is as good as none.
   */
  postedOn?: string;
}

export interface TaxProvider {
  provider: 'stripe_tax' | 'fake';
  calculate(account: string, req: TaxCalcRequest): Promise<TaxCalcAnswer>;
  recordTransaction(
    account: string,
    r: TaxRecordRequest,
  ): Promise<{ ok: true; transactionId: string } | TaxProviderFailure>;
  /** Takes no day: Stripe's reversal has no parameter for it and always counts from the call. */
  reverseTransaction(
    account: string,
    r: {
      transactionId: string;
      reference: string;
      lines?: { reference: string; amount: number }[];
    },
  ): Promise<{ ok: true; transactionId: string } | TaxProviderFailure>;
}

/** Stripe Tax's limit of line items per calculation. */
export const TAX_MAX_LINES = 100;

const ACCOUNT = /^acct_[A-Za-z0-9]{8,64}$/;
const CURRENCY = /^[A-Z]{3}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const COUNTRY = /^[A-Z]{2}$/;
const REGION = /^[A-Z0-9]{1,3}$/;
const POSTAL = /^[A-Za-z0-9 -]{1,20}$/;
const REFERENCE = /^[A-Za-z0-9._:-]{1,200}$/;
const QUANTITY = /^(0|[1-9][0-9]{0,11})(\.[0-9]{1,6})?$/;
const TAX_CODE = /^txcd_[0-9]{8}$/;
const PROVIDER_ID = /^[A-Za-z0-9_]{1,255}$/;
const MAX_TEXT = 200;

function bad(detail: string): TaxProviderFailure {
  return { ok: false, kind: 'rejected', detail: `bad_input: ${detail}` };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function matches(value: unknown, re: RegExp): boolean {
  return typeof value === 'string' && re.test(value);
}

function isRealDate(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const m = DATE.exec(value);
  if (!m) return false;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const d = new Date(Date.UTC(year, month - 1, day));
  return d.getUTCFullYear() === year && d.getUTCMonth() === month - 1 && d.getUTCDate() === day;
}

/** The day a recording asks for, or null when it names none that can be one. */
export function taxPostedOn({ postedOn }: TaxRecordRequest): string | null {
  return typeof postedOn === 'string' && isRealDate(postedOn) ? postedOn : null;
}

/** `null` when `account` is a connected Stripe account id, else a `rejected` failure. */
export function taxAccountProblem(account: unknown): TaxProviderFailure | null {
  return matches(account, ACCOUNT)
    ? null
    : bad('account must be acct_ followed by 8 to 64 letters or digits');
}

/** `null` when the calculation request is good, else the first problem found. */
export function taxRequestProblem(req: unknown): TaxProviderFailure | null {
  if (!isRecord(req)) return bad('request must be an object');
  if (!matches(req.currency, CURRENCY)) return bad('currency must be 3 upper-case letters');
  if (!isRealDate(req.taxDate)) return bad('taxDate must be a real date as YYYY-MM-DD');
  const customer = req.customer;
  if (!isRecord(customer)) return bad('customer must be an object');
  if (!matches(customer.country, COUNTRY))
    return bad('customer.country must be 2 upper-case letters');
  if (!matches(customer.region, REGION)) {
    return bad('customer.region must be 1 to 3 upper-case letters or digits');
  }
  if (!matches(customer.postalCode, POSTAL)) {
    return bad('customer.postalCode must be 1 to 20 letters, digits, spaces or hyphens');
  }
  for (const field of ['line1', 'city'] as const) {
    const text = customer[field];
    if (typeof text !== 'string' || text.length > MAX_TEXT) {
      return bad(`customer.${field} must be text of at most ${MAX_TEXT} characters`);
    }
  }
  if (typeof customer.exempt !== 'boolean') return bad('customer.exempt must be true or false');
  const lines = req.lines;
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > TAX_MAX_LINES) {
    return bad(`lines must hold 1 to ${TAX_MAX_LINES} entries`);
  }
  const seen = new Set<string>();
  for (const line of lines as unknown[]) {
    if (!isRecord(line)) return bad('each line must be an object');
    if (!matches(line.reference, REFERENCE)) {
      return bad('line reference must be 1 to 200 letters, digits or . _ : -');
    }
    if (seen.has(line.reference as string))
      return bad('line reference must be unique in the request');
    seen.add(line.reference as string);
    if (!Number.isSafeInteger(line.amount) || (line.amount as number) < 0) {
      return bad('line amount must be a whole number of minor units, 0 or more');
    }
    if (!matches(line.quantity, QUANTITY) || !/[1-9]/.test(line.quantity as string)) {
      return bad('line quantity must be a decimal text above 0 with up to 6 decimals');
    }
    if (!matches(line.taxCode, TAX_CODE)) return bad('line taxCode must be txcd_ and 8 digits');
  }
  return null;
}

/** `null` when the record request is good, else a `rejected` failure. */
export function taxRecordProblem(r: unknown): TaxProviderFailure | null {
  if (!isRecord(r)) return bad('request must be an object');
  if (!matches(r.calculationId, PROVIDER_ID)) {
    return bad('calculationId must be 1 to 255 letters, digits or _');
  }
  if (!matches(r.reference, REFERENCE)) {
    return bad('reference must be 1 to 200 letters, digits or . _ : -');
  }
  return null;
}

/** `null` when the reversal request is good, else a `rejected` failure. */
export function taxReverseProblem(r: unknown): TaxProviderFailure | null {
  if (!isRecord(r)) return bad('request must be an object');
  if (!matches(r.transactionId, PROVIDER_ID)) {
    return bad('transactionId must be 1 to 255 letters, digits or _');
  }
  if (!matches(r.reference, REFERENCE)) {
    return bad('reference must be 1 to 200 letters, digits or . _ : -');
  }
  if (r.lines === undefined) return null;
  const lines = r.lines;
  if (!Array.isArray(lines) || lines.length < 1 || lines.length > TAX_MAX_LINES) {
    return bad(`lines must hold 1 to ${TAX_MAX_LINES} entries`);
  }
  const seen = new Set<string>();
  for (const line of lines as unknown[]) {
    if (!isRecord(line)) return bad('each line must be an object');
    if (!matches(line.reference, REFERENCE)) {
      return bad('line reference must be 1 to 200 letters, digits or . _ : -');
    }
    if (seen.has(line.reference as string))
      return bad('line reference must be unique in the request');
    seen.add(line.reference as string);
    if (!Number.isSafeInteger(line.amount) || (line.amount as number) <= 0) {
      return bad('line amount must be a whole number of minor units above 0');
    }
  }
  return null;
}

/**
 * The tax of a partial reversal of `amount` out of a line of `lineAmount` that carried `lineTax`:
 * `lineTax × amount ÷ lineAmount`, an exact half rounded away from zero, on BigInt. Both drivers use
 * it, so a partial reversal reverses the same tax on both.
 */
export function reversedLineTax(lineTax: number, amount: number, lineAmount: number): number {
  if (
    !Number.isSafeInteger(lineTax) ||
    !Number.isSafeInteger(amount) ||
    !Number.isSafeInteger(lineAmount)
  ) {
    throw new RangeError('tax: reversal figures must be safe integers');
  }
  if (lineAmount <= 0) throw new RangeError('tax: the line amount must be above 0');
  if (amount <= 0 || amount > lineAmount) {
    throw new RangeError('tax: the reversed amount must be above 0 and at most the line amount');
  }
  return Number(roundHalfAway(BigInt(lineTax) * BigInt(amount), BigInt(lineAmount)));
}

const RATE = /^([0-9]{1,3})(?:\.([0-9]{1,6}))?$/;

/**
 * A percent text of at most 100 without leading zeros and without trailing fractional zeros
 * ("06.50" gives "6.5", "0.0" gives "0"); `null` when `text` is not such a percent.
 */
export function normalizeTaxRate(text: string): string | null {
  if (typeof text !== 'string') return null;
  const m = RATE.exec(text);
  if (!m) return null;
  const whole = String(Number(m[1]));
  const fraction = (m[2] ?? '').replace(/0+$/, '');
  if (Number(whole) > 100 || (whole === '100' && fraction !== '')) return null;
  return fraction === '' ? whole : `${whole}.${fraction}`;
}

const LOCAL_ENVS = new Set(['development', 'test']);

/**
 * The driver TAX_PROVIDER chooses. Unset or empty is fail-safe: `fake` only when APP_ENV is a local
 * environment (development, test), `stripe` everywhere else, so a hosted deployment never invents
 * tax. Any other value throws. The start-up check and the refusal of `fake` in production are
 * `assertTaxProviderConfig` (T15PS05).
 */
export function taxProviderChoice(
  env: Record<string, string | undefined> = process.env,
): 'stripe' | 'fake' {
  const raw = (env.TAX_PROVIDER ?? '').trim();
  if (raw === '') {
    return LOCAL_ENVS.has((env.APP_ENV ?? '').trim().toLowerCase()) ? 'fake' : 'stripe';
  }
  if (raw === 'stripe' || raw === 'fake') return raw;
  throw new Error('tax: TAX_PROVIDER must be stripe or fake');
}
