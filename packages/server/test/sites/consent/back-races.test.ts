// A withdrawal against everything that can be written at the same moment (step TWS3S06;
// autobuild/SPEC.md Q45.309 "Nothing can slip past", "Locks"). Real transactions, each before, during
// and after the other, held open at a known place: whatever the order, in the end the visitor is
// nowhere but in the proofs. No change is run again here, so a deadlock PostgreSQL reports (40P01)
// fails its case, as a rejection or as a 503.
import { getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { VISITOR_COOKIE } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GivenAnswer, giveAnswer } from '../../../src/sites/consent/answers.ts';
import { onTakenBack } from '../../../src/sites/consent/back.ts';
import { visitorToken, visitorUnderLock } from '../../../src/sites/consent/visitors.ts';
import {
  changeSiteOutcome,
  onConsent,
  recordSiteOutcome,
  registerSites,
} from '../../../src/sites/index.ts';
import { inChange, outcomeById } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { removeSiteNames } from '../support.ts';
import {
  Browser,
  consentsAt,
  KEY,
  keepingSite,
  newStand,
  type Stand,
  visitorsAt,
} from './answers-support.ts';
import {
  beaconOf,
  busyVisitor,
  gate,
  leftOf,
  NOTHING,
  newTicket,
  outcomeFor,
  sendBeacon,
} from './back-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const stop = gate();
let told: { typeId: string; recordId: string }[] = [];
let site: Online;
let stand: Stand;
const sites: Online[] = [];
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  registerSites();
  // A withdrawal stops here with every trace of the others cleared and its own still there; a yes
  // stops with all of it written.
  onTakenBack('test', async (_tx, leads) => {
    told.push(...leads);
    await stop.pass();
  });
  onConsent('test', () => stop.pass());
});
beforeEach(async () => {
  site = await keepingSite();
  sites.push(site);
  stand = newStand();
  told = [];
});
afterAll(async () => {
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const settle = (ms = 150) => new Promise((resolve) => setTimeout(resolve, ms));
const ref = () => ({ tenantId: site.t.tenantId, siteId: site.siteId, host: site.host });
type Busy = Awaited<ReturnType<typeof busyVisitor>>;
const give = (over: Partial<GivenAnswer>) =>
  giveAnswer(
    getTenantDb(site.t.tenantId),
    {
      site: ref(),
      ticket: newTicket(site),
      visitor: null,
      what: 'none',
      basis: 'no',
      scripted: true,
      mayAdd: true,
      language: 'en',
      fresh: false,
      from: '/?gclid=Click987',
      ref: null,
      country: 'SE',
      now: new Date(),
      ...over,
    },
    1,
  );
const withdraw = ({ id }: { id: string }) => give({ visitor: { id } });

/** Runs `second` while `first` is open; whether it was done before `first` was let go. */
async function overlap(first: () => Promise<unknown>, second: () => Promise<unknown>) {
  const { entered, release } = stop.arm();
  const one = first();
  // A first one that fails before it gets there is not waited for.
  await Promise.race([entered, one]);
  let early = false;
  const two = second().then((value) => {
    early = !released;
    return value;
  });
  let released = false;
  await settle();
  released = true;
  release();
  const [, value] = await Promise.all([one, two]);
  return { early, value };
}

/** A page view on its way: written, and its change still open. */
const openBeacon = (id: string) =>
  inChange(site.t, async (tx) => {
    const trace = { visitorId: id, landingUrl: null, consent: 'granted' } as const;
    const { visitorId } = await visitorUnderLock(tx, site.siteId, trace);
    const row = beaconOf(site, id);
    if (visitorId !== null) {
      await tx.query(
        `insert into tenant.site_beacons
           (tenant_id, id, site_id, visitor_id, version_id, page_key, events, source)
         values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, '["view"]', $7::jsonb)`,
        [
          tx.tenantId,
          newId(),
          row.siteId,
          visitorId,
          row.versionId,
          row.pageKey,
          JSON.stringify(row.whole),
        ],
      );
    }
    await stop.pass();
  });

/** What can happen beside a withdrawal. `open`: the same, held open behind its last statement. */
interface Other {
  name: string;
  run: (who: Busy) => Promise<unknown>;
  open?: (who: Busy) => Promise<unknown>;
}
const lead = { typeId: newId(), recordId: newId() };
const writes = (who: Busy) =>
  inChange(site.t, async (tx) => {
    await recordSiteOutcome(tx, outcomeFor(site, who.id));
    await stop.pass();
  });
const setsLead = (who: Busy) =>
  inChange(site.t, async (tx) => {
    await changeSiteOutcome(tx, who.booking, { lead });
    await stop.pass();
  });
const OTHERS: readonly Other[] = [
  { name: 'an outcome being written', run: writes },
  { name: 'a lead being set', run: setsLead },
  { name: 'a second withdrawal', run: withdraw },
  {
    name: 'an answer given anew',
    run: ({ id }) => give({ visitor: { id }, what: 'all', basis: 'yes' }),
  },
  {
    name: 'only statistics',
    run: ({ id }) => give({ visitor: { id }, what: 'stats', basis: 'yes' }),
  },
  { name: 'a page view', run: ({ id }) => sendBeacon(site, id), open: ({ id }) => openBeacon(id) },
];

describe.each(OTHERS)('a withdrawal and $name', ({ name, run, open = run }) => {
  /** No id, no landing, nothing but `denied`; and the lead was told of, when it was there in time. */
  const clean = async (who: Busy) => {
    expect(await leftOf(site, who.id)).toEqual(NOTHING);
    const proofs = (await consentsAt(site)).filter(({ basis }) => basis === 'no');
    expect(proofs.map((row) => row.visitor_id)).toEqual([who.id]);
  };

  it('before it', async () => {
    const who = await busyVisitor(site);
    await run(who);
    await withdraw(who);
    await clean(who);
    if (name === 'a lead being set') expect(told).toEqual([who.leadOf, lead]);
  });

  it('begun before it and still open: the withdrawal waits', async () => {
    const who = await busyVisitor(site);
    const { early } = await overlap(
      () => open(who),
      () => withdraw(who),
    );
    expect(early).toBe(false);
    await clean(who);
    if (name === 'a lead being set') expect(told).toEqual([who.leadOf, lead]);
  });

  it('begun while the withdrawal is open: it waits, and finds nobody', async () => {
    const who = await busyVisitor(site);
    const { early, value } = await overlap(
      () => withdraw(who),
      () => run(who),
    );
    expect(early).toBe(false);
    await clean(who);
    if (name === 'a page view') expect(value).toBe(0);
    if (name === 'an answer given anew' || name === 'only statistics') {
      expect(value).toMatchObject({ state: 'given', token: null, answer: { what: 'none' } });
    }
    // The lead came too late to be told of: its outcome is `denied` by then.
    if (name === 'a lead being set') {
      expect(await outcomeById(site.t, who.booking)).toMatchObject({
        lead_record_id: lead.recordId,
        consent: 'denied',
      });
    }
  });

  it('after it', async () => {
    const who = await busyVisitor(site);
    await withdraw(who);
    await run(who);
    await clean(who);
  });
});

// Twelve rounds, each with a visitor of its own, in three cases: a busy machine needs over 5 s for all.
it.each([
  [0, 1, 2, 3],
  [4, 5, 6, 7],
  [8, 9, 10, 11],
])('all of them at once, rounds %i, %i, %i and %i of twelve', async (...rounds) => {
  for (const round of rounds) {
    const who = await busyVisitor(site);
    const others = OTHERS.map(
      ({ run }) =>
        () =>
          run(who),
    );
    others.splice(round % (others.length + 1), 0, () => withdraw(who));
    await Promise.all(others.map((start) => start()));
    expect(await leftOf(site, who.id)).toEqual(NOTHING);
  }
});

describe('the lost yes of a ticket', () => {
  it('is taken back when its change is still open as the refusal comes, asked again', async () => {
    const ticket = newTicket(site);
    const no = { ticket: { ...ticket, digest: 'e'.repeat(32) } };
    const { early, value } = await overlap(
      () => give({ ticket, what: 'all', basis: 'yes' }),
      () => give(no),
    );
    expect([early, value]).toEqual([false, { state: 'reused' }]);
    expect(await visitorsAt(site)).toEqual([]);
    const [yes, back, ...more] = await consentsAt(site);
    expect([yes?.basis, back?.basis, more]).toEqual(['yes', 'no', []]);
    expect(back?.visitor_id).toBe(yes?.visitor_id);
    // The yes sent once more makes nobody.
    expect(await give({ ticket, what: 'all', basis: 'yes' })).toMatchObject({
      token: null,
      answer: { what: 'none' },
    });
    expect(await visitorsAt(site)).toEqual([]);
  });

  it('two refusals with that ticket at once, and one with the cookie: one proof', async () => {
    const ticket = newTicket(site);
    const given = await give({ ticket, what: 'all', basis: 'yes' });
    expect(given).toMatchObject({ token: visitorToken(ref(), ticket.command) });
    const [made] = await visitorsAt(site);
    const no = { ticket: { ...ticket, digest: 'e'.repeat(32) } };
    await Promise.all([give(no), give(no), withdraw({ id: made?.id ?? '' })]);
    expect(await leftOf(site, made?.id ?? '')).toEqual(NOTHING);
    expect((await consentsAt(site)).map(({ basis }) => basis)).toEqual(['yes', 'no']);
  });
});

describe('two tabs', () => {
  const YES = { what: 'all', language: 'en' };
  const NO = { what: 'none', language: 'en' };
  const yesCookie = (response: Response) =>
    response.headers.getSetCookie().some((line) => /\.(yes|over|unasked);/.test(line));
  const known = async () => {
    const who = await busyVisitor(site);
    const browser = new Browser(stand, site);
    browser.cookies.set(VISITOR_COOKIE, who.token);
    return { who, browser };
  };
  const refused = (browser: Browser) =>
    expect([browser.token, browser.answer]).toEqual([
      undefined,
      expect.stringMatching(/none\.no$/),
    ]);

  it('a yes and a no of somebody who has a visitor, in each order and at once', async () => {
    const orders: ((
      yes: () => Promise<Response>,
      no: () => Promise<Response>,
    ) => Promise<Response[]>)[] = [
      async (yes, no) => [await yes(), await no()],
      async (yes, no) => [await no(), await yes()],
      (yes, no) => Promise.all([yes(), no()]),
      (yes, no) => Promise.all([no(), yes()]),
    ];
    for (const order of orders) {
      const { who, browser } = await known();
      const [yes, no] = [browser.request(YES), browser.request(NO)];
      const answers = await order(
        () => browser.deliver(yes),
        () => browser.deliver(no),
      );
      expect(answers.map(({ status }) => status)).toEqual([200, 200]);
      for (const answer of answers) browser.see(answer);
      expect(await leftOf(site, who.id)).toEqual(NOTHING);
      // Whatever the browser shows, nobody is behind it, and the next answer says so.
      await browser.send(NO);
      refused(browser);
    }
  });

  it('the yes sent twice around the no, by the one who has the ticket', async () => {
    const browser = new Browser(stand, site);
    const ticket = browser.ticket('consent');
    const yes = browser.request(YES, { ticket });
    browser.see(await browser.deliver(yes));
    const [made] = await visitorsAt(site);
    browser.see(await browser.deliver(browser.request(NO)));
    refused(browser);
    const repeat = (await (await browser.deliver(yes)).json()) as { ticket: string };
    for (const withCookie of [true, false]) {
      const late = new Browser(stand, site);
      // A ticket of `consent` opens nothing for somebody who still has the cookie.
      if (withCookie) late.cookies.set(VISITOR_COOKIE, visitorToken(ref(), newId()));
      const answer = await late.deliver(late.request(YES, { ticket: repeat.ticket }));
      expect(yesCookie(answer)).toBe(false);
    }
    expect(await visitorsAt(site)).toEqual([]);
    expect(await leftOf(site, made?.id ?? '')).toEqual(NOTHING);
    expect((await consentsAt(site)).map(({ basis }) => basis)).toEqual(['yes', 'no']);
  });
});
