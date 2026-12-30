// The calculation of a fee (Q56.1816). Today the only schedule in use is `FEE_NONE`.

export type FeeSchedule = Readonly<{
  format: 1;
  parts: readonly Readonly<{ from: number; basisPoints: number; fixedMinor: number }>[];
  minMinor: number;
  maxMinor: number | null;
}>;

export const FEE_NONE: FeeSchedule = Object.freeze({
  format: 1,
  parts: Object.freeze([]),
  minMinor: 0,
  maxMinor: 0,
});

const MAX_AMOUNT = 1_000_000_000_000;
const BASIS = 10_000n;

const whole = (n: number) => Number.isSafeInteger(n) && n >= 0;

function inOrder({ format, parts, minMinor, maxMinor }: FeeSchedule): boolean {
  if (format !== 1 || !whole(minMinor)) return false;
  if (maxMinor !== null && !(whole(maxMinor) && minMinor <= maxMinor)) return false;
  return parts.every(({ from, basisPoints, fixedMinor }, i) => {
    const before = parts[i - 1];
    const rises = before === undefined ? from === 0 : from > before.from;
    return rises && whole(from) && whole(basisPoints) && basisPoints <= 10_000 && whole(fixedMinor);
  });
}

/**
 * The fee on `amount` in minor units; null for an amount or a schedule that is not in order, and for
 * a fee too large for a number to hold exactly.
 */
export function feeOf(schedule: FeeSchedule, amount: number): number | null {
  if (!Number.isInteger(amount) || amount < 1 || amount > MAX_AMOUNT) return null;
  if (!inOrder(schedule)) return null;
  const { parts, minMinor, maxMinor } = schedule;
  const total = BigInt(amount);
  // In ten-thousandths of a minor unit, so that it is rounded once.
  let sum = 0n;
  for (const [i, part] of parts.entries()) {
    const from = BigInt(part.from);
    if (total <= from) break;
    const next = parts[i + 1];
    const to = next !== undefined && BigInt(next.from) < total ? BigInt(next.from) : total;
    sum += (to - from) * BigInt(part.basisPoints) + BigInt(part.fixedMinor) * BASIS;
  }
  let fee = (2n * sum + BASIS) / (2n * BASIS);
  if (fee < BigInt(minMinor)) fee = BigInt(minMinor);
  if (maxMinor !== null && fee > BigInt(maxMinor)) fee = BigInt(maxMinor);
  return fee <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(fee) : null;
}
