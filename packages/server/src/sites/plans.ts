// The loader `plans.current` (track TWS15; autobuild/SPEC.md W1 to W6, Q45.1501 to Q45.1504): what the
// platform sells at this moment, for the part `plans` on the site of the company that owns it. The
// terms come from ../plan-terms, as those of `signup.terms` do, asked without an address: what the page
// says is what signup answers to the link beside it.
//
// Three things are kept apart. What is not sold now has no card: a plan nobody can pay for, an offer
// whose own price cannot be sold. What is sold at a price this process cannot say (a plan sold by its
// Stripe lookup key, no mode set, a price that could not be read) has a card without one. And when
// the platform does not answer in time there are no cards, only the way to signup. No price is ever
// taken from an earlier reading: nothing is kept once a reading has ended.
//
// The other companies' websites ask the platform on the same two connections. So every statement of
// every reading goes through `inTurn`, one at a time in the whole process, and when the tables of plans
// hang, the other connection still answers for everybody else. After a statement that had no answer in
// its time nothing is asked for a while: the forms of the other websites need the connection, too.
import { type PlatformApi, PlatformTimeout, platformApi } from '@erp/db';
import {
  isCleanText,
  LANGUAGE_PATTERN,
  type PlansCurrent,
  plansCurrentSchema,
  type Text,
} from '@erp/site';
import { z } from 'zod';
import { platformAppHost } from '../domain.ts';
import { onceAtATime } from '../middleware/cache.ts';
import {
  choiceOf,
  type PriceRead,
  priceOfLine,
  SEATS_MAX,
  soldTo,
  termsOf,
} from '../plan-terms/index.ts';
import { localEnvironment } from '../tenant-payments/config.ts';
import { entitlementsOf, STAFF_ENTITLEMENT } from './entitlements.ts';
import type { SiteLoader } from './loaders.ts';

/** How long one reading may take, below what a page waits for a loader (`SITE_LOADER_WAIT_MS`). */
export const PLANS_WAIT_MS = 2_500;

/**
 * The longest one statement takes. It has its connection from the share of the door, whose counts
 * wait behind it, and all those of one form have 1.5 s together (`TABLE_MS`): a form of another
 * website still passes behind one such statement, but not behind two.
 */
const STATEMENT_MS = 1_000;

/** How long nothing is asked after a statement that took longer; the page then has no cards. */
export const PLANS_REST_MS = 5_000;

type Card = PlansCurrent['cards'][0];
/** A plan, and the code of an offer if the document names one. */
type Item = { plan: string; offer: string | null };
type PlansApi = Pick<
  PlatformApi,
  | 'plans_public'
  | 'plan_by_offer'
  | 'trial_offer_resolve'
  | 'offer_get'
  | 'offer_price'
  | 'plan_prices_in_use'
>;

/** What the loader reads of the section, whose content nobody checked when it is shown. */
const contentSchema = z.object({
  items: z.array(z.object({ plan: z.string(), offer: z.string().nullable() })).max(12),
});

const told = new Set<string>();
/** A setting that is missing is told once in the life of the process, not at every visit. */
function tellOnce(line: string): void {
  if (told.has(line)) return;
  told.add(line);
  console.error(line);
}

/** What kind of failure it was; its words may hold values. */
function kindOf(error: unknown): string {
  const code: unknown = (error as { code?: unknown } | null)?.code;
  if (typeof code === 'string') return code;
  return error instanceof Error ? error.name : 'unknown';
}

/**
 * The mode whose price lines are shown: true is real money. This process has no Stripe key that would
 * say it, so a setting that is no secret does. Null: nobody said it, and no price is shown.
 */
export function planPricesMode(env: NodeJS.ProcessEnv = process.env): boolean | null {
  const mode = env.PLAN_PRICES_MODE?.trim();
  if (mode === 'live' || mode === 'test') return mode === 'live';
  return localEnvironment(env) ? false : null;
}

/** A price that is not known, which is not "no price". */
const AWAY: PriceRead = { choice: null, price: null, away: true };

/** The statement sent last, whichever reading it is of; fulfilled once it holds no connection. */
let before: Promise<void> = Promise.resolve();

/** Until when nothing is asked, by `performance.now()`. */
let restsUntil = 0;
/** The refusal meanwhile. It is not told to the log: the statement that began the rest was. */
const RESTS = new Error('the plans are not asked for now');

/**
 * Asks when every statement before this one has ended; nothing more is asked after `end`, nor for
 * `PLANS_REST_MS` after a statement that had no answer in its time. Who waits here for longer than
 * `end` is not answered: the reading has ended without it (`readNow`).
 */
async function inTurn<T>(end: AbortSignal, ask: () => Promise<T>): Promise<T> {
  const check = (): void => {
    end.throwIfAborted();
    if (performance.now() < restsUntil) throw RESTS;
  };
  check();
  const mine = before.then(() => {
    check();
    return ask();
  });
  before = mine.then(
    () => {},
    (error) => {
      if (!(error instanceof PlatformTimeout)) return;
      restsUntil = performance.now() + PLANS_REST_MS;
      return error.released;
    },
  );
  return mine;
}

/** The platform as one reading asks it: the list of plans once, and nothing more after its end. */
function askedUntil(end: AbortSignal): PlansApi {
  const platform = platformApi(undefined, undefined, { limitMs: STATEMENT_MS, strangers: true });
  const within =
    <A extends unknown[], T>(ask: (...args: A) => Promise<T>) =>
    (...args: A): Promise<T> =>
      inTurn(end, () => ask(...args));
  let plans: ReturnType<PlansApi['plans_public']> | undefined;
  return {
    plans_public: () => {
      plans ??= within(platform.plans_public)();
      return plans;
    },
    plan_by_offer: within(platform.plan_by_offer),
    trial_offer_resolve: within(platform.trial_offer_resolve),
    offer_get: within(platform.offer_get),
    offer_price: within(platform.offer_price),
    plan_prices_in_use: within(platform.plan_prices_in_use),
  };
}

/** One reading: the platform, the mode of the prices, and when it is over. */
interface Reading {
  api: PlansApi;
  livemode: boolean | null;
  end: AbortSignal;
}

/** The price by our lines alone, as signup names it. One that cannot be read takes no card away. */
async function priceOf(reading: Reading, planKey: string, offerId?: string): Promise<PriceRead> {
  const { api, livemode, end } = reading;
  if (livemode === null) return AWAY;
  try {
    const { choice, of } = await choiceOf(api, planKey, offerId, livemode);
    const price = choice?.by === 'line' ? priceOfLine(choice.line) : null;
    return { choice, price, away: choice?.by === 'lookup', ...of };
  } catch (error) {
    if (!end.aborted && error !== RESTS)
      console.error(`sites: the price of a plan was not read (${kindOf(error)})`);
    return AWAY;
  }
}

/**
 * The terms for a visitor nobody knows, with the fewest seats they can be had for; null: not sold so.
 * The refusal names the seats: first the plan's fewest, then as many as an offer with a card allows. An
 * offer for the whole plan that allows more than the plan sells leaves no number: signup finds it without
 * a code as well, so the plan is sold to nobody and has no card.
 */
async function termsNow(reading: Reading, { plan: planKey, offer: code }: Item) {
  let seats = 1;
  for (let round = 0; round < 3; round += 1) {
    const asked = { planKey, code, seats, withoutOffer: false };
    const sold = await soldTo(reading.api, '', asked);
    if (!('refused' in sold)) {
      const terms = await termsOf(sold, { seats, named: true }, (plan, _pays, offerId) =>
        priceOf(reading, plan, offerId),
      );
      return 'refused' in terms ? null : terms;
    }
    const { path, code: why, message } = sold.refused;
    if (path !== 'seats' || why === 'too_many') return null;
    seats = Number(message);
    if (seats > SEATS_MAX) return null;
  }
  return null;
}

/** Words of staff without the languages a page has no name for: one would make all cards unread. */
const wordsOf = (text: Text): Text =>
  Object.fromEntries(
    Object.entries(text).filter(
      ([language, words]) => LANGUAGE_PATTERN.test(language) && isCleanText(words),
    ),
  );

/** The card of a plan, with the offer while it gives something; null: it is not sold now. */
async function cardOf(reading: Reading, item: Item): Promise<Card | null> {
  const terms = await termsNow(reading, item);
  // A code that gives nothing leaves the card and the link; then the plan stands for itself.
  if (item.offer !== null && (terms === null || terms.codeUnused)) {
    return cardOf(reading, { plan: item.plan, offer: null });
  }
  if (terms === null) return null;
  const { plan, offer, price, seats, after } = terms;
  const paysNow = offer === null || offer.cardRequired;
  if (price === null && !terms.priceUnknown && (terms.unsold || paysNow)) return null;
  const next = after && 'title' in after ? after.title : undefined;
  const made = plansCurrentSchema.safeParse({
    cards: [
      {
        key: plan.key,
        name: plan.name,
        description: wordsOf(plan.description),
        seats,
        price,
        offer: offer && {
          days: offer.days,
          cardRequired: offer.cardRequired,
          title: offer.title ? wordsOf(offer.title) : null,
          description: offer.description ? wordsOf(offer.description) : null,
          leavesOut: offer.featuresOff.length > 0,
          seats: offer.limits.seats,
          records: offer.limits.records,
          someKinds: offer.kinds !== undefined,
        },
        after: after && { kind: after.kind, title: next ? wordsOf(next) : null },
        seller: terms.seller ?? null,
        link: { plan: plan.key, offer: item.offer, seats },
      },
    ],
  });
  const card = made.success ? made.data.cards[0] : undefined;
  if (card !== undefined) return card;
  console.error('sites: a plan is left out, because a page cannot show what it holds');
  return null;
}

/** The cards in the order of the document; without items, every public plan in the order of staff. */
async function cardsOf(reading: Reading, named: readonly Item[]): Promise<Card[]> {
  const items =
    named.length > 0
      ? named
      : (await reading.api.plans_public()).map(({ key }) => ({ plan: key, offer: null }));
  const cards: (Card | null)[] = [];
  for (const item of items) cards.push(await cardOf(reading, item));
  // A plan named with a code and without one is the same card twice once the code gives nothing.
  const links = new Set<string>();
  return cards.filter((card): card is Card => {
    const link = JSON.stringify(card?.link);
    if (card === null || links.has(link)) return false;
    links.add(link);
    return true;
  });
}

async function readNow(items: readonly Item[]): Promise<PlansCurrent> {
  const over = new AbortController();
  const end = over.signal;
  const late = new Promise<never>((_, reject) => {
    end.addEventListener('abort', () => reject(end.reason));
  });
  const timer = setTimeout(
    () => over.abort(new DOMException('the plans took too long', 'TimeoutError')),
    PLANS_WAIT_MS,
  );
  try {
    const reading = { api: askedUntil(end), livemode: planPricesMode(), end };
    return { cards: await Promise.race([cardsOf(reading, items), late]) };
  } catch (error) {
    if (error !== RESTS) console.error(`sites: the plans were not read (${kindOf(error)})`);
    return { cards: [] };
  } finally {
    clearTimeout(timer);
    // What is still on its way asks nothing more.
    over.abort();
  }
}

/** Visits at the same moment share a reading, never one that began longer ago than it may take. */
const reading = onceAtATime<PlansCurrent>(PLANS_WAIT_MS);

export const plansLoader: SiteLoader = {
  live: true,
  async load(site, section): Promise<PlansCurrent | null> {
    // Before anything of the platform is read, whoever let the section through.
    if (!entitlementsOf(site.features).includes(STAFF_ENTITLEMENT)) return null;
    const content = contentSchema.safeParse(section.content);
    if (!content.success) return null;
    if (platformAppHost() === '') {
      tellOnce('sites: APP_DOMAIN is not set: the plans are shown without a link to signup');
    }
    if (planPricesMode() === null) {
      tellOnce('sites: PLAN_PRICES_MODE is neither live nor test: the plans have no price');
    }
    const { items } = content.data;
    return reading(JSON.stringify(items), () => readNow(items));
  },
};
