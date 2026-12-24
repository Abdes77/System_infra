// The arithmetic of the report (Q41.1186): sums of figures, what the ads of a day leave unexplained,
// fees, costs and rounding. `BigInt` throughout; a safe integer comes out or a `RangeError`. Nothing
// here limits spending, so amounts round half away from zero and to no safe side. Pure.
import { roundHalfAway } from '@erp/money';

/** Figures added up. `leads` is the platform's count in ten-thousandths, the four digits it is stored with. */
export interface Counts {
  spend: bigint;
  impressions: bigint;
  clicks: bigint;
  leads: bigint;
}
const MEMBERS = ['spend', 'impressions', 'clicks', 'leads'] as const;
const LEAD = 10_000n;

export const NOTHING: Counts = Object.freeze({ spend: 0n, impressions: 0n, clicks: 0n, leads: 0n });

const each = (of: (member: (typeof MEMBERS)[number]) => bigint): Counts => ({
  spend: of('spend'),
  impressions: of('impressions'),
  clicks: of('clicks'),
  leads: of('leads'),
});

/** The four sums as the database gives them, whole numbers as text; a `RangeError` below 0. */
export function countsOf(row: Record<(typeof MEMBERS)[number], string>): Counts {
  return each((member) => {
    const n = BigInt(row[member]);
    if (n < 0n) throw new RangeError(`${member} is below 0: ${n}`);
    return n;
  });
}

export const plus = (a: Counts, b: Counts): Counts => each((m) => a[m] + b[m]);
export const isNothing = (counts: Counts): boolean => MEMBERS.every((m) => counts[m] === 0n);

/** `whole` less `part`, never below 0. */
export const lessPart = (whole: Counts, part: Counts): Counts =>
  each((m) => (whole[m] > part[m] ? whole[m] - part[m] : 0n));

/**
 * What an account did on a day: its campaigns, or its own figure where that is higher, because
 * campaigns that are in no list spend as well (TikTok).
 */
export const wholeDay = (campaigns: Counts, own: Counts): Counts =>
  plus(campaigns, lessPart(own, campaigns));

/**
 * Whether the ads of a day come to more than its campaigns: they were read at different moments. A
 * part of a lead is rounded in each of the `rows` rows that were added, by half a digit at most, and
 * such a difference says nothing.
 */
export function adsExceed(ads: Counts, campaigns: Counts, rows: number): boolean {
  return (
    ads.spend > campaigns.spend ||
    ads.impressions > campaigns.impressions ||
    ads.clicks > campaigns.clicks ||
    2n * (ads.leads - campaigns.leads) > BigInt(rows)
  );
}

/** A sum of 0 or more as a number; a `RangeError` when it is no safe integer. */
export function numberOf(value: bigint, what: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new RangeError(`${what} is no amount: ${value}`);
  }
  return Number(value);
}

/** The platform's leads as a whole number, for display only. */
export const wholeLeads = (leads: bigint): number =>
  numberOf(roundHalfAway(leads, LEAD), 'the leads');

/** The fee on what was spent, in basis points. The fees of rows may differ from the fee of their sum. */
export function feeOf(spend: bigint, feeBp: number): number {
  if (!Number.isSafeInteger(feeBp) || feeBp < 0) throw new RangeError(`not a fee: ${feeBp}`);
  return numberOf(roundHalfAway(spend * BigInt(feeBp), 10_000n), 'the fee');
}

/** What one of `count` cost; null when there is none. */
export function costOf(spend: bigint, count: number): number | null {
  if (!Number.isSafeInteger(count) || count < 0) throw new RangeError(`not a count: ${count}`);
  return count === 0 ? null : numberOf(roundHalfAway(spend, BigInt(count)), 'the cost');
}
