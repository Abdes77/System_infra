// Amounts between our minor units and Meta's (Q41.710). Meta takes budgets and bids in its own
// smallest unit, whole or a hundredth by currency, and the cap as decimal text; ours have the
// currency's own digits. Whole numbers only (`BigInt`), and nothing that is sent is rounded up.
import { refused } from './errors.ts';
import { currencyUnit, digitsOf } from './tables.ts';
import type { WireAnswer, WireContext } from './wire.ts';

/** No currency has more; a larger number is no count of digits. */
const MAX_DIGITS = 4;

/** The digits after the point that Meta knows of a currency; null when Meta does not list it. */
function metaDigits(currency: string): number | null {
  const unit = currencyUnit(currency);
  return unit === null ? null : unit === 'whole' ? 0 : 2;
}

const isDigits = (digits: number): boolean =>
  Number.isInteger(digits) && digits >= 0 && digits <= MAX_DIGITS;

/**
 * Throws for a currency we do not know and for digits that are not those of the currency: every amount
 * would be wrong by a power of ten, and what `getAccount` reads by the table would not fit what
 * `setAccountCap` writes.
 */
export function checkDigits({
  currency,
  currencyDigits,
}: Pick<WireContext, 'currency' | 'currencyDigits'>): void {
  const own = digitsOf(currency);
  if (own === null) throw new TypeError(`${currency} is no currency we know`);
  if (own !== currencyDigits) {
    throw new TypeError(`${currency} does not have ${currencyDigits} digits`);
  }
}

/**
 * The answer of a `parse` that reads amounts. Where nothing could be read and the currency or its
 * digits are wrong, that is the reason: `invalid`, because asking again changes nothing. Meta's own
 * errors stay as they are.
 */
export function unlessWrongCurrency<T>(
  ctx: Pick<WireContext, 'currency' | 'currencyDigits'>,
  answer: WireAnswer<T>,
): WireAnswer<T> {
  if (answer.ok || answer.error.code !== 'unreadable') return answer;
  try {
    checkDigits(ctx);
    return answer;
  } catch (cause) {
    return { ok: false, error: refused('bad_currency', (cause as Error).message) };
  }
}

const scale = (digits: number): bigint => 10n ** BigInt(digits);

/** Our amount, checked. */
function amountOf(minor: number, digits: number): bigint {
  if (!Number.isSafeInteger(minor) || minor < 0) {
    throw new TypeError('an amount must be a whole number of minor units, 0 or more');
  }
  if (!isDigits(digits)) throw new TypeError('the digits of a currency must be 0 to 4');
  return BigInt(minor);
}

/** The amount in Meta's unit, rounded down, and the digits after the point of that unit. */
function inMetaUnit(minor: number, currency: string, digits: number): [bigint, number] {
  const amount = amountOf(minor, digits);
  const theirs = metaDigits(currency);
  if (theirs === null) throw new TypeError('Meta does not list this currency');
  checkDigits({ currency, currencyDigits: digits });
  return [(amount * scale(theirs)) / scale(digits), theirs];
}

function decimal(amount: bigint, digits: number): string {
  if (digits === 0) return String(amount);
  const text = String(amount).padStart(digits + 1, '0');
  return `${text.slice(0, -digits)}.${text.slice(-digits)}`;
}

/** An amount we can hold, or null. */
function safe(amount: bigint): number | null {
  return amount <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(amount) : null;
}

/** A budget or bid as Meta takes it, rounded down. Throws when nothing would be left of it. */
export function toMeta(minor: number, currency: string, digits: number): number {
  const [amount] = inMetaUnit(minor, currency, digits);
  const result = safe(amount);
  if (result === null) throw new TypeError('the amount is too large for Meta');
  if (result === 0) throw new TypeError("the amount is less than Meta's smallest unit");
  return result;
}

/**
 * An amount in Meta's unit (`"2000"`, or a whole number) as ours. Null when it cannot be read, also
 * when we cannot hold it exactly (`digits` 0 and a rest in hundredths, as in PKR), for a currency we
 * do not know and for digits that are not its own; only an amount
 * that was spent may be read with `up`. 0 is 0: that it means "no budget" is the caller's.
 */
export function fromMeta(
  amount: unknown,
  currency: string,
  digits: number,
  rounding: 'up' | 'exact' = 'exact',
): number | null {
  const text = typeof amount === 'number' && Number.isSafeInteger(amount) ? `${amount}` : amount;
  const theirs = metaDigits(currency);
  if (theirs === null || digits !== digitsOf(currency)) return null;
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return null;
  return fromDecimalText(decimal(BigInt(text), theirs), digits, rounding);
}

/**
 * The cap as Meta takes it: in whole units of the currency with the decimals Meta knows (`"23.50"`,
 * `"1500"`), rounded down. The result can be `"0"` or `"0.00"`, which means "no cap" at Meta.
 */
export function toDecimalText(minor: number, currency: string, digits: number): string {
  return decimal(...inMetaUnit(minor, currency, digits));
}

/**
 * The exact amount in whole units of the currency (`"12.50"`), for the value of a result. It knows no
 * currency: the caller has checked that the digits are those of one.
 */
export function toPlainDecimal(minor: number, digits: number): string {
  return decimal(amountOf(minor, digits), digits);
}

/**
 * Decimal text in whole units of the currency (`"5339.5"`) as our amount. A rest below our smallest
 * unit counts as one more with `up`, for spending; with `exact` it gives null, as does every text
 * that is no plain amount. It knows no currency: the caller has checked that the digits are those of
 * one.
 */
export function fromDecimalText(
  text: unknown,
  digits: number,
  rounding: 'up' | 'exact',
): number | null {
  const parts = typeof text === 'string' ? /^(\d+)(?:\.(\d+))?$/.exec(text) : null;
  if (parts === null || !isDigits(digits)) return null;
  const [, whole = '', fraction = ''] = parts;
  const amount = BigInt(whole + fraction.slice(0, digits).padEnd(digits, '0'));
  if (!/[1-9]/.test(fraction.slice(digits))) return safe(amount);
  return rounding === 'up' ? safe(amount + 1n) : null;
}
