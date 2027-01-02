// The plans and offers on the site of the platform's owner (TWS15S03, packages/server/src/sites/plans.ts;
// autobuild/SPEC.md W1 to W6, Q45.1501 to Q45.1504), through the real site app on the real platform
// functions: what a page shows is what `signup.terms` answers to the link of that page, asked by
// somebody who just signed in; no price that could not be read; nothing on the site of anybody else.
// The payment service is the stand-in of tools/stripe-mock. `renderPage` is watched, never replaced.
// Plans, offers and tenants are this file's own.
import type * as db from '@erp/db';
import { getTenantDb, type PlanPrice, type PlatformApi, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, type TestTenant, withConn } from '@erp/db/testing';
import { currencyDigits } from '@erp/money';
import { type PlansCurrent, renderPage, type SiteDoc, type SiteSection } from '@erp/site';
import { STAFF_EXAMPLE } from '@erp/site/examples';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { askedOf } from '../../../../apps/client/src/views/signup/asked.ts';
import { findOrCreateUser } from '../../src/auth/index.ts';
import { stripeClient } from '../../src/billing/stripe.ts';
import { createSiteApp } from '../../src/sites/app.ts';
import { registerSites } from '../../src/sites/index.ts';
import { SITE_LOADER_WAIT_MS } from '../../src/sites/pages.ts';
import { PLANS_WAIT_MS, planPricesMode, plansLoader } from '../../src/sites/plans.ts';
import { PREVIEW_PATH } from '../../src/sites/preview.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { type ShownSite, SITE_RUNTIME_TTL_MS } from '../../src/sites/serve.ts';
import { saveVersion } from '../../src/sites/store.ts';
import { signInAs, testApp } from '../../src/testing.ts';
import { type LinedPlan, linedPlan, retirePlans } from '../billing/price-lines.ts';
import { type BillingRig, billingRig } from '../billing/support.ts';
import { APP_HOST, unique } from '../request-path/support.ts';
import { clientAddresses } from '../support/client-address.ts';
import { ask, linkTo, madeAssets, onlineSite, SITES, stillClock } from './serve-support.ts';
import { person } from './store-support.ts';
import { removeSiteNames, setFeatures } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

// `platformApi()` with functions replaced by a test: a platform that fails, waits or is counted.
const over = vi.hoisted(() => ({ api: {} as Record<string, unknown> }));
vi.mock('@erp/db', async (original) => {
  const real = await original<typeof db>();
  return {
    ...real,
    platformApi: (...args: Parameters<typeof real.platformApi>) =>
      Object.assign(real.platformApi(...args), over.api),
  };
});
vi.mock('@erp/site', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/site')>();
  return { ...original, renderPage: vi.fn(original.renderPage) };
});
const rendered = vi.mocked(renderPage);

const OWNER = { 'sites.core': true, 'sites.domains': true, 'sites.plans': true, staff: true };
let rig: BillingRig;
let owner: TestTenant;
const tenants: TestTenant[] = [];
const sql = (text: string, params: unknown[] = []) =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

beforeAll(async () => {
  rig = await billingRig();
  vi.stubEnv('STRIPE_SECRET_KEY', '');
  vi.stubEnv('STRIPE_MOCK_URL', rig.mock.url);
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_RISK_CHECK', 'stand-in');
  // The one client of the process talks to the stand-in, whatever key a case sets later.
  stripeClient();
  registerSites();
  owner = (await siteOf([], OWNER)).t;
}, 60_000);
afterEach(() => {
  over.api = {};
  rendered.mockClear();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await removeSiteNames();
  for (const t of tenants) await purgeTenant(t.tenantId);
  await retirePlans();
  await rig?.close();
});

// ---------- a site, a visit ----------

type Item = { plan: string; offer: string | null };
/** The site of a platform, whose page `/plans` names these. */
function docWith(items: readonly Item[]): SiteDoc {
  const doc = structuredClone(STAFF_EXAMPLE.doc) as SiteDoc;
  for (const section of doc.pages.find((page) => page.path === '/plans')?.sections ?? []) {
    if (section.part === 'plans') (section.content as { items: unknown }).items = items;
  }
  return doc;
}
/** Online with a version put into the tables, which nothing checked; of the owner unless told. */
async function siteOf(items: readonly Item[], features?: Record<string, boolean>) {
  const site = await onlineSite(docWith(items), features ? {} : { t: owner });
  if (features) {
    tenants.push(site.t);
    await setFeatures(site.t.tenantId, features);
  }
  return site;
}

const newApp = (now = stillClock().now) =>
  createSiteApp({
    routes: siteRoutes({ assets: () => madeAssets() }),
    assets: madeAssets(),
    now,
    reportError: (error) => {
      throw error;
    },
  });
type App = ReturnType<typeof newApp>;

interface Visit {
  html: string;
  /** What the loader gave for the page. */
  cards: PlansCurrent['cards'];
  /** The amounts a visitor reads, and the addresses of signup, in the order of the page. */
  amounts: string[];
  links: string[];
}
/** What a visitor of `/plans` gets; kept by nobody. */
async function visit(host: string, app: App = newApp(), path = '/plans'): Promise<Visit> {
  const answer = await ask(app, `https://${host}${path}`);
  expect(answer.status).toBe(200);
  expect(answer.headers.get('cache-control')).toBe('no-store');
  expect(answer.headers.has('vercel-cdn-cache-control')).toBe(false);
  const html = await answer.text();
  // Visits at the same moment: the one of this host.
  const call = rendered.mock.calls.findLast(([input]) => html.includes(input.base.style));
  const given = call?.[0].data['plans-all']?.['plans.current'] as PlansCurrent | undefined;
  return {
    html,
    cards: given?.cards ?? [],
    amounts: [...html.matchAll(/class="amount">([^<]*)</g)].map(([, text]) => text as string),
    links: [...html.matchAll(/href="([^"]*\/signup[^"]*)"/g)].map(([, href]) =>
      (href as string).replaceAll('&amp;', '&'),
    ),
  };
}
const SIGNUP = `https://${APP_HOST}/signup`;
/** What a page shows when there is no card: the words around it and the plain way to signup. */
function expectNoCard(page: Visit): void {
  expect(page.html).toContain('part-plans');
  expect([page.cards, page.amounts, page.links]).toEqual([[], [], [SIGNUP]]);
}
/** One card, without a price, with its link. */
function expectNoPrice(page: Visit, plan: string): void {
  expect(page.cards).toMatchObject([{ key: plan, price: null }]);
  expect([page.amounts, page.links]).toEqual([[], [`${SIGNUP}?plan=${plan}`]]);
  expect(page.html).toContain('Signup shows the price before you confirm anything.');
}

// ---------- signup ----------

const freshAddress = clientAddresses('others');
/** Somebody who just signed in for the first time, calling the client API. */
async function visitor() {
  const email = `${unique('plans')}@example.test`;
  await findOrCreateUser(email);
  const { cookie } = await signInAs(email, APP_HOST);
  const ip = freshAddress();
  return async (procedure: 'terms' | 'start', input: Record<string, unknown>) => {
    const res = await testApp().fetch(
      new Request(`https://${APP_HOST}/api/rpc/signup/${procedure}`, {
        method: 'POST',
        headers: {
          ...{ origin: `https://${APP_HOST}`, cookie },
          'content-type': 'application/json',
          'x-forwarded-for': ip,
        },
        body: JSON.stringify({ json: input }),
      }),
    );
    return { status: res.status, data: JSON.parse(await res.text()).json };
  };
}
interface Terms {
  plan: { key: string; name: string; description: Record<string, string> };
  offer: null | {
    id: string;
    days: number | null;
    cardRequired: boolean;
    featuresOff: string[];
    limits: { seats: number | null; records: number | null };
    title?: Record<string, string>;
    kinds?: string[];
  };
  price: { amount: number; currency: string; interval: string; tax: string } | null;
  seats: number;
  seller?: string;
  after: { kind: string; title?: Record<string, string> } | null;
  codeUnused?: true;
  unsold?: true;
}
/** What the signup page asks when it is opened with this link. */
function askOf(link: string): Record<string, unknown> {
  const { plan, ...others } = askedOf(Object.fromEntries(new URL(link).searchParams));
  return { planKey: plan, ...others };
}
async function termsOf(link: string): Promise<Terms> {
  const { status, data } = await (await visitor())('terms', askOf(link));
  expect(status, JSON.stringify(data)).toBe(200);
  return data;
}
const moneyOf = ({ amount, currency }: { amount: number; currency: string }): string =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(
    amount / 10 ** currencyDigits(currency),
  );

/** Each card of the page is what `signup.terms` answers to its link now. */
async function expectSameAtSignup(page: Visit): Promise<Terms[]> {
  expect(page.links).toHaveLength(page.cards.length);
  const all: Terms[] = [];
  for (const [at, card] of page.cards.entries()) {
    const terms = await termsOf(page.links[at] as string);
    const { offer, after } = terms;
    all.push(terms);
    expect(card).toEqual({
      key: terms.plan.key,
      name: terms.plan.name,
      description: terms.plan.description,
      seats: terms.seats,
      price: terms.price,
      offer: offer && {
        days: offer.days,
        cardRequired: offer.cardRequired,
        title: offer.title ?? null,
        description: null,
        leavesOut: offer.featuresOff.length > 0,
        ...offer.limits,
        someKinds: offer.kinds !== undefined,
      },
      after: after && { kind: after.kind, title: after.title ?? null },
      seller: terms.seller ?? null,
      link: expect.objectContaining({ plan: terms.plan.key, seats: terms.seats }),
    });
    // The link names no code that gives nothing.
    expect(terms).not.toHaveProperty('codeUnused');
    expect(terms).not.toHaveProperty('unsold');
  }
  expect(page.amounts).toEqual(all.flatMap(({ price }) => (price ? [moneyOf(price)] : [])));
  return all;
}

// ---------- plans and offers ----------

interface OfferInput {
  scope?: 'campaign' | 'plan' | 'prospect';
  code?: string;
  email?: string;
  days?: number | null;
  card?: boolean;
  price?: PlanPrice;
  limits?: Record<string, number>;
  featuresOff?: string[];
  title?: Record<string, string>;
  maxUses?: number;
  uses?: number;
  family?: string;
}
async function offer(plan: string, o: OfferInput = {}) {
  const id = newId();
  const scope = o.scope ?? 'campaign';
  const code = scope === 'campaign' ? (o.code ?? unique('plans')) : null;
  await sql(
    `insert into platform.trial_offers
       (id, scope, code, email, plan_key, days, card_required, price_id, limits, features_off, title,
        max_uses, uses, family, created_by)
     values ($1::uuid, $2, $3, $4, $5, $6, $7, $8::uuid, $9::text::jsonb,
             array(select jsonb_array_elements_text($10::text::jsonb)), $11::text::jsonb,
             $12::int, $13::int, $14::uuid, $1::uuid)`,
    [
      id,
      scope,
      code,
      o.email ?? null,
      plan,
      o.days === undefined ? 14 : o.days,
      o.card ?? false,
      o.price?.id ?? null,
      JSON.stringify(o.limits ?? {}),
      JSON.stringify(o.featuresOff ?? []),
      o.title ? JSON.stringify(o.title) : null,
      o.maxUses ?? null,
      o.uses ?? 0,
      o.family ?? '00000000-0000-0000-0000-000000000000',
    ],
  );
  return { id, code: code ?? '', item: { plan, offer: code } };
}
const plan = (options: Parameters<typeof linedPlan>[2] = {}): Promise<LinedPlan> =>
  linedPlan(rig, 'wp', options);
/** A plan sold at 9.00 EUR a month. */
async function sold(options: Parameters<typeof linedPlan>[2] = {}): Promise<LinedPlan> {
  const made = await plan(options);
  await made.sell({ amountMinor: 900 });
  return made;
}
const bare = ({ key }: LinedPlan): Item => ({ plan: key, offer: null });

describe('what the page shows is what signup answers to its link (Q45.1504)', () => {
  // Each makes its state, and says what the card has to show.
  const CASES: Record<string, () => Promise<{ item: Item; shows: object; link: string }>> = {
    'several lines: the sale currency, by the month': async () => {
      const p = await sold();
      await p.sell({ amountMinor: 9_000, interval: 'year' });
      await p.sell({ amountMinor: 1_100, currency: 'USD' });
      return { item: bare(p), shows: { price: { amount: 900, currency: 'eur' } }, link: '' };
    },
    yearly: async () => {
      const p = await plan();
      await p.sell({ amountMinor: 9_900, interval: 'year' });
      return { item: bare(p), shows: { price: { amount: 9_900, interval: 'year' } }, link: '' };
    },
    'a second currency, of no decimals': async () => {
      const p = await plan();
      const first = await p.sell({ amountMinor: 900 });
      await p.sell({ amountMinor: 1_480, currency: 'JPY' });
      await p.stop(first);
      return { item: bare(p), shows: { price: { amount: 1_480, currency: 'jpy' } }, link: '' };
    },
    'tax inclusive': async () => {
      const p = await plan();
      await p.sell({ amountMinor: 1_250, tax: 'inclusive' });
      return { item: bare(p), shows: { price: { amount: 1_250, tax: 'inclusive' } }, link: '' };
    },
    'an offer with its own price and a card': async () => {
      const p = await sold();
      const made = await offer(p.key, { card: true, price: await p.ready({ amountMinor: 500 }) });
      const shows = { price: { amount: 500 }, offer: { days: 14, cardRequired: true } };
      return { item: made.item, shows, link: `&offer=${made.code}` };
    },
    'an offer with its own price and no card, a title, less in it': async () => {
      const p = await sold();
      const made = await offer(p.key, {
        price: await p.ready({ amountMinor: 700 }),
        title: { en: 'A spring start' },
        featuresOff: ['builder'],
        limits: { seats: 4, 'records.count': 200 },
      });
      const has = { title: { en: 'A spring start' }, leavesOut: true, seats: 4, records: 200 };
      const shows = { price: { amount: 700 }, seats: 1, offer: { cardRequired: false, ...has } };
      return { item: made.item, shows, link: `&offer=${made.code}` };
    },
    'an offer with places left': async () => {
      const made = await offer((await sold()).key, { maxUses: 3, uses: 2, card: true });
      return { item: made.item, shows: { offer: { days: 14 } }, link: `&offer=${made.code}` };
    },
    'an offer used up': async () => {
      const made = await offer((await sold()).key, { maxUses: 3, uses: 3 });
      return { item: made.item, shows: { offer: null, price: { amount: 900 } }, link: '' };
    },
    'an offer paused': async () => {
      const made = await offer((await sold()).key);
      await sql('update platform.trial_offers set offered = false where id = $1::uuid', [made.id]);
      return { item: made.item, shows: { offer: null }, link: '' };
    },
    'an offer ended': async () => {
      const made = await offer((await sold()).key);
      await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [made.id]);
      return { item: made.item, shows: { offer: null }, link: '' };
    },
    'an offer out of time': async () => {
      const made = await offer((await sold()).key);
      await sql(
        `update platform.trial_offers set valid_until = now() - interval '1 second' where id = $1::uuid`,
        [made.id],
      );
      return { item: made.item, shows: { offer: null }, link: '' };
    },
    'an offer changed: the version of now': async () => {
      const p = await sold();
      const old = await offer(p.key, { days: 7 });
      await sql('update platform.trial_offers set offered = false where id = $1::uuid', [old.id]);
      await offer(p.key, { days: 21, code: old.code, family: old.id });
      return { item: old.item, shows: { offer: { days: 21 } }, link: `&offer=${old.code}` };
    },
    'an offer with a card that allows more than one user': async () => {
      const made = await offer((await sold()).key, { card: true, limits: { seats: 3 } });
      return { item: made.item, shows: { seats: 3 }, link: `&offer=${made.code}&seats=3` };
    },
    'a plan of at least two users, and an offer that allows five': async () => {
      const p = await sold({ seatMin: 2 });
      const made = await offer(p.key, { card: true, limits: { seats: 5 } });
      return { item: made.item, shows: { seats: 5 }, link: `&offer=${made.code}&seats=5` };
    },
    'a plan of at least two users': async () => ({
      item: bare(await sold({ seatMin: 2 })),
      shows: { seats: 2, price: { amount: 900 } },
      link: '&seats=2',
    }),
    'an offer with a card that allows more users than the plan sells': async () => {
      const p = await sold({ seatMax: 2 });
      const made = await offer(p.key, { card: true, limits: { seats: 5 } });
      return { item: made.item, shows: { seats: 1, offer: null }, link: '' };
    },
    'an offer without an end': async () => {
      const made = await offer((await sold()).key, { days: null });
      return { item: made.item, shows: { offer: { days: null } }, link: `&offer=${made.code}` };
    },
    'the offer for the whole plan, which needs no code': async () => {
      const p = await sold();
      await offer(p.key, { scope: 'plan', days: 30 });
      const gone = { plan: p.key, offer: 'no-such-code' };
      return { item: gone, shows: { offer: { days: 30 } }, link: '' };
    },
    'an offer for one address is seen only by signing in': async () => {
      const p = await sold();
      await offer(p.key, { scope: 'prospect', email: 'somebody@example.test' });
      return { item: bare(p), shows: { offer: null }, link: '' };
    },
    'a plan that is not public, which the offer opens': async () => {
      const made = await offer((await sold({ public: false, seatMin: 2 })).key, { card: true });
      const link = `&offer=${made.code}&seats=2`;
      return { item: made.item, shows: { seats: 2, price: { amount: 900 } }, link };
    },
    'a trial without a card on a plan without a price': async () => {
      const p = await plan();
      await p.stop(await p.sell());
      const made = await offer(p.key);
      const shows = { price: null, offer: { days: 14 } };
      return { item: made.item, shows, link: `&offer=${made.code}` };
    },
  };
  it.each(Object.keys(CASES))('%s', async (name) => {
    const { item, shows, link } = await (CASES[name] as (typeof CASES)[string])();
    const page = await visit((await siteOf([item])).host);
    expect(page.cards).toMatchObject([shows]);
    expect(page.links).toEqual([`${SIGNUP}?plan=${item.plan}${link}`]);
    await expectSameAtSignup(page);
  });

  it('a price changed between two visits is the new one on the page at once', async () => {
    const p = await sold();
    const { host } = await siteOf([bare(p)]);
    const app = newApp();
    expect((await visit(host, app)).amounts).toEqual(['€9.00']);
    await p.sell({ amountMinor: 1_200 });
    const page = await visit(host, app);
    expect(page.amounts).toEqual(['€12.00']);
    await expectSameAtSignup(page);
  });

  it.each(['ended', 'used up'])(
    'a code %s between two visits is gone from the card and the link',
    async (how) => {
      const p = await sold();
      const made = await offer(p.key, { maxUses: 1 });
      const hidden = await offer((await sold({ public: false })).key, { maxUses: 1 });
      const { host } = await siteOf([made.item, hidden.item]);
      const app = newApp();
      const before = await visit(host, app);
      expect(before.cards.map(({ link }) => link.offer)).toEqual([made.code, hidden.code]);
      await expectSameAtSignup(before);
      await sql(
        `update platform.trial_offers set ${how === 'ended' ? `status = 'ended'` : 'uses = 1'}
          where id = any($1::uuid[])`,
        [[made.id, hidden.id]],
      );
      const after = await visit(host, app);
      // The plan that only the offer opened is no longer there.
      expect(after.cards).toMatchObject([{ key: p.key, offer: null }]);
      expect(after.links).toEqual([`${SIGNUP}?plan=${p.key}`]);
      expect(after.html).not.toContain(made.code);
      await expectSameAtSignup(after);
    },
  );
});

describe('what is not sold now has no card', () => {
  it('a plan to be paid at once without a line in use, an offer whose own price is not sold here', async () => {
    const [stopped, other, retired, hidden] = [
      await plan(),
      await sold(),
      await sold({ status: 'retired' }),
      await sold({ public: false }),
    ];
    await stopped.stop(await stopped.sell());
    const withCard = await offer(stopped.key, { card: true });
    const live = await offer(other.key, { price: await other.ready({ livemode: true }) });
    const gone = { plan: 'no-such-plan', offer: null };
    // More users than one signup may ask for.
    const huge = await sold({ seatMin: 100_001 });
    const answer = await (await visitor())('terms', { planKey: huge.key, seats: 100_001 });
    expect(answer.data.data?.issues).toEqual([{ path: 'seats', code: 'out_of_range' }]);
    const items = [
      ...[bare(stopped), withCard.item, live.item, bare(retired), bare(hidden), gone],
      bare(huge),
    ];
    expectNoCard(await visit((await siteOf(items)).host));
    // The others stay, in their order; a plan is not there twice when its code gives nothing.
    const [first, second] = [await sold(), await sold()];
    const dead = { plan: second.key, offer: 'no-such-code' };
    const some = [bare(second), live.item, dead, bare(first)];
    const page = await visit((await siteOf(some)).host);
    expect(page.cards.map(({ key }) => key)).toEqual([second.key, first.key]);
    await expectSameAtSignup(page);
  });

  it('the offer for the whole plan, with a card, that allows more users than the plan sells: signup sells the plan with no number of users, so it has no card', async () => {
    const p = await sold({ seatMax: 2 });
    const whole = await offer(p.key, { scope: 'plan', card: true, limits: { seats: 5 } });
    const coded = await offer(p.key, { card: true, limits: { seats: 4 } });
    // Without a code signup finds the offer by itself: with a code that gives nothing too.
    const dead = { plan: p.key, offer: 'no-such-code' };
    const other = await sold();
    const named = [bare(p), dead, coded.item, bare(other)];
    const { host } = await siteOf(named);
    const page = await visit(host);
    expect(page.cards.map(({ key }) => key)).toEqual([other.key]);
    expect(page.html).not.toContain(p.key);
    await expectSameAtSignup(page);
    const asks = await visitor();
    const saysOf = async (input: object) => {
      const { status, data } = await asks('terms', { planKey: p.key, ...input });
      return [status, data.data?.issues];
    };
    const more = { path: 'seats', code: 'offer_seats', message: '5' };
    for (const input of [{}, { seats: 2 }, { offer: dead.offer }]) {
      expect(await saysOf(input)).toEqual([422, [more]]);
    }
    const most = { path: 'seats', code: 'too_many', message: '2' };
    expect(await saysOf({ seats: 5 })).toEqual([422, [most]]);

    // Once that offer is ended, the plan is sold again, and the page says so.
    await sql(`update platform.trial_offers set status = 'ended' where id = $1::uuid`, [whole.id]);
    const after = await visit((await siteOf([coded.item])).host);
    expect(after.cards).toMatchObject([{ seats: 1, offer: null, price: { amount: 900 } }]);
    expect(after.links).toEqual([`${SIGNUP}?plan=${p.key}`]);
    await expectSameAtSignup(after);
  });
});

describe('the order, and what the platform is asked', () => {
  /** The real functions, and how often and how many at a time each visit asks. */
  const counted = (own: readonly string[]) => {
    const real = { ...platformApi() };
    const counts = { plans: 0, now: 0, most: 0 };
    const NAMES = [
      'trial_offer_resolve',
      'offer_get',
      'offer_price',
      'plan_prices_in_use',
    ] as const;
    for (const name of NAMES) {
      over.api[name] = async (...args: unknown[]) => {
        counts.now += 1;
        counts.most = Math.max(counts.most, counts.now);
        try {
          return await (real[name] as (...a: unknown[]) => Promise<unknown>)(...args);
        } finally {
          counts.now -= 1;
        }
      };
    }
    over.api.plans_public = async () => {
      counts.plans += 1;
      // Other files have public plans of their own at the same time.
      return (await real.plans_public()).filter(({ key }) => own.includes(key));
    };
    return counts;
  };

  it('no items: every public plan in the order of staff; the list read once, one statement at a time', async () => {
    const plans = [await sold(), await sold(), await sold(), await sold(), await sold()];
    const order = [3, 0, 4, 1, 2].map((at) => (plans[at] as LinedPlan).key);
    for (const [sort, key] of order.entries()) {
      await sql('update platform.plans set sort = $2 where key = $1', [key, sort]);
    }
    const { host } = await siteOf([]);
    const counts = counted(order);
    const page = await visit(host);
    expect(page.cards.map(({ key }) => key)).toEqual(order);
    expect(counts).toEqual({ plans: 1, now: 0, most: 1 });

    // Visits at the same moment share the reading; the next one begins its own.
    const app = newApp();
    const crowd = await Promise.all(Array.from({ length: 8 }, () => visit(host, app)));
    for (const one of crowd) expect(one.amounts).toEqual(page.amounts);
    expect(counts.plans).toBeLessThan(8);
    expect(counts.most).toBe(1);
    const before = counts.plans;
    await visit(host, app);
    expect(counts.plans).toBe(before + 1);
  });

  it('two sections of one page, and two pages at once: each has its own plans, as its links say', async () => {
    const [a, b, c] = [await sold(), await plan(), await plan()];
    await b.sell({ amountMinor: 1_200 });
    await c.sell({ amountMinor: 1_500 });
    const own = await offer(a.key);
    const doc = docWith([bare(b)]);
    const sections = doc.pages.find(({ path }) => path === '/plans')?.sections as SiteSection[];
    const second = structuredClone(sections.find(({ part }) => part === 'plans')) as SiteSection;
    second.id = 'plans-more';
    (second.content as { items: unknown }).items = [own.item, bare(c)];
    sections.push(second);
    const { host } = await onlineSite(doc, { t: owner });
    const other = await siteOf([bare(c)]);
    const app = newApp();
    const [page, beside] = await Promise.all([visit(host, app), visit(other.host, app)]);
    const [data] = rendered.mock.calls.find(([input]) => 'plans-more' in input.data) ?? [];
    const more = data?.data['plans-more']?.['plans.current'] as PlansCurrent;
    expect(page.cards.map(({ key }) => key)).toEqual([b.key]);
    expect(more.cards.map(({ key }) => key)).toEqual([a.key, c.key]);
    expect(page.amounts).toEqual(['€12.00', '€9.00', '€15.00']);
    await expectSameAtSignup({ ...page, cards: [...page.cards, ...more.cards] });
    expect(beside.amounts).toEqual(['€15.00']);
    await expectSameAtSignup(beside);
  });

  it('what a page cannot show takes no other plan with it', async () => {
    const [odd, words, good] = [await sold(), await sold(), await sold()];
    await sql('update platform.plans set name = $2 where key = $1', [odd.key, 'Bad\u0007name']);
    await sql('update platform.plans set description = $2::text::jsonb where key = $1', [
      words.key,
      JSON.stringify({ en: 'For a team', 'sr-latn': 'Za tim' }),
    ]);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = await visit((await siteOf([odd, words, good].map(bare))).host);
    expect(page.cards.map(({ key }) => key)).toEqual([words.key, good.key]);
    expect(page.cards[0]?.description).toEqual({ en: 'For a team' });
    expect(said.mock.calls).toEqual([
      ['sites: a plan is left out, because a page cannot show what it holds'],
    ]);
  });
});

describe('no price that could not be read', () => {
  it('a plan sold by its lookup key, and no mode: the card without a price, with the link', async () => {
    const byKey = await plan({ unitAmount: 1_900 });
    expectNoPrice(await visit((await siteOf([bare(byKey)])).host), byKey.key);

    const p = await sold();
    const own = await offer(p.key, { card: true, price: await p.ready({ amountMinor: 500 }) });
    const { host } = await siteOf([bare(p)]);
    const withOffer = await siteOf([own.item]);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubEnv('APP_ENV', 'preview');
    try {
      for (const mode of ['', 'Live', 'sk_live_x']) {
        vi.stubEnv('PLAN_PRICES_MODE', mode);
        expectNoPrice(await visit(host), p.key);
        const page = await visit(withOffer.host);
        expect(page.cards).toMatchObject([{ price: null, offer: { days: 14 } }]);
        expect(page.links).toEqual([`${SIGNUP}?plan=${p.key}&offer=${own.code}`]);
      }
      // Told once, and never what stands in the setting.
      expect(said.mock.calls).toEqual([
        ['sites: PLAN_PRICES_MODE is neither live nor test: the plans have no price'],
      ]);
      vi.stubEnv('PLAN_PRICES_MODE', 'test');
      expect((await visit(host)).amounts).toEqual(['€9.00']);
    } finally {
      vi.stubEnv('APP_ENV', 'test');
      vi.stubEnv('PLAN_PRICES_MODE', '');
    }
  });

  it('the setting: live, test, and test mode by itself only in a local environment', () => {
    const mode = (env: Record<string, string>) => planPricesMode(env as NodeJS.ProcessEnv);
    for (const APP_ENV of ['production', 'preview', '', 'test']) {
      expect(mode({ APP_ENV, PLAN_PRICES_MODE: 'live' })).toBe(true);
      expect(mode({ APP_ENV, PLAN_PRICES_MODE: ' test ' })).toBe(false);
    }
    for (const PLAN_PRICES_MODE of ['', 'LIVE', 'yes']) {
      expect(mode({ APP_ENV: 'production', PLAN_PRICES_MODE })).toBeNull();
      expect(mode({ PLAN_PRICES_MODE })).toBeNull();
      expect(mode({ APP_ENV: 'development', PLAN_PRICES_MODE })).toBe(false);
    }
  });

  const secret = 'refused 900 at db.internal.example.test';
  const fails = async () => {
    throw new Error(secret);
  };
  it.each(['plans_public', 'trial_offer_resolve'] as const)(
    'the platform out of reach (%s): no card, the way to signup, and the next visit is right again',
    async (name) => {
      const p = await sold();
      const { host } = await siteOf([bare(p)]);
      const app = newApp();
      expect((await visit(host, app)).amounts).toEqual(['€9.00']);
      const said = vi.spyOn(console, 'error').mockImplementation(() => {});
      over.api = { [name]: fails };
      expectNoCard(await visit(host, app));
      expect(said.mock.calls).toEqual([['sites: the plans were not read (Error)']]);
      over.api = {};
      expect((await visit(host, app)).amounts).toEqual(['€9.00']);
    },
  );

  it('the prices alone out of reach: every card without one', async () => {
    const p = await sold();
    const { host } = await siteOf([bare(p)]);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    over.api = { plan_prices_in_use: fails };
    expectNoPrice(await visit(host), p.key);
    expect(said.mock.calls).toEqual([['sites: the price of a plan was not read (Error)']]);
  });

  // They wait for the deadline for real.
  it('a platform that hangs: answered in time, asked nothing more, and the visit after is answered', async () => {
    expect(PLANS_WAIT_MS).toBeLessThan(SITE_LOADER_WAIT_MS);
    const p = await sold();
    const { host } = await siteOf([bare(p)]);
    const app = newApp();
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const real = platformApi();
    let asked = 0;
    let letGo = (): void => {};
    const gate = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    const waits: PlatformApi['plans_public'] = async () => {
      asked += 1;
      await gate;
      return real.plans_public();
    };
    let later = 0;
    over.api = {
      plans_public: waits,
      trial_offer_resolve: async () => {
        later += 1;
        return null;
      },
    };
    const timed = async () => {
      const began = performance.now();
      expectNoCard(await visit(host, app));
      return performance.now() - began;
    };
    // `reportError` throws in this file, so the page itself gave up on no loader.
    expect(await timed()).toBeLessThan(SITE_LOADER_WAIT_MS);
    // Still hanging: a reading of its own, ended in its own time, though it waits for its turn only.
    const second = await timed();
    expect(second).toBeGreaterThan(PLANS_WAIT_MS - 100);
    expect(second).toBeLessThan(SITE_LOADER_WAIT_MS);
    expect(asked).toBe(1);
    expect(said.mock.calls).toEqual([
      ['sites: the plans were not read (TimeoutError)'],
      ['sites: the plans were not read (TimeoutError)'],
    ]);
    // What comes too late is asked nothing more, and nobody is shown it.
    letGo();
    await gate;
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect([asked, later]).toEqual([1, 0]);
    over.api = {};
    const page = await visit(host, app);
    expect(page.amounts).toEqual(['€9.00']);
    await expectSameAtSignup(page);
  }, 20_000);

  it('without APP_DOMAIN there is no link, and the page is there', async () => {
    const p = await sold();
    const { host } = await siteOf([bare(p)]);
    const said = vi.spyOn(console, 'error').mockImplementation(() => {});
    const was = process.env.APP_DOMAIN ?? '';
    vi.stubEnv('APP_DOMAIN', '');
    try {
      for (let round = 0; round < 2; round += 1) {
        const page = await visit(host);
        expect([page.amounts, page.links]).toEqual([['€9.00'], []]);
        expect(page.html).toContain('Start with this plan');
      }
    } finally {
      vi.stubEnv('APP_DOMAIN', was);
    }
    expect(said.mock.calls).toEqual([
      ['sites: APP_DOMAIN is not set: the plans are shown without a link to signup'],
    ]);
  });
});

describe('the site says one thing and signup another', () => {
  const seenOn = ({ cards: [card] }: Visit, { offer: at }: Terms) => ({
    offerId: at?.id ?? null,
    days: at?.days ?? null,
    amount: card?.price?.amount ?? null,
    currency: card?.price?.currency ?? null,
    interval: card?.price?.interval ?? null,
    tax: card?.price?.tax ?? null,
  });
  /** Who starts at what the website showed is refused, and nothing is sold or begun. */
  async function expectNothingSold(page: Visit, seen: object): Promise<void> {
    const ask = askOf(page.links[0] as string);
    const signups = () =>
      sql('select count(*)::int as n from platform.signups where plan_key = $1', [ask.planKey]);
    const before = [await signups(), rig.mock.state.sessions.size];
    const { status, data } = await (await visitor())('start', {
      workspaceName: 'Plans Ltd',
      subdomain: unique('wp'),
      ...ask,
      seen,
    });
    expect([status, data.data?.issues]).toEqual([422, [{ path: 'seen', code: 'terms_changed' }]]);
    expect([await signups(), rig.mock.state.sessions.size]).toEqual(before);
  }

  it.each([
    ['live', '', '€12.00', 900],
    ['test', 'sk_live_made_up', '€9.00', 1_200],
  ])(
    'the mode set wrongly (%s here): signup has its own price and sells at no other',
    async (mode, key, shown, asked) => {
      const p = await sold();
      await p.sell({ amountMinor: 1_200, livemode: true, unlike: { livemode: true } });
      vi.stubEnv('PLAN_PRICES_MODE', mode);
      vi.stubEnv('STRIPE_SECRET_KEY', key);
      try {
        const page = await visit((await siteOf([bare(p)])).host);
        expect(page.amounts).toEqual([shown]);
        const terms = await termsOf(page.links[0] as string);
        expect(terms.price?.amount).toBe(asked);
        await expectNothingSold(page, seenOn(page, terms));
      } finally {
        vi.stubEnv('PLAN_PRICES_MODE', '');
        vi.stubEnv('STRIPE_SECRET_KEY', '');
      }
    },
  );

  // What `signup.terms` answers then is what the signup page has a sentence for (offer-terms.tsx of the
  // client app): `planUnpayable` without an offer or with a card, `noPriceNow`, `offerUnsold`; proven by
  // apps/client/test/signup-terms.test.tsx and signup-without-offer.test.tsx.
  const KINDS = {
    planUnpayable: { offer: null, price: null },
    noPriceNow: { offer: { cardRequired: false }, price: null },
    offerUnsold: { offer: { cardRequired: true }, price: null, unsold: true },
  };
  it.each(
    (['archived', 'changed'] as const).flatMap((how) =>
      (Object.keys(KINDS) as (keyof typeof KINDS)[]).map((kind) => [how, kind] as const),
    ),
  )('a line %s at Stripe after the page was shown: nothing is sold (%s)', async (how, kind) => {
    const p = await plan();
    const line = await p.sell({ amountMinor: 900 });
    const own = kind === 'offerUnsold' ? await p.ready({ amountMinor: 500 }) : undefined;
    const made =
      kind === 'planUnpayable'
        ? null
        : await offer(p.key, own ? { card: true, price: own } : { card: false });
    const page = await visit((await siteOf([made?.item ?? bare(p)])).host);
    const [before] = await expectSameAtSignup(page);
    expect(page.amounts).toEqual([own ? '€5.00' : '€9.00']);

    const id = (own ?? line).stripePriceId as string;
    if (how === 'archived') await rig.stripe.prices.update(id, { active: false });
    else Object.assign(rig.mock.state.prices.get(id) as object, { unit_amount: 901 });
    const after = await termsOf(page.links[0] as string);
    expect(after).toMatchObject(KINDS[kind]);
    expect('unsold' in after).toBe(kind === 'offerUnsold');
    expect(after).not.toHaveProperty('priceUnknown');
    await expectNothingSold(page, seenOn(page, before as Terms));
  });
});

describe('only the company with the entitlement', () => {
  const { staff: _, ...CUSTOMER } = OWNER;

  it('another company cannot save it, the owner can', async () => {
    const p = await sold();
    const doc = docWith([bare(p)]);
    const other = await siteOf([], CUSTOMER);
    const save = ({ t, siteId }: typeof other, features: string[]) =>
      saveVersion(
        getTenantDb(t.tenantId),
        person(),
        { siteId, doc, origin: 'person', basedOn: null },
        features,
      );
    await expect(save(other, ['sites.core', 'sites.plans'])).rejects.toMatchObject({
      issues: [
        { path: 'pages.0.sections.1.part', code: 'entitlement_missing' },
        { path: 'pages.1.sections.0.part', code: 'entitlement_missing' },
      ],
    });
    const own = await siteOf([]);
    expect(await save(own, ['sites.core', 'sites.plans', 'staff'])).toMatchObject({ number: 2 });
  });

  it('a version put into the tables shows nothing of it, on the page and in a preview, and asks nothing', async () => {
    const p = await sold();
    const own = await siteOf([bare(p)]);
    const other = await siteOf([bare(p)], CUSTOMER);
    const unswitched = await siteOf([bare(p)], { 'sites.core': true, staff: true });
    const seen = async ({ t, host, versionId }: typeof own) => {
      const app = newApp();
      const link = `${PREVIEW_PATH}${await linkTo(t, versionId)}/plans`;
      const texts: string[] = [];
      for (const path of ['/plans', link, '/']) {
        const answer = await ask(app, `https://${host}${path}`);
        expect(answer.status, path).toBe(200);
        texts.push(await answer.text());
      }
      return texts;
    };
    for (const html of await seen(own)) expect(html).toContain('part-plans');
    let asked = 0;
    over.api = {
      plans_public: async () => {
        asked += 1;
        return [];
      },
    };
    for (const site of [other, unswitched]) {
      for (const html of await seen(site)) {
        for (const word of ['part-plans', p.key, '/signup', 'class="amount"']) {
          expect(html).not.toContain(word);
        }
      }
    }
    expect(asked).toBe(0);
    // The loader asks by itself too, whoever let the section through.
    const given = (features: string[]) =>
      plansLoader.load(
        { features: new Set(features) } as unknown as ShownSite,
        docWith([]).pages[1]?.sections[0] as SiteSection,
        'en',
      );
    expect(await given(Object.keys(CUSTOMER))).toBeNull();
    expect(asked).toBe(0);
    expect(await given(Object.keys(OWNER))).toEqual({ cards: [] });
    expect(asked).toBe(1);
  });

  it('taken away it is gone within 20 s, and given again it is back', async () => {
    const p = await sold();
    const { t, host } = await siteOf([bare(p)], OWNER);
    const { clock, now } = stillClock();
    const app = newApp(now);
    const shows = async () => {
      const html = await (await ask(app, `https://${host}/plans`)).text();
      return [html.includes('part-plans'), html.includes(p.key)];
    };
    expect(SITE_RUNTIME_TTL_MS).toBeLessThanOrEqual(20_000);
    expect(await shows()).toEqual([true, true]);
    for (const staff of [false, true]) {
      await setFeatures(t.tenantId, { staff });
      clock.now += SITE_RUNTIME_TTL_MS;
      // Twice: the page without it may be kept, and is then not the one with it.
      expect(await shows()).toEqual([staff, staff]);
      expect(await shows()).toEqual([staff, staff]);
    }
  });
});
