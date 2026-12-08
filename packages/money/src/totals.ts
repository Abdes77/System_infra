// Converting a money total of several currencies into one (design part 14, D9 and 4.1). Pure: the
// caller supplies the rates, so the browser and the server give the same answer.
import { convertAmount, roundHalfAway } from './convert.ts';
import type { Rate } from './rates.ts';

/** One currency of a money total, in the record store's shape. */
export interface MoneyEntry {
  currency: string;
  amount: number;
  count?: number;
  sum?: number;
}

const MAX = BigInt(Number.MAX_SAFE_INTEGER);

function byCode(a: MoneyEntry, b: MoneyEntry): number {
  return a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0;
}

function codes(list: readonly string[]): string[] {
  return [...list].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** The integer of a total, or `RangeError` when it is not a safe integer. */
function safe(total: bigint): number {
  if (total > MAX || total < -MAX) {
    throw new RangeError('the sum is not a safe integer');
  }
  return total === 0n ? 0 : Number(total);
}

/**
 * Rewrites the entries of one money measure into `target`. `rateOf` gives the rate from a currency
 * to `target` or `null`; it is never asked for `target` and at most once per other currency.
 * `sum`: the converted entry first, then the entries without a rate, unchanged, by currency code.
 * `avg`: Σ converted `sum` ÷ Σ `count`, rounded half away from zero (every entry that enters it
 * must carry `count` and `sum`, else `TypeError`). `used` names the currencies converted with a
 * rate, `missing` those without one; both by code. No converted entry when no entry is in
 * `target` and none has a rate.
 */
export function convertEntries(
  fn: 'sum' | 'avg',
  entries: readonly MoneyEntry[],
  target: string,
  rateOf: (currency: string) => Rate | null,
): { entries: MoneyEntry[]; used: string[]; missing: string[] } {
  const rates = new Map<string, Rate | null>();
  const used: string[] = [];
  const missing: string[] = [];
  const left: MoneyEntry[] = [];
  let total = 0n;
  let count = 0n;
  let converted = false;

  // The value an entry adds to the total: its amount (`sum`) or its exact sum (`avg`).
  const addend = (entry: MoneyEntry): number => {
    if (fn === 'sum') {
      return entry.amount;
    }
    if (!Number.isSafeInteger(entry.count) || !Number.isSafeInteger(entry.sum)) {
      throw new TypeError(`the ${entry.currency} entry needs count and sum to be averaged`);
    }
    return entry.sum as number;
  };

  for (const entry of entries) {
    const isTarget = entry.currency === target;
    let rate: Rate | null = null;
    if (!isTarget) {
      const known = rates.get(entry.currency);
      if (known === undefined) {
        rate = rateOf(entry.currency);
        rates.set(entry.currency, rate);
        (rate === null ? missing : used).push(entry.currency);
      } else {
        rate = known;
      }
      if (rate === null) {
        left.push({ ...entry });
        continue;
      }
    }
    const value = addend(entry);
    if (isTarget && !Number.isSafeInteger(value)) {
      throw new RangeError('the amount is not a safe integer');
    }
    total += BigInt(isTarget ? value : convertAmount(value, entry.currency, target, rate as Rate));
    if (fn === 'avg') {
      count += BigInt(entry.count as number);
    }
    converted = true;
  }

  left.sort(byCode);
  if (!converted) {
    return { entries: left, used: codes(used), missing: codes(missing) };
  }
  const exact = safe(total);
  const amount = fn === 'sum' ? exact : count === 0n ? 0 : safe(roundHalfAway(total, count));
  return {
    entries: [{ currency: target, amount }, ...left],
    used: codes(used),
    missing: codes(missing),
  };
}
