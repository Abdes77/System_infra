// The verdict on a goal of measure `rate`, where units are not drawn (rules section 4, Q43.704).
import { compareRates, DEFAULTS } from '@erp/ads-signals';
import { fail, isAmount, isCount } from './check.ts';
import type { Total, Verdict } from './contract.ts';

const FN = 'verdictOfRates';
/** The longest test, in days, that `compareRates` takes. */
const LONGEST = 3650;
type Params = NonNullable<Parameters<typeof compareRates>[3]>;

/** The tries and hits of one version; its sums play no part. */
function trialAt(at: string, { n, hits }: Total): { tries: number; hits: number } {
  if (!isCount(n)) fail(FN, `${at}.n`);
  if (!isCount(hits) || hits > n) fail(FN, `${at}.hits`);
  return { tries: n, hits };
}

/** 5.3, `compareRates`. */
export function verdictOfRates(a: Total, b: Total, days: number, maxDays: number): Verdict {
  const params = { ...DEFAULTS.compareRates, maxDays } as Params;
  if (!isAmount(days)) fail(FN, 'days');
  if (!isCount(maxDays) || maxDays < params.minDays || maxDays > LONGEST) fail(FN, 'maxDays');
  const { verdict } = compareRates(trialAt('a', a), trialAt('b', b), Math.floor(days), params);
  const answer = (state: Verdict['state']): Verdict => ({
    state,
    winner: state === 'winner' ? 'b' : null,
    drop: state === 'no_better' ? [{ key: 'b', goal: 0 }] : [],
    leads: {},
    leadsDiffer: false,
  });
  if (verdict === 'b_better') return answer('winner');
  if (verdict === 'a_better') return answer('no_better');
  if (verdict === 'no_difference') return answer('no_difference');
  return answer(days < maxDays ? 'too_early' : 'undecided');
}
