// The job `sites.visits` (step TWS3S09, packages/server/src/sites/visits/fold.ts; autobuild/SPEC.md
// Q45.306): what becomes of a page view, which ones are dropped and for what reason, where a visit
// came from, the caps, and 200 made-up histories counted a second, simple way. Tenants of this file
// only; the clock is the one given to the run.
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs } from '@erp/jobs/testing';
import { BEACON } from '@erp/site';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { BEACON_KEPT_MS, foldBeacons } from '../../../src/sites/visits/fold.ts';
import { type FoldedView, onVisitsFolded } from '../../../src/sites/visits/folded.ts';
import { SITES_VISITS_JOB } from '../../../src/sites/visits/jobs.ts';
import { addVisitor } from '../consent/support.ts';
import { rowsOf } from '../store-support.ts';
import { tenantSql } from '../support.ts';
import {
  type At,
  addSite,
  addVersion,
  auditOf,
  beaconsLeft,
  context,
  foldAll,
  HOUR,
  type Message,
  MINUTE,
  sumsIn,
  tell,
  visitsIn,
} from './fold-support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const DAY = '2026-12-14';
const T0 = Date.parse(`${DAY}T10:00:00Z`);
const NOW = { now: new Date(T0 + 2 * HOUR) };

const tenants: TestTenant[] = [];
const newTenant = async (): Promise<TestTenant> => {
  const t = await createTestTenant();
  tenants.push(t);
  return t;
};
let folded: FoldedView[] = [];
let t: TestTenant;
let site: At;
beforeAll(() => {
  onVisitsFolded('test', async (_tx, views) => {
    folded.push(...views);
  });
});
beforeEach(async () => {
  t = await newTenant();
  site = await addSite(t);
  folded = [];
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  for (const one of tenants) await purgeTenant(one.tenantId);
});

const visitor = async (at: At = site, over = {}) => (await addVisitor(at.t, at.siteId, over)).id;
const single = async () => {
  const rows = await visitsIn(site);
  expect(rows).toHaveLength(1);
  return rows[0] as (typeof rows)[number];
};

it('is defined once, every minute, for tenants with sites.tracking that have page views', () => {
  resetJobs();
  registerServerJobs();
  registerServerJobs();
  expect(jobByName(SITES_VISITS_JOB)).toMatchObject({
    queue: 'bulk',
    feature: 'sites.tracking',
    account: 'records',
  });
  expect(registeredSchedules().filter((s) => s.name === SITES_VISITS_JOB)).toEqual([
    expect.objectContaining({ everySeconds: 60, mayWait: true, among: expect.any(Function) }),
  ]);
});

describe('a visit', () => {
  it('goes on for 30 minutes of silence and not a moment longer, whatever run folds it', async () => {
    const id = await visitor();
    await tell(site, [
      { visitorId: id, at: T0, events: ['view'], from: '/?utm_source=paper' },
      { visitorId: id, at: T0 + 30 * MINUTE, events: ['view', 'seen:hero'], page: 'about' },
    ]);
    await foldAll(t, NOW);
    await tell(site, [
      { visitorId: id, at: T0 + 60 * MINUTE, events: ['seen:hero'] },
      { visitorId: id, at: T0 + 90 * MINUTE + 1, events: ['view'] },
    ]);
    await foldAll(t, NOW);
    expect(await visitsIn(site)).toMatchObject([
      {
        visitor_id: id,
        started_at: new Date(T0),
        ended_at: new Date(T0 + 60 * MINUTE),
        pages: 2,
        first_page: 'home',
        version_id: site.versionId,
        channel: 'campaign',
        outcome: null,
      },
      { started_at: new Date(T0 + 90 * MINUTE + 1), pages: 1, channel: null },
    ]);
    expect(await sumsIn(site)).toEqual({
      [`${DAY} home visit`]: 2,
      [`${DAY} home arrival campaign`]: 1,
      [`${DAY} home view`]: 2,
      [`${DAY} home seen hero`]: 1,
      [`${DAY} about view`]: 1,
      [`${DAY} about seen hero`]: 1,
    });
    expect(await beaconsLeft(t)).toBe(0);
  });

  it('takes a late message, and then begins earlier, also on the day before', async () => {
    const id = await visitor();
    const midnight = Date.parse('2026-12-14T00:00:00Z');
    const now = { now: new Date(midnight + HOUR) };
    await tell(site, [{ visitorId: id, at: midnight + MINUTE, events: ['view', 'depth:25'] }]);
    await foldAll(t, now);
    await tell(site, [
      { visitorId: id, at: midnight - MINUTE, events: ['view'], page: 'about', from: '/about' },
    ]);
    await foldAll(t, now);
    expect(await single()).toMatchObject({
      started_at: new Date(midnight - MINUTE),
      ended_at: new Date(midnight + MINUTE),
      first_page: 'about',
      channel: 'direct',
      pages: 2,
    });
    expect(await sumsIn(site)).toEqual({
      '2026-12-13 about visit': 1,
      '2026-12-13 about arrival direct': 1,
      '2026-12-13 about view': 1,
      [`${DAY} home view`]: 1,
      [`${DAY} home depth 25`]: 1,
    });
  });

  it('is never joined with another: a late message between two goes to the earlier one', async () => {
    const id = await visitor();
    await tell(site, [
      { visitorId: id, at: T0, events: ['view'] },
      { visitorId: id, at: T0 + 40 * MINUTE, events: ['view'] },
    ]);
    await foldAll(t, NOW);
    const before = await visitsIn(site);
    await tell(site, [{ visitorId: id, at: T0 + 20 * MINUTE, events: ['seen:hero'] }]);
    await foldAll(t, NOW);
    expect(await visitsIn(site)).toMatchObject([
      { id: before[0]?.id, ended_at: new Date(T0 + 20 * MINUTE) },
      { id: before[1]?.id, started_at: new Date(T0 + 40 * MINUTE) },
    ]);
  });
});

describe('where a visit came from', () => {
  const AD = '/offer?gclid=Click987&utm_source=google&utm_medium=paid';
  const go = async (id: string, sources: readonly (readonly [string, string | null])[]) => {
    for (const [i, [from, ref]] of sources.entries()) {
      await tell(site, [{ visitorId: id, at: T0 + i * MINUTE, events: ['view'], from, ref }]);
      // Each in a run of its own: what a visit knows is what its row says.
      await foldAll(t, NOW);
    }
  };
  const arrivals = async () =>
    Object.fromEntries(Object.entries(await sumsIn(site)).filter(([key]) => /arrival/.test(key)));

  it('a page loaded anew is no second arrival', async () => {
    await go(await visitor(), [
      [AD, 'www.google.com'],
      [AD, 'www.google.com'],
    ]);
    expect(await single()).toMatchObject({
      channel: 'ads',
      platform: 'google',
      landing: AD,
      landing_page: '/offer',
      referrer_host: 'www.google.com',
      utm: { source: 'google', medium: 'paid' },
      counted: { views: 2 },
    });
    expect(await arrivals()).toEqual({ [`${DAY} home arrival ads`]: 1 });
  });

  it('a way back to an earlier page is none, nor is a link or a search in between', async () => {
    await go(await visitor(), [
      ['/first', 'www.google.com'],
      [AD, null],
      ['/first', 'www.google.com'],
      ['/other', 'example.test'],
      [AD, null],
    ]);
    expect(await single()).toMatchObject({ channel: 'ads', landing: AD });
    expect(await arrivals()).toEqual({
      [`${DAY} home arrival search`]: 1,
      [`${DAY} home arrival ads`]: 1,
    });
  });

  it('a second advertisement in the same visit is one, and the visit keeps the newest', async () => {
    const second = AD.replace('Click987', 'Click988');
    await go(await visitor(), [
      [AD, null],
      [second, null],
      [AD, null],
      ['/?utm_source=paper', null],
    ]);
    expect(await single()).toMatchObject({
      channel: 'campaign',
      platform: null,
      landing: '/?utm_source=paper',
      utm: { source: 'paper' },
    });
    expect(await arrivals()).toEqual({
      [`${DAY} home arrival ads`]: 2,
      [`${DAY} home arrival campaign`]: 1,
    });
  });

  it('an unpaid link of Facebook after an advertisement is a link in between, not an arrival', async () => {
    await go(await visitor(), [
      [AD, null],
      ['/offer?fbclid=Click999', 'l.facebook.com'],
    ]);
    expect(await single()).toMatchObject({ channel: 'ads', platform: 'google', landing: AD });
    expect(await arrivals()).toEqual({ [`${DAY} home arrival ads`]: 1 });
  });

  it('keeps no whole address without advertising', async () => {
    await go(await visitor(site, { marketing: false }), [[AD, 'example.test']]);
    expect(await single()).toMatchObject({ landing: null, landing_page: '/offer' });
  });

  it('never changes the row of the visitor', async () => {
    const id = await visitor(site, { landing: '/old' });
    const row = () =>
      rowsOf(t, 'select *, xmin::text from tenant.site_visitors where tenant_id = $1::uuid', [
        t.tenantId,
      ]);
    const before = await row();
    await go(id, [[AD, null]]);
    expect(await row()).toEqual(before);
  });
});

describe('what is dropped', () => {
  it('is counted by its reason, and the rest is folded', async () => {
    const other = await addSite(t);
    const [id, theirs] = [await visitor(), await visitor(other)];
    const gone = await visitor();
    const good = { visitorId: id, at: T0, events: ['view'] };
    await tell(site, [
      good,
      { ...good, visitorId: gone },
      { ...good, versionId: newId() },
      // A version of the company's, of another site.
      { ...good, versionId: other.versionId },
      { ...good, page: 'nowhere' },
      { ...good, page: 'about', events: ['seen:contact', 'form:contact'] },
      { ...good, page: 'about', events: ['view', 'seen:contact', 'seen:offer'] },
      { ...good, at: T0 - BEACON_KEPT_MS - 1 },
      { ...good, at: T0 - BEACON_KEPT_MS },
    ]);
    await tell(other, [
      { visitorId: theirs, at: T0, events: ['click:-.1.page', 'click:x.1.page'] },
    ]);
    await tenantSql(t, 'client', [
      [
        'delete from tenant.site_visitors where tenant_id = $1::uuid and id = $2::uuid',
        [t.tenantId, gone],
      ],
    ]);
    await foldAll(t, { now: new Date(T0) });
    expect(await auditOf(t)).toEqual([
      {
        beacons: 10,
        visits: 3,
        views: 3,
        dropped: { gone: 1, version: 2, page: 1, section: 1, old: 1 },
        strange: 4,
      },
    ]);
    expect(await beaconsLeft(t)).toBe(0);
    expect(await sumsIn(site)).toEqual({
      '2026-12-13 home visit': 1,
      '2026-12-13 home view': 1,
      [`${DAY} home visit`]: 1,
      [`${DAY} home view`]: 1,
      [`${DAY} about view`]: 1,
      [`${DAY} about seen offer`]: 1,
    });
    expect(await sumsIn(other)).toEqual({
      [`${DAY} home visit`]: 1,
      [`${DAY} home click -.1.page`]: 1,
    });
  });

  it('above 60 messages a minute of a visitor, across changes too, and of nobody else', async () => {
    const [loud, quiet] = [await visitor(), await visitor()];
    await tell(site, [
      ...Array.from({ length: 70 }, (_, i) => ({
        visitorId: loud,
        at: T0 + i * 800,
        events: ['view'],
      })),
      { visitorId: loud, at: T0 + MINUTE, events: ['view'] },
      { visitorId: quiet, at: T0 + 59_000, events: ['view'] },
    ]);
    await foldAll(t, { ...NOW, most: 9 });
    expect((await auditOf(t)).reduce((n, a) => n + (a.dropped.rate ?? 0), 0)).toBe(10);
    expect(await sumsIn(site)).toEqual({ [`${DAY} home visit`]: 2, [`${DAY} home view`]: 62 });
  });
});

it('tells its list each view that was counted, and no other', async () => {
  const id = await visitor();
  await tell(site, [
    { visitorId: id, at: T0, events: ['view', 'seen:hero'] },
    { visitorId: id, at: T0 + 1, events: ['seen:offer'] },
    { visitorId: id, at: T0 + 2, events: ['view'], page: 'about' },
  ]);
  await foldAll(t, NOW);
  const { id: visitId } = await single();
  const all = { siteId: site.siteId, visitorId: id, visitId, versionId: site.versionId };
  expect(folded).toEqual([
    { ...all, pageKey: 'home', at: new Date(T0).toISOString() },
    { ...all, pageKey: 'about', at: new Date(T0 + 2).toISOString() },
  ]);
});

it('writes nothing without a page view, and only numbers into the audit row and the event', async () => {
  const written = () =>
    rowsOf<{ text: string }>(
      t,
      `select concat(a.action, a.object_id, a.detail) as text from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid
       union all
       select concat(o.topic, o.payload) from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid`,
      [t.tenantId],
    );
  expect(await foldBeacons(context(t), NOW)).toBeUndefined();
  expect(await written()).toEqual([]);
  const id = await visitor();
  await tell(site, [{ visitorId: id, at: T0, events: ['view'], from: '/?gclid=Click987' }]);
  await foldAll(t, NOW);
  const text = JSON.stringify(await written());
  expect(text).toContain('site.visits.folded');
  const visit = await single();
  for (const secret of [id, visit.id, site.siteId, site.versionId, 'Click987', 'home']) {
    expect(text).not.toContain(secret);
  }
});

it('stops when its time is used, and asks for the next run', async () => {
  const id = await visitor();
  await tell(
    site,
    Array.from({ length: 6 }, (_, i) => ({ visitorId: id, at: T0 + i, events: ['view'] })),
  );
  // Each change takes a second and a half, as the run sees it.
  const real = performance.now.bind(performance);
  let ahead = 0;
  const ctx = context(t);
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => real() + ahead);
  let again: unknown;
  try {
    const commit: typeof ctx.commit = async (change) => {
      const done = await ctx.commit(change);
      ahead += 1_500;
      return done;
    };
    again = await foldBeacons({ ...ctx, commit }, { ...NOW, most: 1 });
  } finally {
    clock.mockRestore();
  }
  expect(again).toEqual({ again: { afterSeconds: 0, loop: true } });
  expect(await beaconsLeft(t)).toBe(3);
  await foldAll(t, NOW);
  expect(await sumsIn(site)).toEqual({ [`${DAY} home visit`]: 1, [`${DAY} home view`]: 6 });
});

describe('the caps of one visit', () => {
  it('counts 200 views and 20 clicks, and what is seen once, however often it is told', async () => {
    const id = await visitor();
    await tell(
      site,
      Array.from({ length: 250 }, (_, i) => ({
        visitorId: id,
        at: T0 + i * 2_000,
        events: [
          'view',
          'seen:hero',
          'click:hero.1.page',
          'depth:25',
          'form:contact',
          'sent:contact',
        ],
      })),
    );
    await foldAll(t, { ...NOW, most: 60 });
    expect(await sumsIn(site)).toEqual({
      [`${DAY} home visit`]: 1,
      [`${DAY} home view`]: BEACON.viewsPerVisit,
      [`${DAY} home click hero.1.page`]: BEACON.clicksPerVisit,
      [`${DAY} home seen hero`]: 1,
      [`${DAY} home depth 25`]: 1,
      [`${DAY} home form contact`]: 1,
      [`${DAY} home sent contact`]: 1,
    });
    expect(await single()).toMatchObject({ pages: 1, ended_at: new Date(T0 + 249 * 2_000) });
  });

  it('is full at 200 counted things, in a row its column takes, and its page views go on', async () => {
    const id = await visitor();
    // Names as long as they can be: 40 versions with a page of 30 parts.
    const long = (c: string, n: number, length: number) => `${c}${n}`.padEnd(length, c);
    const page = long('p', 1, 40);
    const parts = Array.from({ length: 30 }, (_, i) => long('s', i, 64));
    const versions: string[] = [];
    for (let i = 0; i < 40; i += 1) {
      const versionId = await addVersion(t, site.siteId, i + 2);
      versions.push(versionId);
      await tenantSql(t, 'migrator', [
        [
          `update tenant.site_versions
              set doc = jsonb_build_object('pages', jsonb_build_array(jsonb_build_object('key', $3::text,
                'sections', (select jsonb_agg(jsonb_build_object('id', s)) from unnest($4::text[]) s))))
            where tenant_id = $1::uuid and id = $2::uuid`,
          [t.tenantId, versionId, page, parts],
        ],
      ]);
    }
    const all = versions.map((versionId, i) => ({
      visitorId: id,
      at: T0 + i * 1_500,
      versionId,
      page,
      events: ['view', ...parts.map((part) => `seen:${part}`)],
    }));
    await tell(site, all);
    await foldAll(t, NOW);
    const visit = await single();
    expect(visit.counted.once).toHaveLength(BEACON.countedPerVisit);
    expect(visit).toMatchObject({ pages: 40, counted: { views: 40 } });
    const [row] = await rowsOf<{ bytes: number }>(
      t,
      'select octet_length(counted::text) as bytes from tenant.site_visits where tenant_id = $1::uuid',
      [t.tenantId],
    );
    expect(row?.bytes).toBeGreaterThan(30_000);
    // With 200 pages instead of 40 there is room still (84 bytes a page).
    expect((row?.bytes ?? 0) + 160 * 84).toBeLessThan(65_536);
    await tell(site, [{ visitorId: id, at: T0 + 2 * MINUTE, events: ['view', 'seen:hero'] }]);
    await foldAll(t, NOW);
    expect(await single()).toMatchObject({ pages: 41, counted: { views: 41 } });
    const sums = Object.entries(await sumsIn(site)).filter(([key]) => key.includes(' seen '));
    expect(sums).toHaveLength(BEACON.countedPerVisit);
  });
});

// ---------- the second way of counting ----------

/** A repeatable stream of numbers from 0 to 1. */
function numbers(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const SOURCES = [
  { from: '/?gclid=A1', ref: null, mark: 'ads', channel: 'ads' },
  { from: '/b?gclid=A2&utm_source=x', ref: null, mark: 'ads2', channel: 'ads' },
  { from: '/?utm_source=paper', ref: 'example.test', mark: 'paper', channel: 'campaign' },
  { from: '/', ref: 'www.google.se', mark: '', channel: 'search' },
  { from: '/c', ref: 'example.test', mark: '', channel: 'link' },
  { from: '/', ref: null, mark: '', channel: 'direct' },
];
const EVENTS = [
  ...['view', 'view', 'view', 'seen:hero', 'seen:offer', 'seen:contact', 'depth:25', 'depth:50'],
  ...['click:hero.1.page', 'click:-.2.mail', 'click:offer.3.web', 'form:contact', 'sent:contact'],
  ...['seen:invented', 'nonsense'],
];
interface Made extends Message {
  source: (typeof SOURCES)[number] | null;
}

/** The messages of a history, in the rounds they arrive in; the late ones come a round later. */
function history(next: () => number, visitors: readonly string[]): Made[][] {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(next() * list.length)] as T;
  const rounds: Made[][] = [[], [], []];
  for (const visitorId of visitors) {
    let at = T0 - 14 * HOUR + Math.floor(next() * 4 * HOUR);
    const count = 1 + Math.floor(next() * 30);
    for (let i = 0; i < count; i += 1) {
      // Mostly seconds, sometimes about half an hour; a few come in a burst.
      const r = next();
      at +=
        r < 0.2 ? 29 * MINUTE + Math.floor(next() * 2 * MINUTE) : 1 + Math.floor(next() * 200_000);
      const source = next() < 0.3 ? pick(SOURCES) : null;
      const message: Made = {
        visitorId,
        at,
        page: pick(['home', 'home', 'about', 'nowhere']),
        events: Array.from({ length: 1 + Math.floor(next() * 5) }, () => pick(EVENTS)),
        source,
        ...(source ? { from: source.from, ref: source.ref } : {}),
      };
      const round = Math.min(2, Math.floor((i / count) * 3) + (next() < 0.1 ? 1 : 0));
      rounds[round]?.push(message);
      if (next() < 0.02) {
        for (let n = 1; n <= 70; n += 1) {
          rounds[round]?.push({
            visitorId,
            at: at + n,
            events: ['view'],
            page: 'home',
            source: null,
          });
        }
        at += 70;
      }
    }
  }
  return rounds.map((round) => round.sort((a, b) => a.at - b.at));
}

const PARTS: Record<string, readonly string[]> = {
  home: ['hero', 'offer', 'contact'],
  about: ['hero', 'offer'],
};
/** The events of a message its page can have. */
const possible = (m: Made): string[] =>
  m.events.filter((event) => {
    if (event === 'nonsense') return false;
    const part = /^(?:seen|form|sent|click):([a-z-]+)/.exec(event)?.[1];
    return part === undefined || part === '-' || (PARTS[m.page ?? ''] ?? []).includes(part);
  });

/**
 * The same in one pass over plain lists: a visit is the list of its messages, and everything about it
 * is worked out of that list at the end.
 */
function simply(rounds: readonly (readonly Made[])[]) {
  const visits: { visitorId: string; list: Made[] }[] = [];
  for (const message of rounds.flat()) {
    if (!(message.page && message.page in PARTS) || possible(message).length === 0) continue;
    const mine = visits.filter((v) => v.visitorId === message.visitorId);
    const close = (v: (typeof mine)[number]) =>
      v.list.some((m) => Math.abs(m.at - message.at) <= 30 * MINUTE);
    const begun = (v: (typeof mine)[number]) => Math.min(...v.list.map((m) => m.at));
    const near = mine.filter(close).sort((a, b) => begun(a) - begun(b));
    const visit = near.filter((v) => begun(v) <= message.at).at(-1) ?? near[0];
    const minute = (m: Made) => Math.floor(m.at / MINUTE);
    if (visit && visit.list.filter((m) => minute(m) === minute(message)).length >= 60) continue;
    if (visit) visit.list.push(message);
    else visits.push({ visitorId: message.visitorId, list: [message] });
  }

  const sums: Record<string, number> = {};
  const add = (at: number, rest: string) => {
    const key = `${new Date(at).toISOString().slice(0, 10)} ${rest}`;
    sums[key] = (sums[key] ?? 0) + 1;
  };
  const rows = visits.map(({ visitorId, list }) => {
    const first = list.reduce((a, b) => (b.at < a.at ? b : a));
    add(first.at, `${first.page} visit`);
    const once = new Set<string>();
    let [views, clicks] = [0, 0];
    let origin: Made | undefined;
    for (const m of list) {
      const { mark = '' } = m.source ?? {};
      if (m.source && (origin === undefined || (mark !== '' && !once.has(mark)))) {
        once.add(mark);
        add(m.at, `${m.page} arrival ${m.source.channel}`);
        if (origin === undefined || m.at >= origin.at) origin = m;
      }
      for (const event of possible(m)) {
        const [kind, ref] = event.split(':');
        if (kind === 'view') {
          views += 1;
          if (views <= 200) add(m.at, `${m.page} view`);
        } else if (kind === 'click') {
          clicks += 1;
          if (clicks <= 20) add(m.at, `${m.page} click ${ref}`);
        } else if (!once.has(`${m.page} ${event}`)) {
          once.add(`${m.page} ${event}`);
          add(m.at, `${m.page} ${kind} ${ref}`);
        }
      }
    }
    return {
      visitor_id: visitorId,
      started_at: new Date(first.at),
      ended_at: new Date(Math.max(...list.map((m) => m.at))),
      pages: new Set(list.map((m) => m.page)).size,
      first_page: first.page,
      channel: origin?.source?.channel ?? null,
      landing: origin?.source?.from ?? null,
      referrer_host: origin?.source?.ref ?? null,
    };
  });
  return { rows, sums, messages: visits.reduce((n, v) => n + v.list.length, 0) };
}

it('200 histories come out as the simple way counts them, in every visit and every sum', async () => {
  const histories: { at: At; rounds: Made[][] }[] = [];
  for (let n = 0; n < 200; n += 1) {
    const at = await addSite(t);
    const next = numbers(n + 1);
    const visitors: string[] = [];
    for (let i = 0; i <= Math.floor(next() * 3); i += 1) visitors.push(await visitor(at));
    histories.push({ at, rounds: history(next, visitors) });
  }
  for (const round of [0, 1, 2]) {
    for (const { at, rounds } of histories) await tell(at, rounds[round] ?? []);
    await foldAll(t, { now: new Date(T0), most: [1_000, 333, 97][round] as number });
    expect(await beaconsLeft(t)).toBe(0);
  }
  const key = (v: { visitor_id: string; started_at: Date }) =>
    `${v.started_at.toISOString()} ${v.visitor_id}`;
  let [visits, messages] = [0, 0];
  for (const [n, { at, rounds }] of histories.entries()) {
    const wanted = simply(rounds);
    const got = await visitsIn(at);
    const rows = wanted.rows.sort((a, b) => (key(a) < key(b) ? -1 : 1));
    expect(
      got.sort((a, b) => (key(a) < key(b) ? -1 : 1)),
      `history ${n + 1}`,
    ).toMatchObject(rows);
    expect(got).toHaveLength(rows.length);
    expect(await sumsIn(at), `history ${n + 1}`).toEqual(wanted.sums);
    visits += rows.length;
    messages += wanted.messages;
  }
  // Each message is in a visit or has a reason.
  const audit = await auditOf(t);
  const dropped = audit.flatMap((a) => Object.values(a.dropped)).reduce((a, b) => a + b, 0);
  expect(audit.reduce((n, a) => n + a.beacons, 0)).toBe(messages + dropped);
  expect(audit.reduce((n, a) => n + a.beacons, 0)).toBe(
    histories.reduce((n, { rounds }) => n + rounds.flat().length, 0),
  );
  expect(audit.reduce((n, a) => n + a.visits, 0)).toBe(visits);
  expect(visits).toBeGreaterThan(500);
}, 120_000);
