// What an offer costs a normal request: the targets and the verdicts of KOF1 and KOF2 of part 42
// (docs/design/part-42.md section 7; TOF1S07b). `tools/kpi/plans-offer.mjs` runs them, and its child
// `tools/kpi/plans-child.ts` measures. Here nothing is started and nothing is written.
//
//  - KOF1 the kinds of record: `records.list` of a company whose offer names two kinds and of one
//    without an offer, interleaved, 1,000 calls each: the p95 with them is at most 1 ms more. And
//    `tenant_offer_kinds` of 1,000 different companies among 5,000: p95 at most 2 ms.
//  - KOF2 the exact count: `liveRecordsOf` at 5,000 records, 1,000 times: p95 at most 5 ms. And 50
//    creates at once at 499 of 500: they end at most 49 above the limit, the next one is refused.
import { p95, percentile } from './limits.mjs';

export const KOF1_MORE_MAX_MS = 1;
export const KOF1_READ_MAX_MS = 2;
export const KOF1_COMPANIES = 5_000;
export const KOF2_COUNT_MAX_MS = 5;
export const KOF2_RECORDS = 5_000;
export const KOF2_AT_ONCE = 50;
export const KOF2_LIMIT = 500;
/** The fewest samples a p95 is taken of. */
export const MIN_SAMPLES = 1_000;

export const TARGETS = {
  KOF1: 'records.list p95 with the kinds of an offer <= 1 ms more than without, interleaved; reading the kinds at 5,000 companies p95 <= 2 ms',
  KOF2: 'the exact count at 5,000 records p95 <= 5 ms; 50 creates at once at 499 of 500 pass the limit by at most 49, the next one is refused',
};

const round = (value) => Math.round(value * 1000) / 1000;

function enough(id, ...lists) {
  const fewest = Math.min(...lists.map((list) => list.length));
  if (fewest < MIN_SAMPLES)
    throw new Error(`${id} took ${fewest} samples, fewer than ${MIN_SAMPLES}`);
}

/** KOF1: the value is the p95 of the list with kinds less the one without. */
export function kof1Reading(r) {
  enough('KOF1', r.withMs, r.withoutMs, r.readMs);
  if (r.notOk > 0) throw new Error(`KOF1: ${r.notOk} calls did not answer 200`);
  if (r.companies < KOF1_COMPANIES) throw new Error(`KOF1 had ${r.companies} companies`);
  const more = round(p95(r.withMs) - p95(r.withoutMs));
  const read = round(p95(r.readMs));
  return {
    value: more,
    pass: more <= KOF1_MORE_MAX_MS && read <= KOF1_READ_MAX_MS,
    detail:
      `records.list p95 ${round(p95(r.withMs))} ms with kinds, ${round(p95(r.withoutMs))} ms without ` +
      `(p50 ${round(percentile(r.withMs, 0.5))} / ${round(percentile(r.withoutMs, 0.5))}), ` +
      `${r.withMs.length} interleaved calls each; reading the kinds p95 ${read} ms ` +
      `(p50 ${round(percentile(r.readMs, 0.5))}) over ${r.readMs.length} of ${r.companies} companies`,
  };
}

/** KOF2: the value is the p95 of the count. */
export function kof2Reading(r) {
  enough('KOF2', r.countMs);
  if (r.counted !== KOF2_RECORDS) throw new Error(`KOF2 counted ${r.counted} records`);
  if (r.made + r.refused !== KOF2_AT_ONCE) {
    throw new Error(
      `KOF2: ${KOF2_AT_ONCE - r.made - r.refused} creates answered neither 200 nor 402`,
    );
  }
  const value = round(p95(r.countMs));
  const most = KOF2_LIMIT + KOF2_AT_ONCE - 1;
  const held = r.live <= most && r.live === KOF2_LIMIT - 1 + r.made && r.nextRefused;
  return {
    value,
    pass: value <= KOF2_COUNT_MAX_MS && held,
    detail:
      `the count at ${r.counted} records p95 ${value} ms (p50 ${round(percentile(r.countMs, 0.5))}), ` +
      `${r.countMs.length} times; ${KOF2_AT_ONCE} creates at once at ${KOF2_LIMIT - 1} of ${KOF2_LIMIT}: ` +
      `${r.made} made, ${r.refused} refused, ${r.live} records (at most ${most}), ` +
      `the next one ${r.nextRefused ? 'refused' : 'NOT refused'}`,
  };
}

/** The verdict of each. */
export const READINGS = { KOF1: kof1Reading, KOF2: kof2Reading };
