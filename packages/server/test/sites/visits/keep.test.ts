// The job `sites.visits-clean` (step TWS3S11, packages/server/src/sites/visits/keep.ts;
// autobuild/SPEC.md Q45.310): how long each thing is kept, on both sides of its border and the same as
// the visitor was told; on a database that sleeps, with the folding stuck and the features off; who is
// taken for a lost visitor and who never; killed anywhere, and beside whoever writes at that moment.
// Companies of this file only; the clock is the one given to the run.
import { readFileSync } from 'node:fs';
import { AUDIT_LOG_SOURCE, getTenantDb, insertBeacon, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { jobByName, MAX_SLEEP_MS, mayWaitDue, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { takeBack } from '../../../src/sites/consent/back.ts';
import { registerSites } from '../../../src/sites/index.ts';
import { foldBeacons } from '../../../src/sites/visits/fold.ts';
import { SITES_VISITS_CLEAN_JOB } from '../../../src/sites/visits/jobs.ts';
import { cleanVisits, KEPT, LATE_MS, LOST } from '../../../src/sites/visits/keep.ts';
import { Browser, KEY, keepingSite, newStand, visitorsAt } from '../consent/answers-support.ts';
import { beaconOf, gate, placesOf } from '../consent/back-support.ts';
import { inChange } from '../seams-support.ts';
import { type Online, SITES } from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import { removeSiteNames, setFeatures, tenantSql } from '../support.ts';
import { type At, addSite, context, foldAll, HOUR, MINUTE, tell } from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

const DAY = 24 * HOUR;
const T0 = Date.parse('2026-12-14T10:00:00Z');
const LANDING = '/offer?utm_source=paper&gclid=Click987';

const tenants: TestTenant[] = [];
let t: TestTenant;
let site: At;
beforeAll(() => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  registerSites();
});
beforeEach(async () => {
  t = await createTestTenant();
  tenants.push(t);
  site = await addSite(t);
  // The first change of a company notes the day, and whoever comes beside it waits for that.
  await inChange(t, async () => {});
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await removeSiteNames();
  for (const one of tenants) await purgeTenant(one.tenantId);
});

type Table =
  | 'site_beacons'
  | 'site_consents'
  | 'site_outcomes'
  | 'site_steps'
  | 'site_visitors'
  | 'site_visits';
/** Writes a row as the migrator, whom the triggers let through; its id. */
async function plant(table: Table, row: Record<string, unknown>, at: At = site): Promise<string> {
  const whole: Record<string, unknown> = {
    tenant_id: at.t.tenantId,
    id: newId(),
    site_id: at.siteId,
    ...row,
  };
  const names = Object.keys(whole);
  await tenantSql(at.t, 'migrator', [
    [
      `insert into tenant.${table} (${names.join(', ')})
       values (${names.map((_, i) => `$${i + 1}`).join(', ')})`,
      names.map((name) => whole[name]),
    ],
  ]);
  return whole.id as string;
}
const iso = (at: number): string => new Date(at).toISOString();
const visitor = (made: number, over = {}, at = site) =>
  plant(
    'site_visitors',
    {
      token_hash: `${newId()}${newId()}`.replaceAll('-', ''),
      basis: 'yes',
      scripted: true,
      marketing: true,
      landed_at: iso(made),
      created_at: iso(made),
      ...over,
    },
    at,
  );
const visit = (visitorId: string, began: number, over = {}, at = site) =>
  plant(
    'site_visits',
    {
      visitor_id: visitorId,
      started_at: iso(began),
      ended_at: iso(began),
      first_page: 'home',
      version_id: at.versionId,
      ...over,
    },
    at,
  );
const outcome = (visitorId: string | null, time: number, over = {}, at = site) =>
  plant(
    'site_outcomes',
    {
      version_id: at.versionId,
      page_key: 'home',
      section_id: 'contact',
      via: 'form',
      source_id: newId(),
      kind: 'lead',
      at: iso(time),
      visitor_id: visitorId,
      type_id: newId(),
      record_id: newId(),
      consent: 'granted',
      ...over,
    },
    at,
  );
const step = (visitorId: string, visitId: string | null, time: number) =>
  plant('site_steps', {
    kind: 'signup',
    source_id: newId(),
    subject_id: newId(),
    visitor_id: visitorId,
    visit_id: visitId,
    at: iso(time),
  });
const consent = (visitorId: string | null, at: string) =>
  tenantSql(t, 'migrator', [
    [
      `insert into tenant.site_consents
         (tenant_id, id, site_id, visitor_id, at, basis, statistics, marketing, wording, language)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, now() - $5::interval, 'yes', true, true, 1, 'en')`,
      [t.tenantId, newId(), site.siteId, visitorId, at],
    ],
  ]);
const view = (visitorId: string, at: number) => tell(site, [{ visitorId, at, events: ['view'] }]);

const all = <R extends Record<string, unknown>>(table: Table, one = t): Promise<R[]> =>
  rowsOf<R>(one, `select * from tenant.${table} where tenant_id = $1::uuid order by id`, [
    one.tenantId,
  ]);
const count = async (table: Table, one = t) => (await all(table, one)).length;
const row = async <R extends Record<string, unknown>>(table: Table, id: string) =>
  (await all<R>(table)).find((r) => r.id === id);

/** Runs the job at this time until it asks for no further run. */
async function clean(at: number, most?: number, one = t): Promise<void> {
  const options = { now: new Date(at), ...(most === undefined ? {} : { most }) };
  while ((await cleanVisits(context(one), options)) !== undefined);
}
const cleanings = async () =>
  (
    await rowsOf<{ detail: { what: string; rows: number } }>(
      t,
      `select a.detail from ${AUDIT_LOG_SOURCE} a
        where a.tenant_id = $1::uuid and a.action = 'site.visits.clean' order by a.id`,
      [t.tenantId],
    )
  ).map(({ detail }) => detail);

describe('the promise', () => {
  it('is defined once, every hour, under core, for an account that does not pay and one that closed', () => {
    resetJobs();
    registerServerJobs();
    registerServerJobs();
    expect(jobByName(SITES_VISITS_CLEAN_JOB)).toMatchObject({
      queue: 'bulk',
      feature: 'core',
      account: 'settles',
    });
    expect(registeredSchedules().filter((s) => s.name === SITES_VISITS_CLEAN_JOB)).toEqual([
      expect.objectContaining({ everySeconds: 3_600, mayWait: true, among: expect.any(Function) }),
    ]);
  });

  it('is the same in the code, in the text every visitor can read, and in the contract', () => {
    const file = (path: string) =>
      readFileSync(new URL(`../../../../../${path}`, import.meta.url), 'utf8');
    const beaconHours = (KEPT.beaconMs + LATE_MS) / HOUR;
    for (const language of ['en', 'sv', 'ar']) {
      const texts = JSON.parse(file(`packages/site/locales/${language}.json`));
      const numbers = (name: string) => (texts[name].match(/\d+/g) ?? []).map(Number);
      expect(numbers('legal.visits.time')).toEqual([
        beaconHours,
        KEPT.visitDays,
        KEPT.ledVisitDays,
        KEPT.visitorDays,
        KEPT.consentMonths,
      ]);
      expect(numbers('visits.time')).toEqual([KEPT.visitDays, KEPT.ledVisitDays]);
    }
    expect(file('docs/contracts/tenancy.md')).toContain(
      `a page view is a working row that lives at most ${beaconHours} hours`,
    );
    // The latest pass of a database that sleeps: an hour awake without a claim, and the longest sleep.
    expect(2 * MAX_SLEEP_MS).toBeLessThan(LATE_MS);
  });
});

describe('each thing goes when its time is over, and not before', () => {
  it.each<[string, number, Table, (visitorId: string) => Promise<unknown>]>([
    ['a page view', 22 * HOUR, 'site_beacons', (id) => view(id, T0)],
    ['a visit', 90 * DAY, 'site_visits', (id) => visit(id, T0)],
    [
      'a visit that led to something',
      400 * DAY,
      'site_visits',
      (id) => visit(id, T0, { outcome: 'sale' }),
    ],
  ])('%s', async (_what, kept, table, make) => {
    await make(await visitor(T0 + kept - 10 * DAY, { scripted: false }));
    await clean(T0 + kept - 1);
    expect(await count(table)).toBe(1);
    await clean(T0 + kept);
    expect(await count(table)).toBe(0);
    expect(await count('site_visitors')).toBe(1);
  });

  it('a visitor, three hours before the 400 days that are promised as the most', async () => {
    await visitor(T0, { scripted: false });
    await clean(T0 + 400 * DAY - 3 * HOUR - 1);
    expect(await count('site_visitors')).toBe(1);
    await clean(T0 + 400 * DAY - 3 * HOUR);
    expect(await count('site_visitors')).toBe(0);
  });

  it('the address of an arrival after 90 days, at the visitor and at the visit that stays', async () => {
    const arrival = { landing: LANDING, referrer_host: 'search.example.test' };
    const who = await visitor(T0, arrival);
    const led = await visit(who, T0, { ...arrival, landing_page: '/offer', outcome: 'lead' });
    await clean(T0 + 90 * DAY - 1);
    expect(await row('site_visitors', who)).toMatchObject(arrival);
    expect(await row('site_visits', led)).toMatchObject(arrival);
    await clean(T0 + 90 * DAY);
    const empty = { landing: null, referrer_host: null };
    expect(await row('site_visitors', who)).toMatchObject(empty);
    expect(await row('site_visits', led)).toMatchObject({
      ...empty,
      landing_page: '/offer',
      outcome: 'lead',
    });
  });

  it('the address of an outcome after 30 days, with a visitor or without', async () => {
    const mine = await outcome(await visitor(T0), T0, { landing: LANDING });
    const nobodys = await outcome(null, T0, { landing: '/offer' });
    const was = await row('site_outcomes', mine);
    await clean(T0 + 30 * DAY - 1);
    expect(await row('site_outcomes', mine)).toEqual(was);
    await clean(T0 + 30 * DAY);
    expect(await row('site_outcomes', mine)).toEqual({ ...was, landing: null });
    expect(await row('site_outcomes', nobodys)).toMatchObject({ landing: null });
  });

  it('what a visit has counted, a day after its end, however long it goes on', async () => {
    const counted = JSON.stringify({ views: 3, once: ['seen v home hero'] });
    const long = await visit(await visitor(T0), T0, { ended_at: iso(T0 + 2 * DAY), counted });
    await clean(T0 + 3 * DAY - 1);
    expect(await row('site_visits', long)).toMatchObject({ counted: { views: 3 } });
    await clean(T0 + 3 * DAY);
    expect(await row('site_visits', long)).toMatchObject({ counted: {} });
    const said = (await cleanings()).length;
    await clean(T0 + 4 * DAY);
    expect(await cleanings()).toHaveLength(said);
  });

  it('a consent after 25 months by the clock of the database, which refuses a day less', async () => {
    await consent(null, '25 months');
    await consent(null, '25 months -1 day');
    await expect(
      tenantSql(t, 'client', [
        ['delete from tenant.site_consents where tenant_id = $1::uuid', [t.tenantId]],
      ]),
    ).rejects.toMatchObject({ code: '42501', message: 'SITE_ROW_FIXED' });
    // Our clock is ahead: what the database would refuse is not tried, and the run does not fail.
    await clean(Date.now() + 30 * DAY);
    expect(await count('site_consents')).toBe(1);
    await clean(Date.now() - 2 * DAY);
    expect(await count('site_consents')).toBe(1);
  });
});

describe('a visit', () => {
  it('whose outcome was never counted, because the feature was off, has led to something all the same', async () => {
    const who = await visitor(T0, { scripted: false });
    const led = await visit(who, T0, { ended_at: iso(T0 + MINUTE) });
    const other = await visit(who, T0 + DAY);
    await outcome(who, T0 + 31 * MINUTE, { kind: 'booking' });
    await clean(T0 + 92 * DAY);
    expect(await all('site_visits')).toMatchObject([{ id: led, outcome: 'booking' }]);
    expect(other).not.toBe(led);
    await clean(T0 + 400 * DAY);
    expect(await count('site_visits')).toBe(0);
  });

  it('of a visitor somebody holds is passed over, and the run comes again', async () => {
    const who = await visitor(T0, { scripted: false });
    await visit(who, T0);
    const now = new Date(T0 + 90 * DAY);
    const stop = gate();
    const { entered, release } = stop.arm();
    const withdrawal = inChange(t, async (tx) => {
      await tx.query('select 1 from tenant.site_visitors where tenant_id = $1::uuid for update', [
        tx.tenantId,
      ]);
      await stop.pass();
      await takeBack(tx, { siteId: site.siteId, visitorId: who, all: true });
    });
    await entered;
    // Also when what is held fills the whole slice: it is not asked for again at once.
    for (const most of [1, 1_000]) {
      expect(await cleanVisits(context(t), { now, most })).toEqual({
        again: { afterSeconds: 60, loop: true },
      });
    }
    expect(await count('site_visits')).toBe(1);
    // So is the visitor, whose own time is over by this clock.
    expect(await cleanVisits(context(t), { now: new Date(T0 + 400 * DAY) })).toEqual({
      again: { afterSeconds: 60, loop: true },
    });
    expect(await count('site_visitors')).toBe(1);
    release();
    await withdrawal;
    expect(await cleanVisits(context(t), { now })).toBeUndefined();
    expect(await count('site_visits')).toBe(0);
  });
});

describe('a visitor who is gone by age', () => {
  it('is named nowhere but in the proofs; outcomes, steps and what has time left stay as they are', async () => {
    const who = await visitor(T0);
    const end = T0 + 400 * DAY;
    await consent(who, '1 day');
    const led = await visit(who, T0 + 300 * DAY, { outcome: 'lead' });
    const last = await visit(who, T0 + 364 * DAY, {
      landing: LANDING,
      referrer_host: 'a.example.test',
    });
    const unmarked = await visit(who, T0 + 200 * DAY);
    await outcome(who, T0 + 200 * DAY);
    const sale = await outcome(who, T0 + 300 * DAY);
    const signup = await step(who, led, T0 + 300 * DAY);
    // He or she is on the website at this very moment.
    await view(who, end - MINUTE);
    const [soldWas, signupWas] = [
      await row('site_outcomes', sale),
      await row('site_steps', signup),
    ];
    const places = ['beacons', 'consents', 'outcomes', 'steps', 'visits'].map((n) => `site_${n}`);
    expect(await placesOf({ t }, who)).toEqual(
      [...places.map((table) => `${table}.visitor_id`), 'site_visitors.id'].sort(),
    );

    await clean(end);
    expect(await count('site_visitors')).toBe(0);
    expect(await placesOf({ t }, who)).toEqual(['site_consents.visitor_id']);
    expect(await row('site_outcomes', sale)).toEqual({ ...soldWas, visitor_id: null });
    expect(await row('site_steps', signup)).toEqual({ ...signupWas, visitor_id: null });
    expect(await row('site_visits', led)).toMatchObject({ outcome: 'lead', visitor_id: led });
    // Its outcome was not marked yet, and nothing leads from one to the other any more.
    expect(await row('site_visits', unmarked)).toMatchObject({ outcome: 'lead' });
    expect(await row('site_visits', last)).toMatchObject({ landing: null, visitor_id: last });

    // Each still goes at its own time.
    await clean(T0 + (364 + 90) * DAY);
    expect((await all('site_visits')).map((v) => v.id).sort()).toEqual([led, unmarked].sort());
    await clean(T0 + 600 * DAY);
    expect((await all('site_visits')).map((v) => v.id)).toEqual([led]);
    await clean(T0 + 700 * DAY);
    expect(await count('site_visits')).toBe(0);
  });

  it('every table that names a visitor of a website is known to the cleaning', async () => {
    // A table that is new here needs its part in `agedVisitors` of keep.ts. The widget of the inbox
    // has visitors of its own, whose ids are texts.
    const rows = await rowsOf<{ name: string }>(
      t,
      `select c.table_name::text as name from information_schema.columns c
        where c.table_schema = 'tenant' and c.column_name = 'visitor_id' and c.data_type = 'uuid'
        order by 1`,
    );
    expect(rows.map(({ name }) => name)).toEqual([
      'site_beacons',
      'site_consents',
      'site_outcomes',
      'site_steps',
      'site_visits',
    ]);
  });
});

describe('who is taken for a lost visitor', () => {
  it.each<[string, number, boolean]>([
    ['59 minutes', 59 * MINUTE, true],
    ['61 minutes', 61 * MINUTE, false],
    ['23 hours', 23 * HOUR, false],
    ['25 hours', 25 * HOUR, true],
  ])('made %s ago without a trace', async (_age, age, stays) => {
    await visitor(T0 - age);
    await clean(T0);
    expect(await count('site_visitors')).toBe(stays ? 1 : 0);
  });

  it.each<[string, (id: string) => Promise<unknown>]>([
    ['a visit', (id) => visit(id, T0 - 2 * HOUR)],
    ['a page view', (id) => view(id, T0 - 2 * HOUR)],
    ['an outcome', (id) => outcome(id, T0 - 2 * HOUR)],
    ['a step', (id) => step(id, null, T0 - 2 * HOUR)],
  ])('nobody who left %s', async (_what, leave) => {
    await leave(await visitor(T0 - 2 * HOUR));
    await clean(T0);
    expect(await count('site_visitors')).toBe(1);
  });

  it('nobody who answered without our script: no page view ever comes of them', async () => {
    await visitor(T0, { scripted: false });
    for (const later of [2 * HOUR, 23 * HOUR, 300 * DAY]) {
      await clean(T0 + later);
      expect(await count('site_visitors')).toBe(1);
    }
  });

  it.each<[string, number]>([
    ['every hour', HOUR],
    ['every 100 minutes', 100 * MINUTE],
    ['as late as they can', 2 * HOUR - 1],
  ])('nobody whose page view was thrown away unread, with passes %s', async (_when, every) => {
    // The folding is stuck.
    const who = await visitor(T0);
    await view(who, T0);
    for (let at = T0 + every; at < T0 + 30 * HOUR; at += every) await clean(at);
    expect(await count('site_beacons')).toBe(0);
    expect(await count('site_visitors')).toBe(1);
    await view(who, T0 + 30 * HOUR);
    expect(await count('site_beacons')).toBe(1);
  });

  it('nobody on day 91, when the visits are gone: the next page view is written', async () => {
    const who = await visitor(T0);
    await view(who, T0);
    await foldAll(t, { now: new Date(T0 + MINUTE) });
    for (const later of [HOUR, DAY, 89 * DAY]) await clean(T0 + later);
    expect(await count('site_visits')).toBe(1);
    await clean(T0 + 91 * DAY);
    expect([await count('site_visits'), await count('site_visitors')]).toEqual([0, 1]);
    await view(who, T0 + 91 * DAY);
    await foldAll(t, { now: new Date(T0 + 91 * DAY + MINUTE) });
    expect(await count('site_visits')).toBe(1);
  });

  it('one whose first page view comes while the pass looks: written and kept, or gone and not written', async () => {
    const write = (who: string) =>
      insertBeacon(getTenantDb(t.tenantId), [
        { ...beaconOf({ ...site, t, approvalId: '' }, who), at: new Date(T0) },
      ]);
    const seen: string[] = [];
    for (let at = 0; at <= 2; at += 1) {
      const who = await visitor(T0 - 2 * HOUR);
      let written: Promise<number> | undefined;
      let n = 0;
      const arrive = async () => {
        written = write(who);
        // It waits for the pass from the moment the visitor is locked.
        await Promise.race([written, new Promise((resolve) => setTimeout(resolve, 150))]);
      };
      const ctx = context(t, async (run) => {
        if (n === 0 && at === 0) await arrive();
        const rows = await run();
        n += 1;
        if (n === at) await arrive();
        return rows;
      });
      await cleanVisits(ctx, { now: new Date(T0) });
      const added = await written;
      const there = (await row('site_visitors', who)) !== undefined;
      expect(there).toBe(added === 1);
      seen.push(there ? 'kept' : 'gone');
      if (there) await takeAway(who);
    }
    // Before the lock, behind the lock, and behind the deletion.
    expect(seen).toEqual(['kept', 'gone', 'gone']);
  });
  const takeAway = (visitorId: string) =>
    inChange(t, (tx) => takeBack(tx, { siteId: site.siteId, visitorId, all: true }));

  describe('of a real answer', () => {
    let online: Online;
    beforeEach(async () => {
      online = await keepingSite();
      tenants.push(online.t);
    });
    const later = (ms: number) => clean(Date.now() + ms, undefined, online.t);

    it('a yes whose cookie never arrived, and the lost one of two tabs', async () => {
      const browser = new Browser(newStand(), online);
      // Two tabs answer at once: two visitors, and the browser keeps one cookie.
      const [first, second] = [
        browser.request({ what: 'all', language: 'en' }),
        browser.request({ what: 'all', language: 'en' }),
      ];
      await browser.deliver(first);
      browser.see(await browser.deliver(second));
      const two = await visitorsAt(online);
      expect(two).toHaveLength(2);
      const kept = two[1]?.id as string;
      await insertBeacon(getTenantDb(online.t.tenantId), [beaconOf(online, kept)]);
      await later(59 * MINUTE);
      expect(await visitorsAt(online)).toHaveLength(2);
      await later(61 * MINUTE);
      expect((await visitorsAt(online)).map(({ id }) => id)).toEqual([kept]);
    });

    it('a yes a refusal with another ticket overtook', async () => {
      const browser = new Browser(newStand(), online);
      const yes = browser.request({ what: 'all', language: 'en' });
      await browser.send({ what: 'none', language: 'en' });
      // The slow yes arrives behind the refusal; nobody is there any more to hear the answer.
      await browser.deliver(yes);
      expect(await visitorsAt(online)).toHaveLength(1);
      await later(61 * MINUTE);
      expect(await visitorsAt(online)).toEqual([]);
      expect(await count('site_consents', online.t)).toBe(2);
    });
  });
});

describe('a page view is never older than 25 hours', () => {
  it('with the folding off for two days, on a database that sleeps and wakes as late as it may', async () => {
    const who = await visitor(T0, { scripted: false });
    const end = T0 + 4 * DAY;
    await tell(
      site,
      Array.from({ length: 48 * 6 }, (_, i) => ({
        visitorId: who,
        at: T0 + i * 10 * MINUTE,
        events: ['view'],
      })),
    );
    const oldest = async (now: number): Promise<number> => {
      const [first] = await rowsOf<{ at: Date | null }>(
        t,
        'select min(at) as at from tenant.site_beacons where tenant_id = $1::uuid and at <= $2',
        [t.tenantId, iso(now)],
      );
      return first?.at ? now - first.at.getTime() : 0;
    };
    // The worst there is: the lane stays open for just under an hour behind a claim, which allows no
    // second one, and then sleeps for as long as it may. A pass with nothing to sleep for in between.
    let [openedAt, claimedAt, passes, gap] = [T0, null as number | null, 0, 0];
    for (let now = T0; now < end; now += MINUTE) {
      if (claimedAt !== null && now - claimedAt === MAX_SLEEP_MS - MINUTE) {
        expect(mayWaitDue(now, { openedAt, touchedAt: null, claimedAt })).toBe(false);
        now += MAX_SLEEP_MS;
        openedAt = now;
      }
      if (!mayWaitDue(now, { openedAt, touchedAt: null, claimedAt })) continue;
      // The oldest it ever gets: directly before the pass.
      expect(await oldest(now)).toBeLessThanOrEqual(25 * HOUR);
      if (claimedAt !== null) gap = Math.max(gap, now - claimedAt);
      claimedAt = now;
      passes += 1;
      await clean(now);
      expect(await oldest(now)).toBeLessThan(22 * HOUR);
    }
    expect(gap).toBe(2 * HOUR - MINUTE);
    expect(passes).toBeGreaterThan(45);
    expect(await count('site_beacons')).toBe(0);
  });
});

describe('a run', () => {
  /** One of each kind of row whose time is over at `T0`, twice. */
  async function old(unread = true): Promise<void> {
    for (let i = 0; i < 2; i += 1) {
      const gone = await visitor(T0 - 401 * DAY);
      await visit(gone, T0 - 50 * DAY, { landing: LANDING });
      await outcome(gone, T0 - 50 * DAY, { landing: LANDING });
      await step(gone, null, T0 - 50 * DAY);
      const arrived = await visitor(T0 - 91 * DAY, { landing: LANDING });
      await visit(arrived, T0 - 91 * DAY, { landing: LANDING });
      await visit(arrived, T0 - 91 * DAY, { landing: LANDING, outcome: 'sale' });
      await visit(arrived, T0 - 2 * DAY, { counted: '{"views":1}' });
      if (unread) await view(await visitor(T0 - 23 * HOUR), T0 - 22.5 * HOUR);
      await visitor(T0 - 2 * HOUR);
    }
  }
  const TABLES: readonly Table[] = [
    'site_beacons',
    'site_outcomes',
    'site_steps',
    'site_visitors',
    'site_visits',
  ];
  const everything = async () => Promise.all(TABLES.map((table) => all(table)));
  const settled = async (unread = true) => {
    const [beacons, outcomes, steps, visitors, visits] = await everything();
    expect(beacons).toEqual([]);
    for (const row of [...(outcomes ?? []), ...(steps ?? [])]) expect(row.visitor_id).toBeNull();
    for (const row of [...(outcomes ?? []), ...(visitors ?? []), ...(visits ?? [])])
      expect(row.landing).toBeNull();
    // Of each two: who arrived 91 days ago, and who has a page view nobody read.
    expect(visitors).toHaveLength(unread ? 4 : 2);
    // The one of the visitor who is gone, the sale and the one of two days ago.
    expect(visits).toHaveLength(6);
    for (const row of visits ?? []) expect(row.counted).toEqual({});
  };

  it('killed after each of its statements leaves that change undone, and the next one ends the work', async () => {
    await old();
    const now = new Date(T0);
    let died = 0;
    for (let die = 1; ; die += 1) {
      let n = 0;
      let open = '';
      const ctx = context(t, async (run) => {
        if (n === 0 || open === '') open = JSON.stringify(await everything());
        const rows = await run();
        n += 1;
        if (n === die) throw new Error('killed');
        return rows;
      });
      // What a change before this one did stays, so the work gets less with each death.
      const commit = ctx.commit;
      ctx.commit = async (change) => {
        open = '';
        return commit(change);
      };
      const ended = await cleanVisits(ctx, { now, most: 1 }).then(
        () => 'done',
        (error: Error) => error.message,
      );
      if (ended === 'done') break;
      expect(ended).toBe('killed');
      expect(JSON.stringify(await everything())).toBe(open);
      died += 1;
    }
    expect(died).toBeGreaterThan(5);
    await settled();
  });

  it('works in slices, says how many rows of what, and writes nothing when there is nothing', async () => {
    for (let i = 0; i < 5; i += 1) await visitor(T0 - 2 * HOUR);
    await clean(T0, 2);
    expect(await cleanings()).toEqual([2, 2, 1].map((rows) => ({ what: 'lost', rows })));
    await clean(T0, 2);
    expect(await cleanings()).toHaveLength(3);
  });

  it('twice at once, and beside a fold, ends without one waiting for the other in a circle', async () => {
    await old(false);
    const now = new Date(T0);
    await Promise.all([
      cleanVisits(context(t), { now, most: 1 }),
      cleanVisits(context(t), { now, most: 2 }),
      foldBeacons(context(t), { now }),
      cleanVisits(context(t), { now }),
    ]);
    await clean(T0);
    await settled(false);
  });

  it('comes with both features of the websites off, through the queue', async () => {
    resetJobs();
    registerServerJobs();
    await setFeatures(t.tenantId, { core: true, 'sites.core': false, 'sites.tracking': false });
    const now = Date.now();
    const who = await visitor(now - 399 * DAY, { scripted: false });
    await view(who, now - 23 * HOUR);
    await visit(who, now - 91 * DAY);
    await visitor(now - 2 * HOUR);
    await inChange(t, (tx) =>
      writeEvent(tx, { topic: `job.${SITES_VISITS_CLEAN_JOB}`, payload: {} }),
    );
    const ran = await runJobsUntilIdle({ tenantIds: [t.tenantId] });
    expect(ran.filter((r) => r.job === SITES_VISITS_CLEAN_JOB).map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect((await all('site_visitors')).map(({ id }) => id)).toEqual([who]);
    expect([await count('site_beacons'), await count('site_visits')]).toEqual([0, 0]);
  });

  it('takes nothing of another company, also where the ids are the same', async () => {
    const other = await createTestTenant();
    tenants.push(other);
    const theirs: At = { t: other, siteId: site.siteId, versionId: newId() };
    await tenantSql(other, 'client', [
      [
        `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example Plumbing')`,
        [other.tenantId, site.siteId],
      ],
    ]);
    const ids = { visitor: newId(), lost: newId(), visit: newId(), outcome: newId() };
    for (const at of [site, theirs]) {
      await visitor(T0 - 401 * DAY, { id: ids.visitor, landing: LANDING }, at);
      await visitor(T0 - 2 * HOUR, { id: ids.lost }, at);
      await visit(ids.visitor, T0 - 91 * DAY, { id: ids.visit, landing: LANDING }, at);
      await outcome(ids.visitor, T0 - 91 * DAY, { id: ids.outcome, landing: LANDING }, at);
    }
    const before = await Promise.all(TABLES.map((table) => all(table, other)));
    await clean(T0);
    expect(await count('site_visitors')).toBe(0);
    expect(await Promise.all(TABLES.map((table) => all(table, other)))).toEqual(before);
  });
});

it('the last hour counts from the making of the visitor: the borders of who is lost', async () => {
  const [young, lost, old] = [
    await visitor(T0 - LOST.fromMs + 1),
    await visitor(T0 - LOST.fromMs),
    await visitor(T0 - LOST.toMs),
  ];
  const almost = await visitor(T0 - LOST.toMs + 1);
  await clean(T0);
  expect((await all('site_visitors')).map(({ id }) => id).sort()).toEqual([young, old].sort());
  expect([lost, almost]).toHaveLength(2);
});
