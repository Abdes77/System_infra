// KWS26 (./kws26.mjs): what of a card differs from the answer of `signup.terms` to its link, and the
// verdict of a run.
import { VISITS } from './kws26-plan.mjs';

/**
 * What is compared. `plan`: another plan, or none, is behind the link; `words`: not understood; `left out`:
 * signup sells what the page does not show; `staff`: signup does not say what staff sell, and the page,
 * which has its terms from the same code, would say the same wrong thing; `not read`: the site failed to
 * read what it could have read.
 */
export const FIELDS = [
  ...['amount', 'currency', 'interval', 'tax', 'days', 'card'],
  ...['plan', 'words', 'left out', 'staff', 'not read'],
];
/** What the pages of a whole run have to have shown, or it did not measure what it says. */
export const SHOWN = [
  ...['eur', 'usd', 'sek', 'jpy', 'kwd', 'huf', 'month', 'year', 'exclusive', 'inclusive'],
  ...['free days', 'no end', 'with a card', 'without a card', 'no offer', 'no price'],
  'own price',
];
/** Of so many of the visits a page has to have a price. */
const PRICED = 0.6;
/** A site that is late shows no plan, which is no difference; of so many visits at most. */
const SLOW = 0.02;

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
  return [...OF_PRICE.filter((field) => card.price[field] !== price[field]), ...fields];
}

const OF_PRICE = ['amount', 'currency', 'interval', 'tax'];
/** Whether signup answered (`data`) what staff sell: `{ price, offer }`, `soldBy` of ./kws26-world.ts. */
export function saysAsSold({ price, offer, seller }, sold) {
  const sameOffer = ['days', 'cardRequired'].every((name) => offer?.[name] === sold.offer?.[name]);
  // Signup names a seller for a price that is a line of ours.
  if (sold.price === 'by key') return sameOffer && price !== null && seller === undefined;
  return sameOffer && OF_PRICE.every((name) => price?.[name] === sold.price?.[name]);
}

/** Whether these terms (the `data` of a 200) can be had: paid for, or begun without a card. */
export const canBeHad = ({ price, offer, unsold }) =>
  price !== null || (Boolean(offer) && !offer.cardRequired && !unsold);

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
  if (result.slow > visits * SLOW) {
    throw new Error(`the site was too slow at ${result.slow} of ${visits} visits (${run})`);
  }
  if (found.length === 0) {
    if (priced < visits * PRICED) {
      throw new Error(`only ${priced} of ${visits} visits saw a price (${run})`);
    }
    const unseen = SHOWN.filter((name) => !shown[name]);
    if (visits >= VISITS && unseen.length > 0) {
      throw new Error(`no page showed: ${unseen.join(', ')} (${run})`);
    }
    const unmet = Object.keys(result.met).filter((kind) => result.met[kind] === 0);
    if (visits >= VISITS && unmet.length > 0) {
      throw new Error(`no visit with a price came after: ${unmet.join(', ')} (${run})`);
    }
  }
  const { languages, cards, prices, away, slow, changes, met, asked, people } = result;
  return {
    value: { differences: differ, unread, visits, priced },
    pass: found.length === 0,
    detail: `${number(priced)} visits with a price (${listed(languages)}), ${number(cards)} links followed by ${people} people, ${number(prices)} prices compared, ${number(asked)} times signup was asked for what a page did not show; platform out of reach at ${sum(away)} visits (${listed(away)}), too slow at ${slow} more; ${number(sum(changes))} changes in between (${listed(changes)}), met by visits with a price: ${listed(met)}; shown: ${listed(shown)}${faults}; ${run}`,
    reading:
      visits === VISITS
        ? `${differ} differences and ${unread} prices that could not be read, in ${number(visits)} visits`
        : null,
  };
}
