// KWS26 (./kws26.mjs): what of a card differs from the answer of `signup.terms` to its link, and the
// verdict of a run.
import { VISITS } from './kws26-plan.mjs';

/** What is compared. `plan`: another plan, or none, is behind the link; `words`: not understood. */
export const FIELDS = [
  ...['amount', 'currency', 'interval', 'tax', 'days', 'card'],
  ...['plan', 'words'],
];
/** What the pages of a whole run have to have shown, or it did not measure what it says. */
export const SHOWN = [
  ...['eur', 'usd', 'sek', 'jpy', 'kwd', 'huf', 'month', 'year', 'exclusive', 'inclusive'],
  ...['free days', 'no end', 'with a card', 'without a card', 'no offer', 'no price'],
];
/** Of so many of the visits a page has to have a price. */
const PRICED = 0.6;

/**
 * The fields in which a card (`readPlans`) is not what signup answers: `{ status, data }` of
 * `signup.terms`. `unsaid`: the site could not read the price, so a card without one is right.
 */
export function differences(card, { status, data }, unsaid = false) {
  if (status !== 200 || data.plan.name !== card.name) return ['plan'];
  const { price, offer } = data;
  const told = {
    days: offer ? (offer.days ?? 'endless') : null,
    card: offer ? offer.cardRequired : null,
  };
  const fields = ['days', 'card'].filter((field) => card[field] !== told[field]);
  if (card.price === null) return price === null || unsaid ? fields : ['amount', ...fields];
  if (price === null) return ['amount', ...fields];
  const ofPrice = ['amount', 'currency', 'interval', 'tax'];
  return [...ofPrice.filter((field) => card.price[field] !== price[field]), ...fields];
}

const number = (value) => value.toLocaleString('en');
const listed = (counts) =>
  Object.entries(counts)
    .map(([name, count]) => `${name} ${number(count)}`)
    .join(', ');
const sum = (counts) => Object.values(counts).reduce((all, one) => all + one, 0);

/**
 * The answer of the measurement. `found` are the visits with a difference or with a price that could not
 * be read; `planted` those a fault was planted in, null when it was planted in all of them. Throws when
 * too few pages had a price, when a run of the whole size did not show what it has to, and when a
 * planted fault was not found where it was planted.
 */
export function judge(result, { visits, seed, plant = null, seconds }) {
  const { priced, different, unread, found, planted, shown, examples } = result;
  if (result.visits !== visits) throw new Error(`${result.visits} visits, not ${visits}`);
  const differ = sum(different);
  const faults =
    found.length === 0
      ? ''
      : `; differences ${listed(different)}; prices shown that could not be read ${unread}; for example ${examples.join(' / ')}`;
  const run = `seed ${seed}; ${seconds} s`;
  if (plant !== null) {
    const missed = planted?.filter((visit) => !found.includes(visit)) ?? [];
    const strays = planted === null ? [] : found.filter((visit) => !planted.includes(visit));
    if (found.length === 0 || missed.length > 0 || strays.length > 0) {
      throw new Error(
        `the fault planted as "${plant}" was not found as it was planted: ${planted?.length ?? 'all'} visits planted, ${found.length} found, ${missed.length} missed, ${strays.length} elsewhere (${run})`,
      );
    }
    return {
      value: { found: found.length },
      pass: false,
      detail: `the fault planted as "${plant}" was found: ${planted?.length ?? 'all'} of ${visits} visits planted, ${found.length} found${faults}; ${run}`,
      reading: null,
    };
  }
  if (found.length === 0) {
    if (priced < visits * PRICED) {
      throw new Error(`only ${priced} of ${visits} visits saw a price (${run})`);
    }
    const unseen = SHOWN.filter((name) => !shown[name]);
    if (visits >= VISITS && unseen.length > 0) {
      throw new Error(`no page showed: ${unseen.join(', ')} (${run})`);
    }
  }
  const { languages, cards, prices, away, slow, changes, people } = result;
  return {
    value: { differences: differ, unread, visits, priced },
    pass: found.length === 0,
    detail: `${number(priced)} visits with a price (${listed(languages)}), ${number(cards)} links followed by ${people} people, ${number(prices)} prices compared; platform out of reach at ${sum(away)} visits (${listed(away)}), too slow at ${slow} more; ${number(sum(changes))} changes in between (${listed(changes)}); shown: ${listed(shown)}${faults}; ${run}`,
    reading:
      visits === VISITS
        ? `${differ} differences and ${unread} prices that could not be read, in ${number(visits)} visits`
        : null,
  };
}
