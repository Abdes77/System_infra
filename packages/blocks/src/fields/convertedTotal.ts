// A total the server converted into one currency (`records.totals` with `convert`): which of its
// amounts are in that currency, which are left over, and what to say about the rates. Pure: no
// React here, and no arithmetic on money (the server converted).
import type { MeasureMoney, TotalsConversion } from '../hooks.ts';

/**
 * The amounts of one total: `converted` are those in one currency (everything the server could
 * convert), `leftOver` those of the currencies without a rate, as they are. Without a
 * `conversion` nothing is left over and the amounts stay in their order.
 */
export function splitConverted(
  amounts: readonly MeasureMoney[],
  conversion: TotalsConversion | undefined,
): { converted: MeasureMoney[]; leftOver: MeasureMoney[] } {
  const missing = new Set(conversion?.missing);
  return {
    converted: amounts.filter((m) => !missing.has(m.currency)),
    leftOver: amounts.filter((m) => missing.has(m.currency)),
  };
}

/** The amounts in the order they are shown: the one amount first, then what is left over. */
export function shownAmounts(
  amounts: readonly MeasureMoney[],
  conversion: TotalsConversion | undefined,
): MeasureMoney[] {
  const { converted, leftOver } = splitConverted(amounts, conversion);
  return [...converted, ...leftOver];
}

export interface UsedRate {
  code: string;
  rate: string;
  day: string;
}

/**
 * What a converted total says: the rates it used, by currency, and the day of the oldest one that
 * is old. `null` when no foreign currency was converted: there is nothing to say then.
 */
export function conversionSummary(
  conversion: TotalsConversion | undefined,
): { currency: string; rates: UsedRate[]; staleDay?: string } | null {
  if (!conversion) return null;
  const used = Object.entries(conversion.rates).sort(([a], [b]) => (a < b ? -1 : 1));
  if (used.length === 0) return null;
  const staleDay = used
    .filter(([, r]) => r.stale)
    .map(([, r]) => r.day)
    .sort()[0];
  return {
    currency: conversion.currency,
    rates: used.map(([code, r]) => ({ code, rate: r.rate, day: r.day })),
    ...(staleDay ? { staleDay } : {}),
  };
}
