// The child of KWS26 (./kws26.mjs): `node --import tsx tools/kpi/sites/kws26-child.ts <json>` with
// `{ visits, seed, plant }`, its environment pointed at the measurement's own database. It serves the
// sites of the platform's owner by the real site app and signup by the real client API, lets the visitors
// come, and sends `{ result }` to the process that started it: what was different, and what was seen.
import { AsyncLocalStorage } from 'node:async_hooks';
import { withConn } from '../../../packages/db/src/testing.ts';
import { findOrCreateUser } from '../../../packages/server/src/auth/index.ts';
import { createSiteApp } from '../../../packages/server/src/sites/app.ts';
import { registerSites } from '../../../packages/server/src/sites/index.ts';
import { PLANS_REST_MS } from '../../../packages/server/src/sites/plans.ts';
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
import { canBeHad, differences, saysAsSold } from './kws26-judge.mjs';
import { LANES, TURNS_A_SITE, turnsOf } from './kws26-plan.mjs';
import { readPlans } from './kws26-read.mjs';
import {
  changeOne,
  KINDS,
  makeSlots,
  openSlots,
  retire,
  type Slot,
  soldBy,
} from './kws26-world.ts';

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
  /** What was changed since the visit before. */
  changed: string[];
  /** The last page with a price in each language, for the fault `kept`. */
  before: Partial<Record<Language, string>>;
}
interface Visit {
  /** Its place among all the visits. */
  at: number;
  language: Language;
  page: Page;
  /** The platform was there, and the site waited no longer for it. */
  slow: boolean;
  /** The platform was there, and the site failed to read it: what failed. */
  failed: string[];
}
/** What a link asks for, and what the site was told to show. */
interface Asked {
  plan: string;
  offer: string | null;
  seats?: number;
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
const reading = new AsyncLocalStorage<{ away: boolean; slow: boolean; failed: string[] }>();
const say = console.error;
console.error = (...words: unknown[]) => {
  const visit = reading.getStore();
  const failed = /^sites: the (?:plans were|price of a plan was) not read \(.*\)/.exec(
    `${words[0]}`,
  )?.[0];
  if (!visit || failed === undefined) return say(...words);
  if (visit.away) return;
  // Only the deadline of the reading is time; anything else would hide a fault as slowness.
  if (failed === 'sites: the plans were not read (TimeoutError)') visit.slow = true;
  else visit.failed.push(failed);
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
/** The query of a link, as the signup page reads it. */
function askedBy(link: string): Asked {
  const { plan = '', offer, seats } = Object.fromEntries(new URL(link).searchParams);
  return { plan, offer: offer ?? null, ...(seats ? { seats: Number(seats) } : {}) };
}
/** What `signup.terms` answers, asked as the signup page does. */
async function termsOf({ plan, offer, seats }: Asked): Promise<{ status: number; data: never }> {
  if (!asker || asker.left === 0) {
    people += 1;
    const address = addressOf();
    asker = { left: ASKS_EACH, cookie: signedIn(address), address };
  }
  const me = asker;
  me.left -= 1;
  const input = { planKey: plan, ...(offer ? { offer } : {}), ...(seats ? { seats } : {}) };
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

interface Terms {
  price: object | null;
  offer: { id: string; cardRequired: boolean } | null;
  seller?: string;
  codeUnused?: true;
}
interface Refused {
  data: { issues: { path: string; code: string; message?: string }[] };
}
/**
 * Whether signup sells this, with the fewest users it asks for; null: the plan is refused, or the code
 * gives nothing.
 */
async function isSold({ plan, offer }: Asked): Promise<boolean | null> {
  let seats = 1;
  for (let round = 0; round < 3; round += 1) {
    result.asked += 1;
    const { status, data } = await termsOf({ plan, offer, seats });
    if (status === 200) return offer && (data as Terms).codeUnused ? null : canBeHad(data);
    const { issues } = (data as Refused).data;
    if (issues[0]?.path !== 'seats' || issues[0].code === 'too_many') return null;
    seats = Number(issues[0].message);
  }
  return null;
}
/** What the site was told to show, signup sells and the page does not have. */
async function leftOut(items: readonly Asked[], cards: Page['cards']): Promise<string[]> {
  const shown = cards.map(({ link }) => askedBy(link));
  const missing: string[] = [];
  for (const { plan, offer } of items) {
    const ofPlan = shown.filter((one) => one.plan === plan);
    if (ofPlan.some((one) => one.offer === offer)) continue;
    // Only a code that gives nothing leaves the plan for itself (W3 and W4 of the track's SPEC): an offer
    // that holds and cannot be paid for now takes its card away.
    const sold = offer ? await isSold({ plan, offer }) : null;
    if (sold) missing.push(`${plan} with ${offer}`);
    if (sold !== null || ofPlan.length > 0) continue;
    if (await isSold({ plan, offer: null })) missing.push(plan);
  }
  return missing;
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
  asked: 0,
  unread: 0,
  slow: 0,
  people: 0,
  languages: {} as Record<string, number>,
  away: {} as Record<string, number>,
  changes: {} as Record<string, number>,
  /** The changes that a visit with a price came after. */
  met: Object.fromEntries(KINDS.map((kind) => [kind, 0])) as Record<string, number>,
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
  const mine = { away: away !== null, slow: false, failed: [] };
  const html = await reading.run(mine, () => get(lane?.host ?? ownerSite.host, language));
  const page = readPlans(spoil(html, at, coming), language);
  if (lane && away === null && page.prices > 0) lane.before[language] = html;
  return { at, language, page, slow: mine.slow, failed: mine.failed };
}

/** Follows the link of each card, when the platform is there again. */
async function follow(
  { at, language, page, slow, failed }: Visit,
  { away, lane }: Coming,
  lanes: readonly Lane[],
) {
  const { cards, prices, problems } = page;
  count(result.languages, language);
  if (away !== null) count(result.away, away);
  if (slow) result.slow += 1;
  const fields = [...problems.map(() => 'words'), ...failed.map(() => 'not read')];
  const said = [...problems, ...failed];
  const slots = lane ? lane.slots : lanes.flatMap((one) => one.slots);
  let unread = away === null ? 0 : prices;
  for (const card of cards) {
    const asked = askedBy(card.link);
    const answer = await termsOf(asked);
    // Signup names a seller for a price that is a line of ours; one by lookup key only Stripe knows.
    const { price, seller, offer } = answer.data as Partial<Terms>;
    const byKey = Boolean(price) && seller === undefined;
    // What the site cannot read it cannot say, whatever it shows.
    const unreadable = away !== null || byKey;
    if (away === null && byKey && card.price) unread += 1;
    if (!unreadable && card.price) result.prices += 1;
    const read = unreadable ? { ...card, price: null } : card;
    const mine = differences(read, answer, unreadable);
    const slot = slots.find(({ plan }) => plan.key === asked.plan);
    const sold = slot && answer.status === 200 ? soldBy(slot, offer?.id) : null;
    if (sold && !saysAsSold(answer.data, sold)) mine.push('staff');
    if (sold?.ownPrice && card.price) count(result.shown, 'own price');
    if (mine.length > 0) {
      said.push(
        `${mine.join(', ')}: ${JSON.stringify(card)}, signup ${answer.status} ${JSON.stringify(price)}, staff ${JSON.stringify(sold)}`,
      );
    }
    fields.push(...mine);
    showed(card);
  }
  if (away === null && !slow) {
    const items = lane
      ? slots.map(({ plan, code }) => ({ plan: plan.key, offer: code }))
      : slots.flatMap(({ plan, isPublic }) => (isPublic ? [{ plan: plan.key, offer: null }] : []));
    const missing = await leftOut(items, cards);
    fields.push(...missing.map(() => 'left out'));
    said.push(...missing.map((what) => `left out, though signup sells it: ${what}`));
  }
  result.cards += cards.length;
  if (away === null && prices > 0) {
    result.priced += 1;
    for (const kind of lane?.changed ?? []) count(result.met, kind);
  }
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
    return { random: randomOf(seed + 1 + at), slots: [], host: '', changed: [], before: {} };
  });
  const listRandom = randomOf(seed + 1 + LANES);
  const languageOf = (random: () => number): Language => (random() < 0.5 ? 'en' : 'sv');
  for (const [turn, { away, lanes: used, list }] of turnsOf({ visits, seed }).entries()) {
    const now = lanes.slice(0, used);
    // Everything that changes is changed before anybody looks.
    await Promise.all(
      now.map(async (lane) => {
        if (turn % TURNS_A_SITE === 0) await open(lane);
        lane.changed = [];
        for (let left = lane.random() < 0.4 ? 2 : 1; left > 0; left -= 1) {
          const kind = await changeOne(lane.slots, lane.random);
          lane.changed.push(kind);
          count(result.changes, kind);
        }
      }),
    );
    const coming = now.map((lane): Coming => ({ lane, language: languageOf(lane.random), away }));
    if (list) coming.push({ lane: null, language: languageOf(listRandom), away });
    const seen = await without(away, () => Promise.all(coming.map(visit)));
    await Promise.all(seen.map((one, at) => follow(one, coming[at] as Coming, lanes)));
    if (errors.length > 0) throw errors[0];
    // After a statement that had no answer the site asks for nothing for a while: the turns to come
    // are those of a platform that is there.
    if (away === 'late') await new Promise((resolve) => setTimeout(resolve, PLANS_REST_MS));
  }
  result.people = people;
  await rig.close();
  process.send?.({ result }, () => process.exit(0));
} catch (error) {
  say(`kws26-child: ${error instanceof Error ? error.stack : error}`);
  process.exit(1);
}
