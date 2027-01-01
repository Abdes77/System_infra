// Taking back (step TWS3S06, packages/server/src/sites/consent/back.ts; autobuild/SPEC.md Q45.309,
// Q45.318): what is left of a visitor afterwards, in every table there is; advertising alone; in every
// mode of the site; the signal; the number of changed answers, which never holds up a withdrawal; a
// database that ended the change; the memory of this process; and somebody else's consent.
import { getTenantDb, insertBeacon } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant } from '@erp/db/testing';
import { VISITOR_COOKIE } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { CHANGES, type GivenAnswer, giveAnswer } from '../../../src/sites/consent/answers.ts';
import { onTakenBack, takeBack, withTries } from '../../../src/sites/consent/back.ts';
import { readVisitor } from '../../../src/sites/consent/visitors.ts';
import { DoorUnavailable } from '../../../src/sites/door/index.ts';
import { onConsentBack, registerSites, visitorNow } from '../../../src/sites/index.ts';
import { sourceOf } from '../../../src/sites/visits/source.ts';
import { inChange, outcomeById, outcomesOf } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import {
  chooseUnpaid,
  removeSiteNames,
  removeUnpaidChoices,
  setFeatures,
  setOverdue,
  setStatus,
} from '../support.ts';
import { foldAll, sumsIn, visitsIn } from '../visits/fold-support.ts';
import {
  anyAddress,
  Browser,
  consentsAt,
  countsInMemory,
  KEY,
  keepingSite,
  newStand,
  type Stand,
  told,
  tracesAt,
  visitorsAt,
} from './answers-support.ts';
import {
  beaconOf,
  busyVisitor,
  CUT,
  gate,
  LANDING,
  leftOf,
  NOTHING,
  newTicket,
  placesOf,
  sendBeacon,
} from './back-support.ts';
import { addVisitor } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const ran: string[] = [];
let leads: unknown[] = [];
/** The errors PostgreSQL raises in the next withdrawals; `NO_ANSWER`: it says nothing any more. */
const raises: string[] = [];
const stop = gate();
let site: Online;
let stand: Stand;
const sites: Online[] = [];
const newSite = async (): Promise<Online> => {
  const made = await keepingSite();
  sites.push(made);
  return made;
};
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  registerSites();
  onConsentBack('z-test', async (_tx, { all }) => void ran.push(`list ${all}`));
  onTakenBack('b-test', async (tx, given) => {
    ran.push('b');
    leads = [...given];
    const code = raises.shift();
    if (code === 'NO_ANSWER') throw Object.assign(new Error('no answer'), { code });
    if (code) await tx.query(`do $$ begin raise exception using errcode = '${code}'; end $$`);
    await stop.pass();
  });
  onTakenBack('a-test', async () => void ran.push('a'));
  site = await newSite();
});
beforeEach(() => {
  stand = newStand();
  ran.length = 0;
  raises.length = 0;
});
afterAll(async () => {
  await removeUnpaidChoices();
  await removeSiteNames();
  for (const { t } of sites) await purgeTenant(t.tenantId);
});

const YES = { what: 'all', language: 'en' };
const STATS = { what: 'chosen', stats: '1', language: 'en' };
const NO = { what: 'none', language: 'en' };
const UNASKED = { what: 'unasked', language: 'en' };
const holding = (
  token: string,
  nature: ConstructorParameters<typeof Browser>[2] = {},
  at = site,
) => {
  const browser = new Browser(stand, at, nature);
  browser.cookies.set(VISITOR_COOKIE, token);
  return browser;
};
const sendOrPress = (browser: Browser, fields: typeof YES) =>
  browser.nature.script ? browser.send(fields) : browser.press(fields);
const isThere = async (id: string, at = site) =>
  (await visitorsAt(at)).some((row) => row.id === id);
const input = (at: Online, over: Partial<GivenAnswer>): GivenAnswer => ({
  site: { tenantId: at.t.tenantId, siteId: at.siteId, host: at.host },
  ticket: newTicket(at),
  visitor: null,
  what: 'none',
  basis: 'no',
  scripted: true,
  mayAdd: false,
  language: 'en',
  fresh: false,
  from: null,
  ref: null,
  country: 'SE',
  now: new Date(),
  ...over,
});
const give = (at: Online, over: Partial<GivenAnswer>) =>
  giveAnswer(getTenantDb(at.t.tenantId), input(at, over), 1);

describe('everything', () => {
  it('leaves the id in the proof alone, in every column of every table', async () => {
    const at = await newSite();
    const browser = new Browser(stand, at);
    await browser.send({ ...YES, from: LANDING, ref: 'https://www.example.test/' });
    const [made] = await visitorsAt(at);
    const other = await busyVisitor(at);
    const kept = [await placesOf(at, other.id), await outcomeById(at.t, other.lead)];
    const busy = await busyVisitor(at);
    // The search finds what is there, in JSON too.
    expect(await placesOf(at, busy.id)).toEqual([
      'site_beacons.visitor_id',
      'site_outcomes.visitor_id',
      'site_visitors.id',
      'site_visits.visitor_id',
    ]);
    expect((await placesOf(at, busy.lead)).some((place) => /^outbox.*\.payload$/.test(place))).toBe(
      true,
    );
    expect(await placesOf(at, made?.id ?? '')).toEqual([
      'site_consents.visitor_id',
      'site_visitors.id',
    ]);

    expect(await told(await browser.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(await placesOf(at, made?.id ?? '')).toEqual(['site_consents.visitor_id']);
    expect(await placesOf(at, made?.token_hash ?? '')).toEqual([]);

    const before = await outcomeById(at.t, busy.booking);
    ran.length = 0;
    await holding(busy.token, {}, at).send(NO);
    expect(await placesOf(at, busy.id)).toEqual(['site_consents.visitor_id']);
    for (const id of [busy.lead, busy.booking]) {
      expect(await outcomeById(at.t, id)).toMatchObject({
        visitor_id: null,
        landing: null,
        consent: 'denied',
      });
    }
    // Kind, time and lead stay, and the other visitor is as before.
    expect(await outcomeById(at.t, busy.booking)).toEqual({
      ...before,
      visitor_id: null,
      landing: null,
      consent: 'denied',
    });
    expect([await placesOf(at, other.id), await outcomeById(at.t, other.lead)]).toEqual(kept);
    expect(ran).toEqual(['list true', 'a', 'b']);
    expect(leads).toEqual([busy.leadOf]);
  });

  it('the proof says who, what and why; the log and the event hold codes', async () => {
    for (const signal of [false, true]) {
      const { id, token } = await busyVisitor(site);
      const before = await tracesAt(site);
      await holding(token, { signal }).send(NO);
      const proof = (await consentsAt(site)).at(-1);
      const basis = signal ? 'signal' : 'no';
      expect(proof).toMatchObject({ visitor_id: id, basis, statistics: false, marketing: false });
      const after = await tracesAt(site);
      const detail = { consentId: proof?.id, what: 'none', basis };
      expect(after.audit.slice(before.audit.length)).toMatchObject([
        { action: 'site.consent', object_id: site.siteId, detail },
      ]);
      const events = after.events.slice(before.events.length);
      expect(events.map(({ topic, payload }) => [topic, payload])).toEqual([
        ['site.consent', { siteId: site.siteId, ...detail }],
      ]);
      expect(JSON.stringify(after)).not.toContain(id);
    }
  });

  it('a lead of two outcomes is told once', async () => {
    const busy = await busyVisitor(site);
    await inChange(site.t, (tx) =>
      tx.query(
        `update tenant.site_outcomes set lead_type_id = $3::uuid, lead_record_id = $4::uuid
          where tenant_id = $1::uuid and id = $2::uuid`,
        [tx.tenantId, busy.booking, busy.leadOf.typeId, busy.leadOf.recordId],
      ),
    );
    await give(site, { visitor: busy });
    expect(leads).toEqual([busy.leadOf]);
  });

  it('twice: the second finds nobody, writes nothing and is no error', async () => {
    const { id } = await busyVisitor(site);
    const refused = {
      state: 'given',
      token: null,
      answer: expect.objectContaining({ what: 'none' }),
    };
    expect(await give(site, { visitor: { id } })).toMatchObject(refused);
    const before = [await consentsAt(site), await tracesAt(site)];
    expect(await give(site, { visitor: { id }, basis: 'signal' })).toMatchObject(refused);
    expect([await consentsAt(site), await tracesAt(site)]).toEqual(before);
    const who = { siteId: site.siteId, visitorId: id, all: true };
    ran.length = 0;
    expect(await inChange(site.t, (tx) => takeBack(tx, who))).toBe(false);
    expect(ran).toEqual([]);
  });
});

describe('advertising alone', () => {
  const rows = (at: Online, table: 'site_beacons' | 'site_visits', id: string) =>
    rowsOf(
      at.t,
      `select * from tenant.${table}
        where tenant_id = $1::uuid and visitor_id = $2::uuid order by id`,
      [at.t.tenantId, id],
    );

  it('keeps the visits, and no whole address anywhere', async () => {
    const at = await newSite();
    const { id, token, lead, leadOf } = await busyVisitor(at);
    await insertBeacon(getTenantDb(at.t.tenantId), [
      { ...beaconOf(at, id), whole: null, cut: null },
      { ...beaconOf(at, id), whole: null },
    ]);
    const before = [await rows(at, 'site_beacons', id), await rows(at, 'site_visits', id)] as const;
    expect(await placesOf(at, 'Click987')).toEqual([
      'site_beacons.source',
      'site_outcomes.landing',
      'site_visitors.landing',
      'site_visits.landing',
    ]);
    const browser = holding(token, {}, at);
    expect(await told(await browser.send(STATS))).toEqual([200, { do: 'track' }]);
    expect([browser.token, browser.answer]).toEqual([token, expect.stringMatching(/stats\.yes$/)]);
    expect(await placesOf(at, 'Click987')).toEqual([]);
    expect(await visitorsAt(at)).toMatchObject([{ id, marketing: false, landing: CUT }]);
    expect(await outcomeById(at.t, lead)).toMatchObject({
      visitor_id: id,
      landing: CUT,
      consent: 'denied',
    });
    // Nothing else of a page view or a visit has changed.
    const source = { from: CUT, ref: 'www.example.test' };
    expect(await rows(at, 'site_beacons', id)).toEqual(
      before[0].map((row) => (row.source === null ? row : { ...row, source })),
    );
    expect(await rows(at, 'site_visits', id)).toEqual(
      before[1].map((row) => ({ ...row, landing: null })),
    );
    expect(ran).toEqual(['list false', 'a', 'b']);
    expect(leads).toEqual([leadOf]);
    expect((await consentsAt(at)).at(-1)).toMatchObject({
      visitor_id: id,
      basis: 'yes',
      statistics: true,
      marketing: false,
    });
    // And then the rest.
    await browser.send(NO);
    expect(await leftOf(at, id)).toEqual(NOTHING);
  });

  it('takes the mark of a click id from what a visit remembers, and no page view brings it back', async () => {
    const at = await newSite();
    const { id } = await addVisitor(at.t, at.siteId, { landing: LANDING });
    const other = await addVisitor(at.t, at.siteId, { landing: LANDING });
    const { click, campaign } = sourceOf(LANDING, null);
    const visit = async (of = id) => (await visitsIn(at)).filter((row) => row.visitor_id === of);
    for (const one of [id, other.id]) await sendBeacon(at, one);
    await foldAll(at.t);
    const [before] = await visit();
    const theirs = await visit(other.id);
    expect(before?.counted.once).toEqual([`arrival ${click} ${campaign}`]);
    expect(await placesOf(at, click)).toEqual(['site_visits.counted']);
    const sums = await sumsIn(at);

    // One page view waits when the consent ends, and one comes after it.
    await sendBeacon(at, id);
    await give(at, { visitor: { id }, what: 'stats', basis: 'yes' });
    const cut = { ...before?.counted, once: [`arrival  ${campaign}`] };
    expect(await visit()).toEqual([{ ...before, landing: null, counted: cut }]);
    await sendBeacon(at, id);
    await foldAll(at.t);
    expect(await visit()).toMatchObject([
      { landing: null, utm: { source: 'paper' }, counted: { once: cut.once, views: 3 } },
    ]);
    // The same arrival, cut, is no second one.
    const day = Object.keys(sums).find((key) => key.endsWith(' view'));
    expect(await sumsIn(at)).toEqual({ ...sums, [day ?? '']: 4 });
    expect(await visit(other.id)).toEqual(theirs);
  });
});

describe('wherever the site can be seen', () => {
  const modes: [string, (at: Online) => Promise<unknown>][] = [
    ['open', async () => {}],
    ['a presentation', (at) => setOverdue(at.t.tenantId, 15)],
    [
      'pages',
      async (at) => {
        await chooseUnpaid(at.t.tenantId, 'keep');
        await setOverdue(at.t.tenantId, 31);
      },
    ],
    ['the feature off', (at) => setFeatures(at.t.tenantId, { 'sites.tracking': false })],
  ];
  it.each(modes)('%s, with and without script', async (_name, close) => {
    const at = await newSite();
    const [one, two] = [await busyVisitor(at), await busyVisitor(at, { basis: 'not_asked' })];
    await close(at);
    stand.clock.ahead = 60_000;
    const script = holding(one.token, {}, at);
    expect(await told(await script.send(NO))).toEqual([200, { do: 'quiet' }]);
    const person = holding(two.token, { script: false }, at);
    const answer = await person.press(NO);
    expect([answer.status, answer.headers.get('location')]).toEqual([303, '/_s/c?said=saved']);
    expect(await (await person.get('/_s/c?said=saved')).text()).toContain('You have refused');
    for (const browser of [script, person]) {
      expect([browser.token, browser.answer]).toEqual([
        undefined,
        expect.stringMatching(/none\.no$/),
      ]);
    }
    for (const { id } of [one, two]) expect(await leftOf(at, id)).toEqual(NOTHING);
  });

  it('where it cannot be seen it is the plain 404, and nothing is called done', async () => {
    const at = await newSite();
    const { id, token } = await busyVisitor(at);
    await setStatus(at.t, at.siteId, 'paused');
    stand.clock.ahead = 60_000;
    const answer = await holding(token, {}, at).send(NO);
    expect([answer.status, await answer.text()]).toEqual([404, '404']);
    expect(answer.headers.has('set-cookie')).toBe(false);
    expect(await isThere(id, at)).toBe(true);
  });
});

describe('the signal of the browser', () => {
  it('takes a yes back once, and a yes by hand after it stays', async () => {
    const at = await newSite();
    const browser = new Browser(stand, at, { country: 'US' });
    await browser.send(YES);
    browser.nature.signal = true;
    await browser.send(NO);
    expect([browser.token, await visitorsAt(at)]).toEqual([undefined, []]);
    expect(await told(await browser.send(YES))).toEqual([200, { do: 'track' }]);
    const after = [await visitorsAt(at), await consentsAt(at)];
    expect((await consentsAt(at)).map(({ basis }) => basis)).toEqual([
      'yes',
      'signal',
      'yes_over_signal',
    ]);
    // What the script alone sends is no word against what was said by hand.
    const cookies = [...browser.cookies];
    const stands = await browser.send(UNASKED);
    expect(await told(stands)).toEqual([200, { do: 'track' }]);
    expect(stands.headers.has('set-cookie')).toBe(false);
    expect([[...browser.cookies], await visitorsAt(at), await consentsAt(at)]).toEqual([
      cookies,
      ...after,
    ]);
    // By hand it goes, signal or not.
    await browser.send(NO);
    expect(await visitorsAt(at)).toEqual([]);
  });
});

describe('the number of changed answers', () => {
  const key = (rows: Map<string, number>) =>
    [...rows.keys()].filter((name) => name.startsWith('consent-change:'));

  it('the 21st writes nothing and is quiet; what is taken back is never counted', async () => {
    const counts = countsInMemory();
    stand = newStand({ count: counts.count });
    const { id, token } = await busyVisitor(site, { marketing: false });
    // From a new address each time.
    const from = () => holding(token, { ip: anyAddress() });
    for (let n = 1; n <= CHANGES.max; n += 1) {
      expect(await told(await from().send(YES))).toEqual([200, { do: 'track' }]);
    }
    const before = [await visitorsAt(site), await consentsAt(site), await tracesAt(site)];
    for (const [fields, country] of [
      [YES, 'SE'],
      [UNASKED, 'US'],
    ] as const) {
      const browser = holding(token, { ip: anyAddress(), country });
      const above = await browser.send(fields);
      expect(await told(above)).toEqual([200, { do: 'quiet' }]);
      expect(above.headers.has('set-cookie')).toBe(false);
    }
    const page = await holding(token, { ip: anyAddress(), script: false }).press(YES);
    expect([page.status, page.headers.has('set-cookie')]).toEqual([503, false]);
    expect(await page.text()).toContain('could not be saved');
    expect([await visitorsAt(site), await consentsAt(site), await tracesAt(site)]).toEqual(before);

    const [name = '', ...more] = key(counts.rows);
    expect(more).toEqual([]);
    expect(name).not.toContain(id);
    const counted = counts.rows.get(name);
    expect(await told(await from().send(STATS))).toEqual([200, { do: 'track' }]);
    expect((await visitorsAt(site)).find((row) => row.id === id)?.marketing).toBe(false);
    // Advertising is off already: this takes nothing back.
    expect(await told(await from().send(STATS))).toEqual([200, { do: 'quiet' }]);
    expect(counts.rows.get(name)).toBe((counted ?? 0) + 1);
    expect(await told(await from().send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(counts.rows.get(name)).toBe((counted ?? 0) + 1);
    expect(await isThere(id)).toBe(false);
  });

  it('a number that cannot be asked holds up a changed answer, never a withdrawal', async () => {
    const counts = countsInMemory();
    stand = newStand({
      count: async (name, rule) => {
        if (/^consent-(change|no|new)/.test(name)) throw new DoorUnavailable('no answer in time');
        return counts.count(name, rule);
      },
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { id, token } = await busyVisitor(site);
      expect((await holding(token).send(YES)).status).toBe(503);
      expect(await told(await holding(token).send(STATS))).toEqual([200, { do: 'track' }]);
      expect(await told(await holding(token).send(NO))).toEqual([200, { do: 'quiet' }]);
      expect(await isThere(id)).toBe(false);
    } finally {
      error.mockRestore();
    }
  });
});

describe('a database that ended the change', () => {
  it('is asked again, three times in all, and only for a clash', async () => {
    const failing = (code: string, times: number) => {
      const run = vi.fn(async () => {
        if (run.mock.calls.length <= times) throw Object.assign(new Error('ended'), { code });
        return 'done';
      });
      return run;
    };
    for (const code of ['40P01', '40001']) {
      const twice = failing(code, 2);
      expect(await withTries(twice, 3)).toBe('done');
      expect(twice).toHaveBeenCalledTimes(3);
      const ever = failing(code, 9);
      await expect(withTries(ever, 3)).rejects.toMatchObject({ code });
      expect(ever).toHaveBeenCalledTimes(3);
      const once = failing(code, 9);
      await expect(withTries(once, 1)).rejects.toMatchObject({ code });
      expect(once).toHaveBeenCalledTimes(1);
    }
    const other = failing('57014', 1);
    await expect(withTries(other, 3)).rejects.toMatchObject({ code: '57014' });
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('twice, then done: one proof. Every time: 503, no cookie, and the page says so', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      stand = newStand({}, 3);
      const first = await busyVisitor(site);
      const before = (await consentsAt(site)).length;
      raises.push('40P01', '40001');
      expect(await told(await holding(first.token).send(NO))).toEqual([200, { do: 'quiet' }]);
      expect((await consentsAt(site)).length).toBe(before + 1);
      expect(await isThere(first.id)).toBe(false);

      // Three is what whoever names no number gets.
      const second = await busyVisitor(site);
      raises.push('40P01', '40P01');
      await giveAnswer(getTenantDb(site.t.tenantId), input(site, { visitor: second }));
      expect(await isThere(second.id)).toBe(false);

      const { id, token } = await busyVisitor(site);
      const rows = async () => [
        await visitorsAt(site),
        await consentsAt(site),
        await outcomesOf(site.t),
        await tracesAt(site),
      ];
      const there = await rows();
      for (const codes of [['40P01', '40001', '40P01'], ['57014'], ['55P03'], ['NO_ANSWER']]) {
        for (const script of [true, false]) {
          raises.push(...codes);
          const browser = holding(token, { script });
          const answer = await sendOrPress(browser, NO);
          expect([answer.status, answer.headers.has('set-cookie')]).toEqual([503, false]);
          expect(answer.headers.has('x-door')).toBe(false);
          const text = await answer.text();
          if (!script) expect(text).toContain('Your answer could not be saved');
          expect(text).not.toContain('You have refused');
          expect(raises).toEqual([]);
          expect(await rows()).toEqual(there);
        }
      }
      expect(error.mock.calls.map(([what]) => what)).toEqual(Array(8).fill('sites.consent_undone'));
      expect(JSON.stringify(error.mock.calls)).not.toContain(id);
      // And the next one is done.
      await holding(token).send(NO);
      expect(await isThere(id)).toBe(false);
    } finally {
      error.mockRestore();
    }
  });

  it('killed between the change and the answer: the next sending says it is done', async () => {
    const at = await newSite();
    for (const script of [true, false]) {
      const { id, token } = await busyVisitor(at);
      const browser = holding(token, { script }, at);
      // The reply is never seen, so the cookie is still there.
      if (script) {
        const ticket = browser.ticket('consent-back');
        await browser.deliver(browser.request(NO, { ticket }));
        const again = await browser.deliver(browser.request(NO, { ticket }));
        const said = (await again.json()) as { repeat: boolean; ticket: string };
        expect(said.repeat).toBe(true);
        const proofs = (await consentsAt(at)).length;
        const last = browser.see(
          await browser.deliver(browser.request(NO, { ticket: said.ticket })),
        );
        expect(await told(last)).toEqual([200, { do: 'quiet' }]);
        expect((await consentsAt(at)).length).toBe(proofs);
      } else {
        const lost = [...browser.cookies];
        await browser.press(NO);
        browser.cookies.clear();
        for (const [name, value] of lost) browser.cookies.set(name, value);
        const last = await browser.press(NO);
        expect(last.headers.get('location')).toBe('/_s/c?said=saved');
      }
      expect([browser.token, browser.answer]).toEqual([
        undefined,
        expect.stringMatching(/none\.no$/),
      ]);
      expect(await leftOf(at, id)).toEqual(NOTHING);
    }
  });

  it('the same when the ticket of that refusal was used for other words before', async () => {
    const at = await newSite();
    for (const signal of [false, true]) {
      const { id, token } = await busyVisitor(at);
      const browser = holding(token, { signal }, at);
      const ticket = browser.ticket('consent-back');
      /** With the used ticket: the door asks once, and then lets it through. */
      const sendUsed = async (fields: typeof YES) => {
        const asked = await browser.deliver(browser.request(fields, { ticket }));
        const said = (await asked.json()) as { repeat: boolean; ticket: string };
        expect(said.repeat).toBe(true);
        return browser.deliver(browser.request(fields, { ticket: said.ticket }));
      };
      await browser.deliver(browser.request(YES, { ticket }));
      // This reply is never seen, so the cookie is still there.
      expect(await told(await sendUsed(NO))).toEqual([200, { do: 'quiet' }]);
      const proofs = await consentsAt(at);
      expect(proofs.at(-1)).toMatchObject({ visitor_id: id, basis: signal ? 'signal' : 'no' });
      expect(await told(browser.see(await sendUsed(NO)))).toEqual([200, { do: 'quiet' }]);
      expect([browser.token, browser.answer]).toEqual([
        undefined,
        expect.stringMatching(/none\.no$/),
      ]);
      expect(await consentsAt(at)).toEqual(proofs);
      expect(await leftOf(at, id)).toEqual(NOTHING);
    }
  });
});

describe('what this process remembers', () => {
  const ref = () => ({ tenantId: site.t.tenantId, siteId: site.siteId, host: site.host });
  const seen = (token: string) => readVisitor(holding(token).request(NO), ref());

  it('is forgotten at once, also what was read while the change was open', async () => {
    const { id, token } = await busyVisitor(site);
    expect((await seen(token))?.id).toBe(id);
    const { entered, release } = stop.arm();
    const back = holding(token).send(NO);
    await entered;
    expect((await seen(token))?.id).toBe(id);
    release();
    await back;
    expect(await seen(token)).toBeNull();

    // Read behind its last statement too, before it is committed.
    const late = await busyVisitor(site);
    await inChange(site.t, async (tx) => {
      await takeBack(tx, { siteId: site.siteId, visitorId: late.id, all: true });
      for (let n = 0; n < 2; n += 1) expect((await seen(late.token))?.id).toBe(late.id);
    });
    expect(await seen(late.token)).toBeNull();

    const second = await busyVisitor(site);
    expect(await seen(second.token)).toMatchObject({ marketing: true });
    await holding(second.token).send(STATS);
    expect(await seen(second.token)).toMatchObject({ marketing: false, landingUrl: CUT });
  });

  it('in another process for 60 s, and nothing can be written of it', async () => {
    const { id, token } = await busyVisitor(site);
    await holding(token).send(NO);
    const stale = { visitorId: id, landingUrl: LANDING, consent: 'granted' } as const;
    expect(await inChange(site.t, (tx) => visitorNow(tx, site.siteId, stale))).toEqual({
      visitorId: null,
      landingUrl: null,
      consent: 'denied',
    });
    expect(await sendBeacon(site, id)).toBe(0);
  });
});

describe('somebody else’s consent', () => {
  it('another visitor’s, and one of another site, stay as they are', async () => {
    const mine = await busyVisitor(site);
    const sister = await newSite();
    const theirs = await busyVisitor(sister);
    const before = [await visitorsAt(sister), await outcomesOf(sister.t), await consentsAt(sister)];
    // The cookie of another site's visitor is that of somebody who is gone.
    const stranger = holding(theirs.token);
    expect(await told(await stranger.send(NO))).toEqual([200, { do: 'quiet' }]);
    await give(site, { visitor: { id: theirs.id } });
    const who = { siteId: site.siteId, visitorId: theirs.id, all: true };
    expect(await inChange(site.t, (tx) => takeBack(tx, who))).toBe(false);
    expect([
      await visitorsAt(sister),
      await outcomesOf(sister.t),
      await consentsAt(sister),
    ]).toEqual(before);
    expect(await isThere(mine.id)).toBe(true);
    // Nor does a ticket of a browser of its own reach anybody: it made nobody.
    await new Browser(stand, site).send(NO);
    await give(site, { ticket: newTicket(site, newId()) });
    expect(await isThere(mine.id)).toBe(true);
    // Another site of the same company.
    const other = { siteId: newId(), visitorId: mine.id, all: true };
    expect(await inChange(site.t, (tx) => takeBack(tx, other))).toBe(false);
    expect(await isThere(mine.id)).toBe(true);
  });

  it('a ticket used for other words by somebody who has a visitor: taken back at once', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    const ticket = newTicket(site);
    await give(site, { ticket, visitor: { id }, what: 'all', basis: 'yes', mayAdd: true });
    const words = { ...ticket, digest: 'e'.repeat(32) };
    expect(await give(site, { ticket: words, visitor: { id } })).toMatchObject({
      state: 'given',
      answer: { what: 'none' },
    });
    expect(await isThere(id)).toBe(false);
    // The yes once more, with or without the cookie, is the refusal.
    for (const visitor of [{ id }, null]) {
      expect(
        await give(site, { ticket, visitor, what: 'all', basis: 'yes', mayAdd: true }),
      ).toMatchObject({ state: 'given', token: null, answer: { what: 'none' } });
    }
    expect((await holding(token).send(YES)).headers.getSetCookie().join()).not.toContain('.yes');
  });
});
