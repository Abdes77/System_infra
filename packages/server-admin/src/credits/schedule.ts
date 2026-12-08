// The credit schedule (T11C, docs/design/part-11.md section 2.25): bands of data, default
// 99.9 -> 10 %, 99.0 -> 25 %, 95.0 -> 50 %. Percentages are compared as whole ten-thousandths (the
// scale of the numeric(7,4) columns) and credits are worked out with integers only, so no float
// ever decides an amount. Numeric columns arrive as strings.
import { authDb, type SqlRunner } from '@erp/db';
import { lockSchedule, withMonthLocks } from './lock.ts';
import { type BandIssue, type CreditBand, CreditsError } from './types.ts';

const SCALE = 10_000;

/** A percentage (a number or a numeric column's string) as whole ten-thousandths; NaN when not one. */
export function pctUnits(value: number | string): number {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return Number.NaN;
  return Math.round(n * SCALE);
}

/** True when `value` has at most four decimals. */
function fourDecimals(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value * SCALE - Math.round(value * SCALE)) < 1e-6;
}

/** What is wrong with `bands` (empty when nothing is). */
export function validateBands(bands: readonly CreditBand[]): BandIssue[] {
  const issues: BandIssue[] = [];
  if (!Array.isArray(bands) || bands.length < 1 || bands.length > 10) {
    issues.push({ code: 'count' });
    if (!Array.isArray(bands)) return issues;
  }
  const seen = new Set<number>();
  bands.forEach((band, index) => {
    const below = band?.belowPct;
    const credit = band?.creditPct;
    const ok =
      typeof below === 'number' &&
      below > 0 &&
      below <= 100 &&
      fourDecimals(below) &&
      typeof credit === 'number' &&
      Number.isInteger(credit) &&
      credit >= 1 &&
      credit <= 100;
    if (!ok) {
      issues.push({ code: 'out_of_range', index });
      return;
    }
    const units = pctUnits(below);
    if (seen.has(units)) issues.push({ code: 'duplicate_band', index });
    seen.add(units);
  });
  if (issues.length > 0) return issues;
  // As availability falls (belowPct descending) the credit strictly rises.
  const ordered = bands
    .map((band, index) => ({ band, index }))
    .sort((a, b) => pctUnits(b.band.belowPct) - pctUnits(a.band.belowPct));
  for (let i = 1; i < ordered.length; i++) {
    const before = ordered[i - 1];
    const here = ordered[i];
    if (before && here && here.band.creditPct <= before.band.creditPct) {
      issues.push({ code: 'credit_not_ascending', index: here.index });
    }
  }
  return issues;
}

/** The schedule, highest `belowPct` first. */
export async function readSchedule(conn?: SqlRunner): Promise<CreditBand[]> {
  const rows = await (conn ?? authDb('admin')).query<{ below_pct: string; credit_pct: number }>(
    'select below_pct::text as below_pct, credit_pct from platform.credit_schedule order by below_pct desc',
  );
  return rows.map((r) => ({ belowPct: Number(r.below_pct), creditPct: Number(r.credit_pct) }));
}

/**
 * Replaces the schedule. Every month not yet applied loses its `computed_at` (its credits must be
 * computed again under the new bands); the lock of each such month is taken, oldest first, and
 * then the schedule lock.
 */
export async function writeSchedule(bands: readonly CreditBand[]): Promise<CreditBand[]> {
  const issues = validateBands(bands);
  if (issues.length > 0) throw new CreditsError('invalid_bands', issues);
  const open = await authDb('admin').query<{ month: string }>(
    `select to_char(month, 'YYYY-MM') as month from platform.uptime_months
      where applied_at is null order by month`,
  );
  return withMonthLocks(
    open.map((r) => r.month),
    async (tx) => {
      await lockSchedule(tx, 'exclusive');
      await tx.query('delete from platform.credit_schedule');
      for (const band of bands) {
        await tx.query(
          'insert into platform.credit_schedule (below_pct, credit_pct) values ($1::numeric, $2::int)',
          [band.belowPct.toFixed(4), band.creditPct],
        );
      }
      await tx.query(
        'update platform.uptime_months set computed_at = null where applied_at is null',
      );
      return readSchedule(tx);
    },
  );
}

/** The largest credit of the bands whose `belowPct` is above `availability`, else 0. */
export function creditPctFor(availability: number | string, bands: readonly CreditBand[]): number {
  const units = pctUnits(availability);
  if (Number.isNaN(units)) throw new RangeError('availability is not a number');
  let pct = 0;
  for (const band of bands) {
    if (units < pctUnits(band.belowPct) && band.creditPct > pct) pct = band.creditPct;
  }
  return pct;
}

/** `min(fee, floor(fee × pct / 100))`, in integers; fee in minor units, pct 0 to 100. */
export function creditFor(feeMinor: number, pct: number): number {
  if (!Number.isSafeInteger(feeMinor) || feeMinor < 0) throw new RangeError('fee is not a count');
  if (!Number.isInteger(pct) || pct < 0 || pct > 100) throw new RangeError('pct is not 0 to 100');
  const credit = (BigInt(feeMinor) * BigInt(pct)) / 100n;
  const fee = BigInt(feeMinor);
  return Number(credit < fee ? credit : fee);
}
