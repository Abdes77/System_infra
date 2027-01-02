// KWS26 (./kws26.mjs), the pure part: how many visits at once, and in which turns the platform is out of
// reach, made from one seed. Nothing here reads a clock, a database or `Math.random`.
import { randomOf } from './kws9-plan.mjs';

export const SEED = 20270102;
export const VISITS = 1_000;
/** Sites that are visited at the same time; each has plans and offers of its own. */
export const LANES = 10;
/** As many turns a site stands, then another one with new plans takes its place. */
export const TURNS_A_SITE = 25;
/** In one turn of so many the platform is out of reach, in one the list of every plan is visited too. */
const ROUND = 10;

/**
 * What of the platform the site cannot read while the visitors of a turn are there: the prices alone,
 * the list of the plans, the offers; `late`: the offers are not refused, they do not come.
 */
export const AWAY = ['prices', 'plans', 'offers', 'prices', 'late'];

/**
 * The turns of a run: `{ away, lanes, list }`, of `away` null when everything can be read, `lanes` the
 * number of sites visited, `list` whether the page of every public plan is visited beside them. Together
 * exactly `visits` visits.
 */
export function turnsOf({ visits = VISITS, seed = SEED } = {}) {
  const random = randomOf(seed);
  const turns = [];
  let out = 0;
  let list = 0;
  for (let left = visits, at = 0; left > 0; at += 1) {
    const turn = at % ROUND;
    if (turn === 0) {
      // Two different turns, and never the first, in which nothing was changed yet.
      out = 1 + Math.floor(random() * (ROUND - 1));
      list = 1 + ((out + Math.floor(random() * (ROUND - 2))) % (ROUND - 1));
    }
    const lanes = Math.min(LANES, left);
    left -= lanes;
    const more = turn === list && left > 0;
    if (more) left -= 1;
    const away = turn === out ? (AWAY[Math.floor(at / ROUND) % AWAY.length] ?? null) : null;
    turns.push({ away, lanes, list: more });
  }
  return turns;
}
