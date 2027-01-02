// The child of KWS26 (./kws26.mjs): `node --import tsx tools/kpi/sites/kws26-child.ts <json>` with
// `{ visits, seed, plant }`, its environment pointed at the measurement's own database. It serves the
// sites of the platform's owner by the real site app and signup by the real client API, lets the visitors
// come, and sends `{ result }` to the process that started it: what was different, and what was seen.
import { AsyncLocalStorage } from 'node:async_hooks';
import { withConn } from '../../../packages/db/src/testing.ts';
import { findOrCreateUser } from '../../../packages/server/src/auth/index.ts';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { registerSites } from '../../../packages/server/src/sites/index.ts';
import { siteRoutes } from '../../../packages/server/src/sites/routes.ts';
import { signInAs, testApp } from '../../../packages/server/src/testing.ts';
import { billingRig } from '../../../packages/server/test/billing/support.ts';
import { APP_HOST, unique } from '../../../packages/server/test/request-path/support.ts';
import {
  madeAssets,
  onlineSite,
  SITES,
} from '../../../packages/server/test/sites/serve-support.ts';
import { setFeatures } from '../../../packages/server/test/sites/support.ts';
import { clientAddresses } from '../../../packages/server/test/support/client-address.ts';
import { STAFF_EXAMPLE } from '../../../packages/site/src/examples/index.ts';
import type { SiteDoc } from '../../../packages/site/src/index.ts';
import { randomOf } from './kws9-plan.mjs';
import { differences } from './kws26-judge.mjs';
import { LANES, TURNS_A_SITE, turnsOf } from './kws26-plan.mjs';
import { readPlans } from './kws26-read.mjs';
import { changeOne, makeSlots, openSlots, retire, type Slot } from './kws26-world.ts';

const { visits, seed, plant } = JSON.parse(process.argv[2] ?? '{}') as {
  visits: number;
  seed: number;
  plant: 'mode' | 'link' | 'page' | 'kept' | null;
};
// Nobody is left to hear the result.
process.once('disconnect', () => process.exit(1));

type Language = 'en' | 'sv';
type Page = ReturnType<typeof readPlans>;
interface Lane {
  random: () => number;
  slots: Slot[];
  host: string;
  /** The last page with a price in each language, for the fault `kept`. */
  before: Partial<Record<Language, string>>;
}
interface Visit {
  /** Its place among all the visits. */
  at: number;
  language: Language;
  page: Page;
  /** The site said that it could not read something, though the platform was there. */
  slow: boolean;
}

// ---------- the platform, the site app and the client API ----------

const rig = await billingRig();
process.env.STRIPE_MOCK_URL = rig.mock.url;
process.env.SITES_DOMAIN = SITES;
process.env.SITES_RISK_CHECK = 'stand-in';
// The fault `mode`: the site is told that the prices of real money hold, signup sells those of a test.
process.env.PLAN_PRICES_MODE = plant === 'mode' ? 'live' : 'test';
registerSites();
const assets = madeAssets();
const errors: unknown[] = [];
const site = createSiteApp({
  routes: siteRoutes({ assets: () => assets }),
  assets,
  reportError: (error) => void errors.push(error),
});
const signup = testApp();

/** What the loader says when it could not read: of the visit it was reading for. */
const reading = new AsyncLocalStorage<{ away: boolean; slow: boolean }>();
const say = console.error;
console.error = (...words: unknown[]) => {
  const visit = reading.getStore();
  if (
    !visit ||
    !/^sites: the (?:plans|price of a plan) (?:were|was) not read/.test(`${words[0]}`)
  ) {
    return say(...words);
  }
  if (!visit.away) visit.slow = true;
};

const migrator = (text: string) => withConn('migrator', 'platform', (c) => c.query(text));
/** What the site asks the platform with, by what is away (`AWAY` in ./kws26-plan.mjs). */
const CALLS: Record<string, string[]> = {
  prices: ['plan_prices_in_use(text, bool)', 'offer_price(uuid)'],
  plans: ['plans_public()'],
  offers: ['trial_offer_resolve(text, text, text)'],
};
/** Runs `work` while the platform refuses these calls, or lets those who ask for offers wait. */
async function without<T>(away: string | null, work: () => Promise<T>): Promise<T> {
  if (away === null) return work();
  if (away === 'late') {
    return withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query('lock table platform.trial_offers in access exclusive mode');
      try {
        return await work();
      } finally {
        await c.query('rollback');
      }
    });
  }
  const calls = (CALLS[away] ?? []).map((call) => `platform_api.${call}`).join(', ');
  await migrator(`revoke execute on function ${calls} from erp_client`);
  try {
    return await work();
  } finally {
    await migrator(`grant execute on function ${calls} to erp_client`);
  }
}

// ---------- the sites ----------

const ownerSite = await onlineSite(docWith([]));
const owner = ownerSite.t;
await setFeatures(owner.tenantId, { 'sites.plans': true, staff: true });

/** The site of the platform's owner, whose page `/plans` names these; none: every public plan. */
function docWith(items: { plan: string; offer: string | null }[]): SiteDoc {
  const doc = structuredClone(STAFF_EXAMPLE.doc) as SiteDoc;
  for (const section of doc.pages.find(({ path }) => path === '/plans')?.sections ?? []) {
    if (section.part === 'plans') (section.content as { items: unknown }).items = items;
  }
  return doc;
}
async function open(lane: Lane): Promise<void> {
  if (lane.slots.length > 0) await retire(lane.slots);
  lane.slots = await makeSlots(rig, lane.random);
  await openSlots(lane.slots, lane.random);
  const items = lane.slots.map(({ plan, code }) => ({ plan: plan.key, offer: code }));
  const made = await onlineSite(docWith(items), { t: owner });
  lane.host = made.host;
  lane.before = {};
}

const get = async (host: string, language: Language): Promise<string> => {
  const path = language === 'en' ? '/plans' : `/${language}/plans`;
  const answer = await site.fetch(new Request(`https://${host}${path}`));
  const kept = answer.headers.get('cache-control');
  if (answer.status !== 200 || kept !== 'no-store') {
    throw new Error(`${path} was answered ${answer.status}, cache-control ${kept}`);
  }
  return answer.text();
};

// ---------- people ----------

/** As many questions one person asks at most: signup lets nobody name more than 20 codes a minute. */
const ASKS_EACH = 15;
const addressOf = clientAddresses('others');
let people = 0;
let asker: { left: number; cookie: Promise<string>; address: string } | null = null;
/** Signs somebody new in, from their own address as through our proxy: codes are counted by address. */
async function signedIn(address: string): Promise<string> {
  const email = `${unique('kws26')}@example.test`;
  await findOrCreateUser(email);
  const from = (request: Request) => {
    request.headers.set('x-forwarded-for', address);
    return signup.fetch(request);
  };
  return (await signInAs(email, APP_HOST, { ...signup, fetch: from })).cookie;
}
/** What `signup.terms` answers to the query of a link, asked as the signup page does. */
async function termsOf(link: string): Promise<{ status: number; data: never }> {
  if (!asker || asker.left === 0) {
    people += 1;
    const address = addressOf();
    asker = { left: ASKS_EACH, cookie: signedIn(address), address };
  }
  const me = asker;
  me.left -= 1;
  const { plan, offer, seats } = Object.fromEntries(new URL(link).searchParams);
  const input = { planKey: plan, offer, ...(seats ? { seats: Number(seats) } : {}) };
  const answer = await signup.fetch(
    new Request(`https://${APP_HOST}/api/rpc/signup/terms`, {
      method: 'POST',
      headers: {
        ...{ origin: `https://${APP_HOST}`, 'content-type': 'application/json' },
        ...{ cookie: await me.cookie, 'x-forwarded-for': me.address },
      },
      body: JSON.stringify({ json: input }),
    }),
  );
  const { json } = (await answer.json()) as { json: never };
  if (JSON.stringify(json).includes('too_many_tries')) throw new Error('a person asked too often');
  return { status: answer.status, data: json };
}

// ---------- what is counted ----------

const count = (of: Record<string, number>, name: string, by = 1) => {
  of[name] = (of[name] ?? 0) + by;
};
const result = {
  visits: 0,
  priced: 0,
  cards: 0,
  prices: 0,
  unread: 0,
  slow: 0,
  people: 0,
  languages: {} as Record<string, number>,
  away: {} as Record<string, number>,
  changes: {} as Record<string, number>,
  shown: {} as Record<string, number>,
  different: {} as Record<string, number>,
  found: [] as number[],
  planted: (plant === 'mode' ? null : []) as number[] | null,
  examples: [] as string[],
};
function showed({ price, days, card }: Page['cards'][0]): void {
  const { shown } = result;
  if (price)
    for (const what of [price.currency, price.interval, price.tax]) count(shown, `${what}`);
  else count(shown, 'no price');
  count(shown, days === null ? 'no offer' : days === 'endless' ? 'no end' : 'free days');
  if (card !== null) count(shown, card ? 'with a card' : 'without a card');
}

// ---------- the faults that are planted ----------

/** One visit in so many gets the fault, as soon as its page has what the fault needs. */
const PLANT_EVERY = 25;
let sincePlant = 0;
/** The HTML with the fault, if it is this visit's turn. */
function spoil(html: string, at: number, { lane, language, away }: Coming): string {
  if (!lane || !result.planted) return html;
  let bad = html;
  if (plant === 'kept') {
    // Somebody kept the page, and shows it while the platform cannot be asked.
    if (away === null) return html;
    bad = lane.before[language] ?? html;
  } else {
    sincePlant += 1;
    if (away !== null || sincePlant < PLANT_EVERY) return html;
    if (plant === 'page') {
      // The last digit of the first price.
      bad = html.replace(
        /(class="amount">[^<]*?)(\d)(\D*<)/,
        (_, before, digit, after) => `${before}${(Number(digit) + 1) % 10}${after}`,
      );
    } else if (plant === 'link') {
      // The code gets lost; not that of a plan that has an offer for everybody, which may be the same.
      const coded = lane.slots.find(({ whole, code }) => !whole && html.includes(`offer=${code}`));
      if (coded) bad = html.replace(`&amp;offer=${coded.code}`, '');
    }
    if (bad !== html) sincePlant = 0;
  }
  if (bad !== html) result.planted.push(at);
  return bad;
}

// ---------- the turns ----------

interface Coming {
  lane: Lane | null;
  language: Language;
  away: string | null;
}
async function visit(coming: Coming): Promise<Visit> {
  const at = result.visits;
  result.visits += 1;
  const { lane, language, away } = coming;
  const mine = { away: away !== null, slow: false };
  const html = await reading.run(mine, () => get(lane?.host ?? ownerSite.host, language));
  const page = readPlans(spoil(html, at, coming), language);
  if (lane && away === null && page.prices > 0) lane.before[language] = html;
  return { at, language, page, slow: mine.slow };
}

/** Follows the link of each card, when the platform is there again. */
async function follow({ at, language, page, slow }: Visit, away: string | null) {
  const { cards, prices, problems } = page;
  count(result.languages, language);
  if (away !== null) count(result.away, away);
  if (slow) result.slow += 1;
  const fields = problems.map(() => 'words');
  const said = [...problems];
  let unread = away === null ? 0 : prices;
  for (const card of cards) {
    const answer = await termsOf(card.link);
    // Signup names a seller for a price that is a line of ours; one by lookup key only Stripe knows.
    const { price, seller } = answer.data as { price?: object | null; seller?: string };
    const byKey = Boolean(price) && seller === undefined;
    // What the site cannot read it cannot say, whatever it shows; on a slow one it may be missing.
    const unreadable = away !== null || byKey;
    if (away === null && byKey && card.price) unread += 1;
    if (!unreadable && card.price) result.prices += 1;
    const read = unreadable ? { ...card, price: null } : card;
    const mine = differences(read, answer, unreadable || slow);
    if (mine.length > 0) {
      said.push(
        `${mine.join(', ')}: ${JSON.stringify(card)}, signup ${answer.status} ${JSON.stringify(price)}`,
      );
    }
    fields.push(...mine);
    showed(card);
  }
  result.cards += cards.length;
  if (away === null && prices > 0) result.priced += 1;
  result.unread += unread;
  for (const field of fields) count(result.different, field);
  if (fields.length > 0 || unread > 0) {
    result.found.push(at);
    if (result.examples.length < 3) {
      result.examples.push(`visit ${at} (${language}): ${said.join('; ') || 'a price'}`);
    }
  }
}

try {
  const lanes = Array.from({ length: LANES }, (_, at): Lane => {
    return { random: randomOf(seed + 1 + at), slots: [], host: '', before: {} };
  });
  const listRandom = randomOf(seed + 1 + LANES);
  const languageOf = (random: () => number): Language => (random() < 0.5 ? 'en' : 'sv');
  for (const [turn, { away, lanes: used, list }] of turnsOf({ visits, seed }).entries()) {
    const now = lanes.slice(0, used);
    // Everything that changes is changed before anybody looks.
    await Promise.all(
      now.map(async (lane) => {
        if (turn % TURNS_A_SITE === 0) await open(lane);
        for (let left = lane.random() < 0.4 ? 2 : 1; left > 0; left -= 1) {
          count(result.changes, await changeOne(lane.slots, lane.random));
        }
      }),
    );
    const coming = now.map((lane): Coming => ({ lane, language: languageOf(lane.random), away }));
    if (list) coming.push({ lane: null, language: languageOf(listRandom), away });
    const seen = await without(away, () => Promise.all(coming.map(visit)));
    await Promise.all(seen.map((one) => follow(one, away)));
    if (errors.length > 0) throw errors[0];
  }
  result.people = people;
  await rig.close();
  process.send?.({ result }, () => process.exit(0));
} catch (error) {
  say(`kws26-child: ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
}
