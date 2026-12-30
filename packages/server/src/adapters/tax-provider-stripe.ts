// The Stripe Tax driver of the tax-provider adapter (design part 15, "Country packs re-cut", R4 and
// R5): a calculation for the tenant's connected account, and the transaction that records a posted
// invoice's calculation or reverses it for a credit note, through the outgoing-call gate only.
//
// The installed `stripe` package is not used here: its HTTP client would bypass the gate (R4). Its
// types (`stripe/esm/resources/Tax/Calculations.d.ts`, `Transactions.d.ts` and
// `TransactionLineItems.d.ts`, API version 2026-11-18.endive) are the reference of the form bodies
// and of the answers read below, and type the recorded answers of the tests.
//
// A transaction call carries `Idempotency-Key: erp-tax-record-<reference>` or
// `erp-tax-reverse-<reference>`, so a retry after a crash gets Stripe's first answer again and never
// records twice; the same key with other parameters is `rejected` (`reference_reused`), as on the fake.
//
// A recording with a day (`postedOn`) goes out with `posted_at` first, under a key of its own
// (`erp-tax-dated-<reference>`). Stripe takes a time only between the tax date and now; when it
// refuses the request (400), it is sent again without the day, under the plain key: recorded in the
// period of the call rather than not at all. Two keys, because one key with other parameters is
// refused; and never two transactions, because a reference is unique at Stripe.
//
// The platform's secret key reaches the gate only as the secret `stripe_tax_key` (the request names
// `{{secret:stripe_tax_key}}`), the connected account goes only into the `Stripe-Account` header and
// the buyer's address only into the form body. Every failure `detail` is a stable word, at most
// followed by ` (<error.type>/<error.code>)` when Stripe sent both as short `[a-z_]` words: never
// Stripe's message (it can quote the address), the key, the account or an address. Nothing is
// written to the console.
//
// Whether a US invoice posts, waits as a draft or fails depends on the mapping (R5): `unavailable`
// (retry later) for a missing key or one with a space or control character (`key_invalid`), 401, 429, 5xx, a gate error, a body that is not JSON or a list
// that does not end; `invalid_address` and `not_registered` from Stripe's own answers; `rejected`
// for any other 4xx and for JSON that does not read as a calculation (an amount that is no safe
// integer, a negative tax, or sums that do not agree exactly, computed on BigInt).
//
// Stripe's amounts do not have our decimals in every currency: what the callers give and get is in our
// minor units, what is posted and read is in Stripe's, and every amount crosses through
// the table of `stripe-decimals.ts`. This driver never rounds one: a tax of 7.25 HUF cannot be kept in
// whole forints and is `rejected` (`amount_not_exact`), as is an amount too large to convert
// (`amount_out_of_range`) or in a currency the table marks as not known at
// Stripe (`amount_currency_unknown`). Rounding would let an invoice differ from the transaction Stripe
// records from the same calculation, and lines rounded one by one from their rounded total (three
// lines of 3.40 ISK are 9 by line and 10 in total).
import { EgressError, type EgressPolicy } from '@erp/egress';
import { egress } from './egress.ts';
import { fromStripe, StripeCurrencyError, toStripe } from './stripe-decimals.ts';
import {
  normalizeTaxRate,
  reversedLineTax,
  type TaxBreakdownEntry,
  type TaxCalcAnswer,
  type TaxCalcLine,
  type TaxCalcRequest,
  type TaxProvider,
  type TaxProviderFailure,
  type TaxRecordRequest,
  type TaxTransactionAnswer,
  taxAccountProblem,
  taxPostedOn,
  taxRecordProblem,
  taxRequestProblem,
  taxReverseProblem,
} from './tax-provider.ts';

export interface StripeTaxOptions {
  /** The platform's Stripe secret key; empty answers every call `unavailable` (`key_missing`). */
  apiKey: string;
}

export const STRIPE_TAX_HOST = 'api.stripe.com';
/** The API version of the installed stripe 23.2.0 (`ApiVersion` of `stripe/esm/apiVersion.js`). */
export const STRIPE_TAX_API_VERSION = '2026-11-18.endive';
export const STRIPE_TAX_TIMEOUT_MS = 10_000;

const BASE = `https://${STRIPE_TAX_HOST}/v1/tax/calculations`;
const TRANSACTIONS = `https://${STRIPE_TAX_HOST}/v1/tax/transactions`;
/** The prefixes of the `Idempotency-Key` of a record and of a reversal, before our reference. */
export const STRIPE_TAX_RECORD_KEY_PREFIX = 'erp-tax-record-';
/** The prefix of a recording that names its day. */
export const STRIPE_TAX_DATED_KEY_PREFIX = 'erp-tax-dated-';
export const STRIPE_TAX_REVERSE_KEY_PREFIX = 'erp-tax-reverse-';
const POLICY: EgressPolicy = {
  hosts: [STRIPE_TAX_HOST],
  ports: [443],
  maxRedirects: 0,
  timeoutMs: STRIPE_TAX_TIMEOUT_MS,
};
const KEY_SECRET = 'stripe_tax_key';
/** Stripe's product tax code of nontaxable goods: such a line never makes `not_registered`. */
const NONTAXABLE = 'txcd_00000000';
/** Lists read per calculation, the first one in the calculation included; pages per transaction. */
const MAX_PAGES = 10;
const PAGE_LIMIT = 100;
const WHOLE_QUANTITY = /^[1-9][0-9]*$/;
const WORD = /^[a-z_]{1,64}$/;
const STRIPE_ID = /^[A-Za-z0-9_]{1,255}$/;
const TRANSACTION_ID = /^tax_[A-Za-z0-9_]+$/;
const STRIPE_CURRENCY = /^[a-z]{3}$/;
const LEVELS: ReadonlySet<string> = new Set(['country', 'state', 'county', 'city', 'district']);
/**
 * A key the driver sends: visible ASCII only, no space, CR, LF or other control character, so the
 * `Authorization` header can never be split or extended by the key (Stripe's keys are `sk_`/`rk_`
 * and letters, digits and `_`).
 */
const KEY_TEXT = /^[\x21-\x7e]{1,512}$/;

function failure(kind: TaxProviderFailure['kind'], detail: string): TaxProviderFailure {
  return { ok: false, kind, detail };
}

const unreadable = () => failure('rejected', 'unreadable_answer');

/** Why an amount is not converted; the message is a stable word and never names the amount. */
class TaxAmountError extends Error {
  readonly detail: 'amount_not_exact' | 'amount_out_of_range';

  constructor(detail: 'amount_not_exact' | 'amount_out_of_range') {
    super(`tax: ${detail}`);
    this.name = 'TaxAmountError';
    this.detail = detail;
  }
}

/** Our minor units as Stripe's amount; throws when that is no safe integer. */
function toStripeExactly(minor: number, currency: string): number {
  const amount = toStripe(minor, currency);
  if (!Number.isSafeInteger(amount)) throw new TaxAmountError('amount_out_of_range');
  return amount;
}

/** Stripe's amount (a safe integer) in our minor units; throws when it has a part of one. */
function fromStripeExactly(amount: number, currency: string): number {
  const minor = fromStripe(amount, currency, 'nearest');
  if (toStripe(minor, currency) !== amount) throw new TaxAmountError('amount_not_exact');
  return minor;
}

/** `convert()`, or the `rejected` failure of an amount that cannot be converted exactly. */
function converted<T>(convert: () => T): { ok: true; value: T } | TaxProviderFailure {
  try {
    return { ok: true, value: convert() };
  } catch (error) {
    if (error instanceof TaxAmountError) return failure('rejected', error.detail);
    if (error instanceof StripeCurrencyError) return failure('rejected', 'amount_currency_unknown');
    throw error;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Unix seconds of 12:00 UTC of a `YYYY-MM-DD` date (checked by `taxRequestProblem`). */
function noonUtc(date: string): number {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return Date.UTC(year, month - 1, day, 12) / 1000;
}

/**
 * The form body of `POST /v1/tax/calculations`, in a fixed order. Prices are exclusive of tax; a
 * whole-number quantity is sent as written, any other as `1` (Stripe takes whole quantities and the
 * line amount is the line's total either way). The line amounts go out as Stripe's amounts; one that
 * cannot be converted throws.
 */
export function encodeTaxCalculation(req: TaxCalcRequest): string {
  const form = new URLSearchParams();
  form.append('currency', req.currency.toLowerCase());
  for (const [i, line] of req.lines.entries()) {
    const item = `line_items[${i}]`;
    form.append(`${item}[amount]`, String(toStripeExactly(line.amount, req.currency)));
    form.append(`${item}[reference]`, line.reference);
    form.append(`${item}[tax_code]`, line.taxCode);
    form.append(`${item}[tax_behavior]`, 'exclusive');
    form.append(`${item}[quantity]`, WHOLE_QUANTITY.test(line.quantity) ? line.quantity : '1');
  }
  const address = 'customer_details[address]';
  const c = req.customer;
  if (c.line1 !== '') form.append(`${address}[line1]`, c.line1);
  if (c.city !== '') form.append(`${address}[city]`, c.city);
  form.append(`${address}[state]`, c.region);
  form.append(`${address}[postal_code]`, c.postalCode);
  form.append(`${address}[country]`, c.country);
  form.append('customer_details[address_source]', 'shipping');
  if (c.exempt) form.append('customer_details[taxability_override]', 'customer_exempt');
  form.append('tax_date', String(noonUtc(req.taxDate)));
  form.append('expand[]', 'line_items.data.tax_breakdown');
  return form.toString();
}

/** ` (<type>/<code>)` of a Stripe error object when both are short `[a-z_]` words, else nothing. */
function errorSuffix(error: Record<string, unknown>): string {
  const { type, code } = error;
  if (typeof type === 'string' && WORD.test(type) && typeof code === 'string' && WORD.test(code)) {
    return ` (${type}/${code})`;
  }
  return '';
}

/** The failure of an answer other than 200. */
function statusFailure(status: number, json: unknown): TaxProviderFailure {
  const error = isRecord(json) && isRecord(json.error) ? json.error : {};
  const suffix = errorSuffix(error);
  // 409: a request with the same Idempotency-Key is still running at Stripe; retry later.
  if (status === 401 || status === 409 || status === 429 || status >= 500) {
    return failure('unavailable', `http_${status}${suffix}`);
  }
  if (status >= 400) {
    // The Idempotency-Key (our reference) was used before with other parameters.
    if (status === 400 && error.type === 'idempotency_error') {
      return failure('rejected', `reference_reused${suffix}`);
    }
    if (status === 400 && error.code === 'customer_tax_location_invalid') {
      return failure('invalid_address', `address_invalid${suffix}`);
    }
    if (error.code === 'stripe_tax_inactive') {
      return failure('not_registered', `stripe_tax_inactive${suffix}`);
    }
    return failure('rejected', `http_${status}${suffix}`);
  }
  // A redirect (the policy follows none) or another success code: not an answer to read.
  return failure('unavailable', `http_${status}`);
}

type Sent = { ok: true; json: unknown } | TaxProviderFailure;

/**
 * One call through the gate; the key only as a secret, the account only in its header, and the
 * `Idempotency-Key` only when given (the transaction posts).
 */
async function send(
  apiKey: string,
  account: string,
  url: string,
  body?: string,
  idempotencyKey?: string,
): Promise<Sent> {
  const headers: Record<string, string> = {
    authorization: `Bearer {{secret:${KEY_SECRET}}}`,
    'stripe-account': account,
    'stripe-version': STRIPE_TAX_API_VERSION,
  };
  if (body !== undefined) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (idempotencyKey !== undefined) headers['idempotency-key'] = idempotencyKey;
  let status: number;
  let text: string;
  try {
    const res = await egress().request(
      {
        method: body === undefined ? 'GET' : 'POST',
        url,
        headers,
        ...(body === undefined ? {} : { body }),
        secrets: { [KEY_SECRET]: apiKey },
      },
      POLICY,
    );
    status = res.status;
    text = new TextDecoder().decode(res.body);
  } catch (error) {
    // The gate's errors name no value; anything else thrown on the way is treated the same.
    return failure(
      'unavailable',
      error instanceof EgressError ? `egress_${error.code}` : 'egress_failed',
    );
  }
  let json: unknown;
  let parsed = true;
  try {
    json = JSON.parse(text);
  } catch {
    parsed = false;
  }
  if (status !== 200) return statusFailure(status, parsed ? json : null);
  if (!parsed) return failure('unavailable', 'bad_json');
  return { ok: true, json };
}

/** A line-item list: its items, whether more follow, or `null` when it is no list. */
function readList(value: unknown): { data: unknown[]; hasMore: boolean } | null {
  if (!isRecord(value) || !Array.isArray(value.data) || typeof value.has_more !== 'boolean') {
    return null;
  }
  return { data: value.data, hasMore: value.has_more };
}

const isAmount = (value: unknown): value is number => Number.isSafeInteger(value);
/** A tax or taxable amount of a calculation: prices are exclusive, so never below 0. */
const isTaxAmount = (value: unknown): value is number => isAmount(value) && value >= 0;

/** The exact sum of safe integers (on BigInt), or `null` when it is not a safe integer. */
function exactSum(values: readonly number[]): number | null {
  const sum = values.reduce((total, v) => total + BigInt(v), 0n);
  return sum <= BigInt(Number.MAX_SAFE_INTEGER) && sum >= BigInt(Number.MIN_SAFE_INTEGER)
    ? Number(sum)
    : null;
}

/** One `tax_breakdown` entry in Stripe's amounts, or `null` when it does not read. */
function readEntry(value: unknown): TaxBreakdownEntry | null {
  if (!isRecord(value) || !isRecord(value.jurisdiction)) return null;
  const { jurisdiction: j, amount, taxable_amount: taxable, tax_rate_details: details } = value;
  if (typeof j.level !== 'string' || !LEVELS.has(j.level)) return null;
  if (typeof j.country !== 'string' || j.country === '') return null;
  if (j.state !== null && j.state !== undefined && typeof j.state !== 'string') return null;
  if (typeof j.display_name !== 'string') return null;
  if (!isTaxAmount(amount) || !isTaxAmount(taxable)) return null;
  let rate: string | null = '0';
  if (details !== null && details !== undefined) {
    if (!isRecord(details) || typeof details.percentage_decimal !== 'string') return null;
    rate = normalizeTaxRate(details.percentage_decimal);
    if (rate === null) return null;
  }
  const reason = value.taxability_reason;
  if (reason !== null && reason !== undefined && typeof reason !== 'string') return null;
  return {
    level: j.level as TaxBreakdownEntry['level'],
    country: j.country,
    region: typeof j.state === 'string' ? j.state : null,
    name: j.display_name,
    code: null,
    rate,
    taxable,
    tax: amount,
    reason: typeof reason === 'string' ? reason : null,
  };
}

/**
 * One line item in Stripe's amounts, or `null` when it does not read or its tax is not the sum of its
 * entries.
 */
function readLine(value: unknown): TaxCalcLine | null {
  if (!isRecord(value) || typeof value.reference !== 'string' || !isTaxAmount(value.amount_tax)) {
    return null;
  }
  if (!Array.isArray(value.tax_breakdown)) return null;
  const breakdown: TaxBreakdownEntry[] = [];
  for (const raw of value.tax_breakdown as unknown[]) {
    const entry = readEntry(raw);
    if (entry === null) return null;
    breakdown.push(entry);
  }
  if (exactSum(breakdown.map((e) => e.tax)) !== value.amount_tax) return null;
  return { reference: value.reference, tax: value.amount_tax, breakdown };
}

/** A line read from Stripe in our minor units; throws when an amount is not exact in them. */
function lineFromStripe(line: TaxCalcLine, currency: string): TaxCalcLine {
  return {
    ...line,
    tax: fromStripeExactly(line.tax, currency),
    breakdown: line.breakdown.map((entry) => ({
      ...entry,
      taxable: fromStripeExactly(entry.taxable, currency),
      tax: fromStripeExactly(entry.tax, currency),
    })),
  };
}

/** The id of the last item of a page, for `starting_after`. */
function lastId(items: readonly unknown[]): string | null {
  const last = items.at(-1);
  return isRecord(last) && typeof last.id === 'string' && STRIPE_ID.test(last.id) ? last.id : null;
}

/** Computes a calculation with Stripe Tax for a connected account (`stripeTaxProvider` adds the transactions). */
export function stripeTaxCalculator(
  options: StripeTaxOptions,
): Pick<TaxProvider, 'provider' | 'calculate'> {
  async function calculate(account: string, req: TaxCalcRequest): Promise<TaxCalcAnswer> {
    const problem = taxAccountProblem(account) ?? taxRequestProblem(req);
    if (problem) return problem;
    const apiKey = keyOf(options);
    const keyFailure = keyProblem(apiKey);
    if (keyFailure) return keyFailure;

    const body = converted(() => encodeTaxCalculation(req));
    if (!body.ok) return body;
    const sent = await send(apiKey, account, BASE, body.value);
    if (!sent.ok) return sent;
    const calc = sent.json;
    if (!isRecord(calc)) return unreadable();
    const { id, expires_at: expiresAt, tax_amount_exclusive: totalTax } = calc;
    // The amounts are read as amounts of the asked currency, so the answer must be in it.
    if (calc.currency !== req.currency.toLowerCase()) return unreadable();
    if (typeof id !== 'string' || !STRIPE_ID.test(id)) return unreadable();
    if (!isAmount(expiresAt) || !isTaxAmount(totalTax)) return unreadable();
    const expires = new Date(expiresAt * 1000);
    if (Number.isNaN(expires.getTime())) return unreadable();

    let page = readList(calc.line_items);
    if (page === null) return unreadable();
    const items = [...page.data];
    let pages = 1;
    while (page.hasMore) {
      if (pages >= MAX_PAGES) return failure('unavailable', 'too_many_pages');
      const after = lastId(page.data);
      if (after === null) return unreadable();
      const query = new URLSearchParams();
      query.append('limit', String(PAGE_LIMIT));
      query.append('expand[]', 'data.tax_breakdown');
      query.append('starting_after', after);
      const next = await send(
        apiKey,
        account,
        `${BASE}/${encodeURIComponent(id)}/line_items?${query.toString()}`,
      );
      if (!next.ok) return next;
      page = readList(next.json);
      if (page === null) return unreadable();
      items.push(...page.data);
      pages += 1;
    }

    // Every line of the request exactly once, answered in the request's order.
    const byReference = new Map<string, TaxCalcLine>();
    for (const raw of items) {
      const line = readLine(raw);
      if (line === null || byReference.has(line.reference)) return unreadable();
      byReference.set(line.reference, line);
    }
    if (byReference.size !== req.lines.length) return unreadable();
    const lines: TaxCalcLine[] = [];
    for (const asked of req.lines) {
      const line = byReference.get(asked.reference);
      if (line === undefined) return unreadable();
      lines.push(line);
    }
    if (exactSum(lines.map((l) => l.tax)) !== totalTax) return unreadable();

    // A taxable line where Stripe collects in no jurisdiction: the account is not registered there.
    for (const [i, asked] of req.lines.entries()) {
      if (asked.taxCode === NONTAXABLE) continue;
      const entries = lines[i]?.breakdown ?? [];
      if (!entries.some((e) => e.reason !== 'not_collecting')) {
        return failure('not_registered', 'not_collecting');
      }
    }
    // The sums were checked in Stripe's amounts; exact conversions keep them.
    const ours = converted(() => ({
      totalTax: fromStripeExactly(totalTax, req.currency),
      lines: lines.map((line) => lineFromStripe(line, req.currency)),
    }));
    if (!ours.ok) return ours;
    return { ok: true, calculationId: id, expiresAt: expires.toISOString(), ...ours.value };
  }

  return { provider: 'stripe_tax', calculate };
}

/** The trimmed key of the options; empty when none was given. */
function keyOf(options: StripeTaxOptions): string {
  return typeof options.apiKey === 'string' ? options.apiKey.trim() : '';
}

/** Whether a trimmed key is one the driver sends (`KEY_TEXT`); the start-up check uses it too. */
export function stripeTaxKeyUsable(apiKey: string): boolean {
  return KEY_TEXT.test(apiKey);
}

/** `unavailable` (`key_missing` or `key_invalid`) for a key that is not sent, else `null`. */
function keyProblem(apiKey: string): TaxProviderFailure | null {
  if (apiKey === '') return failure('unavailable', 'key_missing');
  return stripeTaxKeyUsable(apiKey) ? null : failure('unavailable', 'key_invalid');
}

/** The form body of `POST /v1/tax/transactions/create_from_calculation`, in a fixed order. */
export function encodeTaxRecord(r: TaxRecordRequest): string {
  const form = new URLSearchParams();
  form.append('calculation', r.calculationId);
  form.append('reference', r.reference);
  const day = taxPostedOn(r);
  // Noon of the day, as `tax_date` is: a document posted on its own tax date is not before it.
  if (day !== null) form.append('posted_at', String(noonUtc(day)));
  return form.toString();
}

/**
 * A line of the transaction to reverse: Stripe's id, our reference, its amount and its tax, both in
 * our minor units.
 */
export interface StripeTaxTransactionLine {
  id: string;
  reference: string;
  amount: number;
  tax: number;
}

/**
 * The form body of `POST /v1/tax/transactions/create_reversal`, in a fixed order: `mode=full`
 * without `lines`, else `mode=partial` and per line the negated amount, the negated tax
 * (`reversedLineTax` of the original line, as the fake reverses it), the original line's id and its
 * reference. The tax is computed in our minor units, then both amounts go out as Stripe's amounts of
 * `currency`, the transaction's (needed with `lines` only). Every requested reference must be one of
 * `original` with at most its amount (the driver checks it before; this throws otherwise).
 */
export function encodeTaxReversal(
  r: { transactionId: string; reference: string; lines?: { reference: string; amount: number }[] },
  original: ReadonlyMap<string, StripeTaxTransactionLine> = new Map(),
  currency = '',
): string {
  // Without its currency an amount would go out as if both sides counted alike.
  if (r.lines !== undefined && !STRIPE_CURRENCY.test(currency)) {
    throw new RangeError('tax: a partial reversal needs the currency of its transaction');
  }
  const form = new URLSearchParams();
  form.append('mode', r.lines === undefined ? 'full' : 'partial');
  form.append('original_transaction', r.transactionId);
  form.append('reference', r.reference);
  for (const [i, want] of (r.lines ?? []).entries()) {
    const line = original.get(want.reference);
    if (line === undefined) throw new RangeError('tax: a reversed line is not in the transaction');
    const item = `line_items[${i}]`;
    const tax = reversedLineTax(line.tax, want.amount, line.amount);
    form.append(`${item}[amount]`, String(-toStripeExactly(want.amount, currency)));
    form.append(`${item}[amount_tax]`, String(-toStripeExactly(tax, currency)));
    form.append(`${item}[original_line_item]`, line.id);
    form.append(`${item}[reference]`, line.reference);
  }
  return form.toString();
}

/** Whether Stripe refused the request itself (400): the day may be why, and it did nothing. */
const refusedRequest = ({ kind, detail }: TaxProviderFailure): boolean =>
  kind === 'rejected' && /^(http_400|reference_reused)\b/.test(detail);

/** The answer of a transaction post: the transaction's `id`, or `unreadable_answer`. */
function transactionAnswer(json: unknown): TaxTransactionAnswer {
  if (!isRecord(json) || typeof json.id !== 'string' || !TRANSACTION_ID.test(json.id)) {
    return unreadable();
  }
  return { ok: true, transactionId: json.id };
}

/** One transaction line item in Stripe's amounts, or `null` when it does not read. */
function readTransactionLine(value: unknown): StripeTaxTransactionLine | null {
  if (!isRecord(value)) return null;
  const { id, reference, amount, amount_tax: tax } = value;
  if (typeof id !== 'string' || !STRIPE_ID.test(id) || typeof reference !== 'string') return null;
  if (!isAmount(amount) || !isAmount(tax)) return null;
  return { id, reference, amount, tax };
}

type OriginalLines =
  | { ok: true; lines: Map<string, StripeTaxTransactionLine> }
  | TaxProviderFailure;

/**
 * The lines of transaction `id` by reference, in Stripe's amounts: `GET /v1/tax/transactions/<id>/line_items?limit=100`,
 * then more pages with `starting_after` while `has_more`; after 10 pages `unavailable`
 * (`too_many_pages`).
 */
async function originalLines(apiKey: string, account: string, id: string): Promise<OriginalLines> {
  const url = `${TRANSACTIONS}/${encodeURIComponent(id)}/line_items`;
  const items: unknown[] = [];
  let after: string | null = null;
  for (let pages = 0; ; pages += 1) {
    if (pages >= MAX_PAGES) return failure('unavailable', 'too_many_pages');
    const query = new URLSearchParams();
    query.append('limit', String(PAGE_LIMIT));
    if (after !== null) query.append('starting_after', after);
    const sent = await send(apiKey, account, `${url}?${query.toString()}`);
    if (!sent.ok) return sent;
    const page = readList(sent.json);
    if (page === null) return unreadable();
    items.push(...page.data);
    if (!page.hasMore) break;
    after = lastId(page.data);
    if (after === null) return unreadable();
  }
  // Every line once: a reference listed twice does not say which line to reverse.
  const lines = new Map<string, StripeTaxTransactionLine>();
  for (const raw of items) {
    const line = readTransactionLine(raw);
    if (line === null || lines.has(line.reference)) return unreadable();
    lines.set(line.reference, line);
  }
  return { ok: true, lines };
}

/**
 * The currency of transaction `id` (lower case): `GET /v1/tax/transactions/<id>`. The line items do not
 * name it, and it is asked of Stripe rather than of the caller, who could name another one.
 */
async function transactionCurrency(
  apiKey: string,
  account: string,
  id: string,
): Promise<{ ok: true; currency: string } | TaxProviderFailure> {
  const sent = await send(apiKey, account, `${TRANSACTIONS}/${encodeURIComponent(id)}`);
  if (!sent.ok) return sent;
  if (!isRecord(sent.json) || sent.json.id !== id) return unreadable();
  const { currency } = sent.json;
  if (typeof currency !== 'string' || !STRIPE_CURRENCY.test(currency)) return unreadable();
  return { ok: true, currency };
}

/**
 * The Stripe Tax driver: calculations (`stripeTaxCalculator`), and the transaction that records a
 * calculation or reverses a recorded transaction, fully or in part, each under its idempotency key.
 */
export function stripeTaxProvider(options: StripeTaxOptions): TaxProvider {
  async function recordTransaction(
    account: string,
    r: TaxRecordRequest,
  ): Promise<TaxTransactionAnswer> {
    const problem = taxAccountProblem(account) ?? taxRecordProblem(r);
    if (problem) return problem;
    const apiKey = keyOf(options);
    const keyFailure = keyProblem(apiKey);
    if (keyFailure) return keyFailure;
    const { calculationId, reference } = r;
    const record = (body: string, prefix: string) =>
      send(
        apiKey,
        account,
        `${TRANSACTIONS}/create_from_calculation`,
        body,
        `${prefix}${reference}`,
      );
    const day = taxPostedOn(r);
    // A day whose noon is still to come would be refused: without it the call counts today.
    if (day !== null && noonUtc(day) * 1000 <= Date.now()) {
      const dated = await record(encodeTaxRecord(r), STRIPE_TAX_DATED_KEY_PREFIX);
      if (dated.ok) return transactionAnswer(dated.json);
      if (!refusedRequest(dated)) return dated;
    }
    const sent = await record(
      encodeTaxRecord({ calculationId, reference }),
      STRIPE_TAX_RECORD_KEY_PREFIX,
    );
    return sent.ok ? transactionAnswer(sent.json) : sent;
  }

  async function reverseTransaction(
    account: string,
    r: {
      transactionId: string;
      reference: string;
      lines?: { reference: string; amount: number }[];
    },
  ): Promise<TaxTransactionAnswer> {
    const problem = taxAccountProblem(account) ?? taxReverseProblem(r);
    if (problem) return problem;
    const apiKey = keyOf(options);
    const keyFailure = keyProblem(apiKey);
    if (keyFailure) return keyFailure;
    let original = new Map<string, StripeTaxTransactionLine>();
    let currency = '';
    if (r.lines !== undefined) {
      const read = await originalLines(apiKey, account, r.transactionId);
      if (!read.ok) return read;
      const named = await transactionCurrency(apiKey, account, r.transactionId);
      if (!named.ok) return named;
      currency = named.currency;
      const ours = converted(
        () =>
          new Map(
            [...read.lines].map(([reference, line]) => [
              reference,
              {
                ...line,
                amount: fromStripeExactly(line.amount, currency),
                tax: fromStripeExactly(line.tax, currency),
              },
            ]),
          ),
      );
      if (!ours.ok) return ours;
      original = ours.value;
      for (const want of r.lines) {
        const line = original.get(want.reference);
        if (line === undefined) {
          return failure(
            'rejected',
            'bad_input: a line reference is not a line of the transaction',
          );
        }
        if (want.amount > line.amount) {
          return failure('rejected', 'bad_input: a line amount is above the amount of its line');
        }
      }
    }
    const body = converted(() => encodeTaxReversal(r, original, currency));
    if (!body.ok) return body;
    const sent = await send(
      apiKey,
      account,
      `${TRANSACTIONS}/create_reversal`,
      body.value,
      `${STRIPE_TAX_REVERSE_KEY_PREFIX}${r.reference}`,
    );
    return sent.ok ? transactionAnswer(sent.json) : sent;
  }

  return { ...stripeTaxCalculator(options), recordTransaction, reverseTransaction };
}
