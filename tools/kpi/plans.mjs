// `node tools/kpi/plans.mjs [--only <KPI>] [--gate]`: the KPIs of part 42, plans, prices and offers
// (docs/design/part-42.md). Each KPI is measured by a file of its own, which says what it does and when it
// exits with 1; this one only chooses. Ids carry the track's (autobuild/COORDINATION.md section 7).
//   TOF1-KOF1, TOF1-KOF2   ./plans-offer.mjs: what the kinds of an offer and the exact count cost
//   TOF2-KOF3   ./plans-price.mjs: the amount on the payment page is the one that was shown
//   TOF3-KOF4   ./plans-trials.mjs: staff's pages of running trials and the figures of offers in time
//   TOF3-KOF5   ./plans-places.mjs: the last place of an offer goes to exactly one of 50 people
//   TOF3-KOF6   ./plans-grants.mjs: a price given to one company is billed right, wherever the sweep stops
import { isMain } from './lib.mjs';
import { KPI as GRANTS, measureGrants } from './plans-grants.mjs';
import { OFFER_MEASURES } from './plans-offer.mjs';
import { measurePlaces, KPI as PLACES } from './plans-places.mjs';
import { measurePrices, KPI as PRICES } from './plans-price.mjs';
import { measureTrials, KPI as TRIALS } from './plans-trials.mjs';

export const MEASURES = {
  ...OFFER_MEASURES,
  [PRICES]: measurePrices,
  [TRIALS]: measureTrials,
  [PLACES]: measurePlaces,
  [GRANTS]: measureGrants,
};

/** Which KPIs the arguments name, all without `--only`; `KOF1` is short for the id with the track. */
export function wanted(argv) {
  const all = Object.keys(MEASURES);
  const at = argv.indexOf('--only');
  if (at < 0) return all;
  const asked = argv[at + 1];
  const id = all.find((known) => known === asked || known.split('-')[1] === asked);
  if (!id) throw new Error(`--only takes one of ${all.join(', ')}, not ${asked}`);
  return [id];
}

if (isMain(import.meta.url)) {
  let exit = 0;
  for (const id of wanted(process.argv)) exit = (await MEASURES[id](process.argv)) || exit;
  process.exit(exit);
}
