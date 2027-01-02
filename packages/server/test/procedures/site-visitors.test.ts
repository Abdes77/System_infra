// `siteVisitors.*` at the API level (TWS3S12, packages/server/src/procedures/site-visitors.ts;
// autobuild/SPEC.md Q45.312, Q45.316). The figures against rows counted by hand, and that they tell
// nothing of one person: under 5 visits, by two questions whose answers are taken from each other, and
// by one question asked again. Forgetting a person: of every site, by whoever may, for a record the
// caller can read. Companies, people and sites of this file only.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { AUDIT_LOG_SOURCE, OUTBOX_SOURCE, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections } from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { SiteDoc } from '@erp/site';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { PREVIEW_HEADER, PREVIEW_VALUES } from '../../src/context.ts';
import { changeSiteOutcome, registerSites } from '../../src/sites/index.ts';
import {
  type SiteFigures,
  siteFigures,
  visitsOfSites,
  wholeGroups,
} from '../../src/sites/visits/figures.ts';
import { testApp } from '../../src/testing.ts';
import { keyFor, v1 } from '../api-keys/support.ts';
import { supportSession } from '../device/support.ts';
import { consentsAt, visitorsAt } from '../sites/consent/answers-support.ts';
import { busyVisitor, placesOf } from '../sites/consent/back-support.ts';
import { addVisitor } from '../sites/consent/support.ts';
import { inChange } from '../sites/seams-support.ts';
import { putVersion } from '../sites/serve-support.ts';
import { emptySite, rowsOf } from '../sites/store-support.ts';
import { setFeatures, tenantSql } from '../sites/support.ts';
import { type At, foldAll, smallDoc, tell } from '../sites/visits/fold-support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import {
  AMOUNT,
  answer,
  COMPANY,
  crmWorkspace,
  DEAL,
  NAME,
  PROBABILITY,
  ROLE_IDS,
  STAGE,
  type Workspace,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});
afterAll(removeSupportStaff);

// ---------- who ----------

const role = (key: string, n: number, rules: object): ConfigObject =>
  ({
    id: `0190f300-0000-7000-8000-00000000d00${n}`,
    kind: 'role',
    key: `x_${key}`,
    rev: 1,
    body: { name: { en: key }, grants: { customize: true }, rules },
  }) as unknown as ConfigObject;
/** May customize, and read: nothing; likely deals only; deals without their amount and name. */
const BLIND = role('blind', 1, {});
const SOME = role('some', 2, {
  [DEAL]: {
    read: {
      allow: true,
      when: { v: 1, root: { op: 'gt', left: { field: PROBABILITY }, right: { value: 50 } } },
    },
  },
});
const HALF = role('half', 3, {
  [DEAL]: { read: { allow: true }, fields: { [AMOUNT]: 'hidden', [NAME]: 'hidden' } },
});

let a: Workspace;
let b: Workspace;
let app: ReturnType<typeof testApp>;
const at = (ws: Workspace) => ({ tenantId: ws.tenantId, target: 'tenant' as const });

beforeAll(async () => {
  registerSites();
  [a, b] = [await crmWorkspace('standard', [BLIND, SOME, HALF]), await crmWorkspace()];
  for (const ws of [a, b]) {
    await setFeatures(ws.tenantId, { 'sites.core': true, 'sites.tracking': true });
  }
  app = testApp();
}, 120_000);

const call = <T>(path: 'figures' | 'forget', input: unknown, ws = a, who = ws.members.admin) =>
  answer<T>(app.as(who.session, ws.host).call(`siteVisitors.${path}`, input));
interface Refusal {
  code: string;
  data?: { issues?: { path: string; code: string }[] };
}
/** A refusal as it is answered, but for the id of the request. */
const plain = (got: { status: number; data: unknown }): string =>
  JSON.stringify(got).replace(/"requestId":"[^"]*"/g, '');

// ---------- sums ----------

const DAY_MS = 86_400_000;
const daysAgo = (days: number): string =>
  new Date(Date.now() - days * DAY_MS).toISOString().slice(0, 10);
/** A day, its number of visits, and more rows of it. */
type Row = [day: string, kind: string, ref: string, n: number, page?: string, version?: string];

async function addSums(site: At, rows: readonly Row[]): Promise<void> {
  await tenantSql(site.t, 'client', [
    [
      `insert into tenant.site_days (tenant_id, site_id, day, kind, ref, n, page_key, version_id)
       select $1::uuid, $2::uuid, r.day, r.kind, r.ref, r.n, r.page, r.version
         from jsonb_to_recordset($3::jsonb) as r
           (day date, kind text, ref text, n bigint, page text, version uuid)`,
      [
        ...[site.t.tenantId, site.siteId],
        JSON.stringify(
          rows.map(([day, kind, ref, n, page = 'home', version = site.versionId]) => ({
            ...{ day, kind, ref, n, page, version },
          })),
        ),
      ],
    ],
  ]);
}
const answered = (site: At, basis: string, day: string, time = '12:00:00') =>
  tenantSql(site.t, 'client', [
    [
      `insert into tenant.site_consents
         (tenant_id, id, site_id, at, basis, statistics, marketing, wording, language)
       values ($1::uuid, $2::uuid, $3::uuid, $4, $5, false, false, 1, 'en')`,
      [site.t.tenantId, newId(), site.siteId, `${day}T${time}Z`, basis],
    ],
  ]);

const titled = (home: Record<string, string>, about: Record<string, string>): SiteDoc => {
  const doc = smallDoc();
  const titles = [home, about];
  return {
    ...doc,
    pages: doc.pages.map((page, i) => ({ ...page, title: titles[i] ?? page.title })),
  };
};
async function site(ws = a, doc = smallDoc()): Promise<At> {
  const t = at(ws);
  const siteId = await emptySite(t);
  const { versionId } = await putVersion(t as TestTenant, siteId, doc, { yes: false });
  return { t, siteId, versionId };
}
async function figures(of: At, from: string, to: string, ws = a): Promise<SiteFigures> {
  const got = await call<SiteFigures>('figures', { siteId: of.siteId, from, to }, ws);
  expect(got.status, JSON.stringify(got.data)).toBe(200);
  return got.data;
}
const NOTHING_MORE = {
  answers: { yes: 0, no: 0, notAsked: 0 },
  tooFew: true,
  told: null,
  pages: [],
  more: false,
};
const onlyTotals = (visits: number, views: number) => ({
  totals: {
    ...{ visits, views, arrivals: [], outcomes: [] },
    forms: { begun: 0, sent: 0, givenUp: 0 },
  },
  ...NOTHING_MORE,
});

describe('siteVisitors.figures', () => {
  it('tells what was counted, by hand', async () => {
    const first = await site(a, titled({ en: 'Home', sv: 'Hem' }, { en: 'About us' }));
    const second = await putVersion(
      first.t as TestTenant,
      first.siteId,
      titled({ en: 'Welcome' }, { en: 'Who we are' }),
      { yes: false, number: 2 },
    );
    const gone = newId();
    const [before, one, two, after] = [daysAgo(9), daysAgo(8), daysAgo(7), daysAgo(6)];
    const v2 = second.versionId;
    await addSums(first, [
      // Not in the chosen days; the first is a group of its own.
      [before, 'visit', '', 5],
      [before, 'view', '', 50],
      [before, 'arrival', 'ads', 9],
      [after, 'visit', '', 50],
      [after, 'view', '', 500],
      [after, 'arrival', 'link', 90],

      [one, 'visit', '', 6],
      [one, 'view', '', 10],
      [one, 'arrival', 'direct', 2],
      [one, 'arrival', 'search', 4],
      [one, 'seen', 'hero', 6],
      [one, 'seen', 'offer', 3],
      [one, 'depth', '25', 6],
      [one, 'depth', '50', 4],
      [one, 'depth', '75', 2],
      [one, 'depth', '100', 1],
      [one, 'click', 'hero.button', 3],
      [one, 'click', 'other', 2],
      [one, 'form', 'contact', 4],
      [one, 'sent', 'contact', 1],
      [one, 'outcome', 'form', 1],
      [one, 'view', '', 4, 'about'],
      [one, 'visit', '', 1, 'about'],
      [two, 'visit', '', 7],
      [two, 'view', '', 8],
      [two, 'arrival', 'direct', 5],
      [two, 'depth', '25', 5],
      [two, 'form', 'contact', 1],
      [two, 'outcome', 'booking', 2],
      [two, 'view', '', 30, 'home', v2],
      [two, 'view', '', 1, 'shop', v2],
      [two, 'view', '', 2, 'home', gone],
      // A visit that turned out to have begun the day before leaves a zero.
      [two, 'visit', '', 0, 'about'],
    ]);
    for (const [basis, n] of Object.entries({
      ...{ yes: 3, yes_over_signal: 1, no: 2, signal: 1, not_asked: 4, on_request: 2 },
    })) {
      for (let i = 0; i < n; i += 1) await answered(first, basis, i % 2 === 0 ? one : two);
    }
    await answered(first, 'yes', one, '00:00:00');
    await answered(first, 'yes', two, '23:59:59.999');
    await answered(first, 'yes', before, '23:59:59.999');
    await answered(first, 'yes', after, '00:00:00');
    // Another site of the same company.
    const other = await site();
    await addSums(other, [
      [one, 'visit', '', 100],
      [one, 'arrival', 'ads', 100],
    ]);
    await answered(other, 'no', one);

    const none = { read: { 25: 0, 50: 0, 75: 0, 100: 0 }, partsSeen: 0, clicks: 0 };
    const rest = { ...none, visits: 0, formsBegun: 0, formsSent: 0 };
    expect(await figures(first, one, two)).toEqual({
      totals: {
        visits: 14,
        views: 55,
        arrivals: [
          { channel: 'direct', n: 7 },
          { channel: 'search', n: 4 },
        ],
        outcomes: [
          { via: 'booking', n: 2 },
          { via: 'form', n: 1 },
        ],
        forms: { begun: 5, sent: 1, givenUp: 4 },
      },
      answers: { yes: 6, no: 3, notAsked: 4 },
      tooFew: false,
      told: { from: one, to: two },
      pages: [
        {
          ...{ ...rest, pageKey: 'home', title: { en: 'Welcome' }, versionId: v2 },
          ...{ versionNumber: 2, views: 30 },
        },
        {
          ...{ pageKey: 'home', title: { en: 'Home', sv: 'Hem' }, versionId: first.versionId },
          ...{ versionNumber: 1, visits: 13, views: 18 },
          read: { 25: 11, 50: 4, 75: 2, 100: 1 },
          ...{ partsSeen: 9, clicks: 5, formsBegun: 5, formsSent: 1 },
        },
        {
          ...{ ...rest, pageKey: 'about', title: { en: 'About us' }, versionId: first.versionId },
          ...{ versionNumber: 1, visits: 1, views: 4 },
        },
        {
          ...{ ...rest, pageKey: 'home', title: null, versionId: gone },
          ...{ versionNumber: null, views: 2 },
        },
        {
          ...{ ...rest, pageKey: 'shop', title: null, versionId: v2 },
          ...{ versionNumber: 2, views: 1 },
        },
      ],
      more: false,
    });
  });

  it('0, 4 and 5 visits: under 5 only the two totals', async () => {
    const day = daysAgo(3);
    for (const [visits, tooFew] of [
      [0, true],
      [4, true],
      [5, false],
    ] as const) {
      const of = await site();
      await answered(of, 'yes', day);
      if (visits > 0) {
        await addSums(of, [
          [day, 'visit', '', visits],
          [day, 'view', '', 9],
          [day, 'arrival', 'ads', visits],
          [day, 'click', 'hero.button', 2],
          [day, 'form', 'contact', 1],
          [day, 'outcome', 'form', 1],
        ]);
      }
      const got = await figures(of, daysAgo(30), daysAgo(0));
      if (tooFew) expect(got).toEqual(onlyTotals(visits, visits > 0 ? 9 : 0));
      else {
        expect(got).toMatchObject({
          totals: { visits, views: 9, arrivals: [{ channel: 'ads', n: 5 }] },
          ...{ tooFew, told: { from: day, to: day }, answers: { yes: 1 } },
          pages: [{ pageKey: 'home', clicks: 2 }],
        });
      }
    }
  });

  it('two questions whose times differ by a day tell nothing of the one visitor of that day', async () => {
    const of = await site();
    const [busy, lone, more] = [daysAgo(6), daysAgo(5), daysAgo(4)];
    await addSums(of, [
      [busy, 'visit', '', 6],
      [busy, 'view', '', 9],
      [busy, 'arrival', 'direct', 6],
      [lone, 'visit', '', 1],
      [lone, 'view', '', 3, 'about'],
      [lone, 'arrival', 'ads', 1],
      [lone, 'sent', 'contact', 1],
      [lone, 'outcome', 'form', 1],
    ]);
    await answered(of, 'yes_over_signal', lone);
    const without = await figures(of, busy, busy);
    const withLone = await figures(of, busy, lone);
    expect(without).toMatchObject({
      told: { from: busy, to: busy },
      totals: { visits: 6, views: 9 },
    });
    expect(withLone.totals).toEqual({ ...without.totals, visits: 7, views: 12 });
    expect({ ...withLone, totals: null }).toEqual({ ...without, totals: null });
    // From the other side, and alone.
    expect(await figures(of, lone, lone)).toEqual(onlyTotals(1, 3));
    expect(await figures(of, lone, more)).toEqual(onlyTotals(1, 3));

    // With four more the next day there are five, told together and never one without the other.
    await addSums(of, [
      [more, 'visit', '', 4],
      [more, 'arrival', 'search', 4],
    ]);
    expect(await figures(of, more, more)).toEqual(onlyTotals(4, 0));
    expect(await figures(of, lone, more)).toMatchObject({
      told: { from: lone, to: more },
      answers: { yes: 1 },
      totals: {
        arrivals: [
          { channel: 'search', n: 4 },
          { channel: 'ads', n: 1 },
        ],
      },
    });
    // Five visits that are parts of two groups.
    expect(await figures(of, busy, lone)).toEqual(withLone);

    // A day with an answer and no visit belongs to the group after it, and a day with nothing to none.
    const [answers, next, last] = [daysAgo(3), daysAgo(2), daysAgo(1)];
    const quiet = await site();
    await answered(quiet, 'no', answers);
    await addSums(quiet, [
      [busy, 'visit', '', 5],
      [next, 'visit', '', 5],
      // All of it taken back to a day before: nothing.
      [lone, 'visit', '', 0],
    ]);
    expect(await figures(quiet, next, last)).toEqual(onlyTotals(5, 0));
    for (const from of [lone, answers]) {
      expect(await figures(quiet, from, last)).toMatchObject({
        answers: { no: 1 },
        told: { from: answers, to: next },
      });
    }
    const empty = await site();
    await addSums(empty, [
      [busy, 'visit', '', 5],
      [next, 'visit', '', 5],
    ]);
    expect((await figures(empty, next, next)).told).toEqual({ from: next, to: next });
  });

  it('no two answers differ by 1 to 4 visits, whatever is asked and whenever', async () => {
    const of = await site();
    // The same numbers each time: a small generator of its own.
    let seed = 20_270_102;
    const random = (below: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const first = Date.parse('2026-03-01');
    const dayAt = (i: number): string => new Date(first + i * DAY_MS).toISOString().slice(0, 10);
    const DAYS = 50;
    const visits = Array.from(
      { length: DAYS },
      () => [0, 0, 1, 1, 2, 3, 4, 7][random(8)] as number,
    );
    // Of the days without a visit some have a view, an arrival or an answer alone, and some nothing.
    const has = visits.map((n) => n > 0 || random(2) === 0);
    await addSums(
      of,
      visits.flatMap((n, i): Row[] =>
        has[i]
          ? [
              [dayAt(i), 'visit', '', n],
              [dayAt(i), 'view', '', 1],
              [dayAt(i), 'arrival', 'link', 1],
            ]
          : [],
      ),
    );
    const all = visits.map((n, i) => ({ day: dayAt(i), visits: n })).filter((_, i) => has[i]);

    const told: boolean[][] = [];
    for (let i = 0; i < 80; i += 1) {
      const from = random(DAYS);
      const to = from + random(DAYS - from);
      // Asked on its last day or later: that day, and what comes after it, is not over.
      const now = to + random(4);
      const asked = { siteId: of.siteId, from: dayAt(from), to: dayAt(to) };
      const got = await siteFigures(a.db, asked, new Date(first + now * DAY_MS + DAY_MS / 2));
      const settled = all.filter(({ day }) => day < dayAt(now));
      // From the last day that ends a group by itself: the same as from the very first day.
      expect(got.told).toEqual(wholeGroups(settled, asked));
      expect(got.totals.visits).toBe(visits.slice(from, to + 1).reduce((x, y) => x + y, 0));
      const { told: span } = got;
      const days = visits.map(
        (_, d) => span !== null && dayAt(d) >= span.from && dayAt(d) <= span.to,
      );
      // Each day has one arrival: the sums are of exactly the days that are named.
      expect(got.totals.arrivals[0]?.n ?? 0).toBe(days.filter((is, d) => is && has[d]).length);
      told.push(days);
    }
    let compared = 0;
    for (const x of told) {
      for (const y of told) {
        const apart = visits.reduce((sum, n, d) => sum + (x[d] && !y[d] ? n : 0), 0);
        expect(apart === 0 || apart >= 5, `${apart}`).toBe(true);
        if (apart > 0) compared += 1;
      }
    }
    expect(compared).toBeGreaterThan(1_000);
  }, 60_000);

  it('asked again while a visitor is there: a day is told when it is over and all of it counted', async () => {
    const of = await site();
    const visitor = await addVisitor(of.t, of.siteId);
    const day = Date.parse('2026-05-04');
    await addSums(of, [
      ['2026-05-03', 'visit', '', 5],
      ['2026-05-04', 'visit', '', 8],
      ['2026-05-04', 'view', '', 8],
    ]);
    const ask = (now: number) =>
      siteFigures(a.db, { siteId: of.siteId, from: '2026-05-01', to: '2026-05-04' }, new Date(now));
    const noon = await ask(day + DAY_MS / 2);
    expect(noon).toMatchObject({
      totals: { visits: 13 },
      told: { from: '2026-05-03', to: '2026-05-03' },
    });
    const late = day + DAY_MS - 60_000;
    await tell(of, [{ visitorId: visitor.id, at: late, events: ['view'], from: '/?gclid=One' }]);
    // The day is over, and this page view still waits.
    expect(await ask(day + 2 * DAY_MS)).toEqual(noon);
    await foldAll(of.t, { now: new Date(day + DAY_MS) });
    expect(await ask(day + DAY_MS + 60_000)).toEqual({
      ...noon,
      totals: { ...noon.totals, visits: 14, views: 9 },
    });
    expect(await ask(day + DAY_MS + 10 * 60_000)).toMatchObject({
      told: { from: '2026-05-03', to: '2026-05-04' },
      totals: { visits: 14, arrivals: [{ channel: 'ads', n: 1 }] },
    });
  });

  it('names at most 200 pages, the most viewed first, and nobody', async () => {
    const of = await site();
    const day = daysAgo(2);
    const visitor = await addVisitor(of.t, of.siteId, { landing: '/?utm_source=paper' });
    await addSums(of, [
      [day, 'visit', '', 5],
      ...Array.from({ length: 200 }, (_, i): Row => [day, 'view', '', i + 1, `page-${i}`]),
    ]);
    const got = await figures(of, day, day);
    expect([got.pages.length, got.more]).toEqual([200, true]);
    expect(got.pages.map((page) => page.views)).toEqual(
      Array.from({ length: 200 }, (_, i) => 200 - i),
    );
    const text = JSON.stringify(got);
    expect(text).not.toContain(visitor.id);
    expect(text).not.toMatch(/\d\d:\d\d|paper/);
    await addSums(of, [[daysAgo(3), 'visit', '', 5]]);
    expect(await figures(of, daysAgo(3), daysAgo(3))).toMatchObject({ more: false });
  });

  it('refuses days that make no sense, and a site that is not the company’s', async () => {
    const of = await site();
    const theirs = await site(b);
    await addSums(theirs, [[daysAgo(3), 'visit', '', 9]]);
    const tomorrow = daysAgo(-1);
    for (const [from, to, code] of [
      [daysAgo(1), tomorrow, 'in_future'],
      [daysAgo(1), daysAgo(2), 'invalid_range'],
      [daysAgo(367), daysAgo(1), 'too_long'],
    ] as const) {
      const got = await call<Refusal>('figures', { siteId: of.siteId, from, to });
      expect([code, got.status, got.data.data?.issues]).toEqual([
        code,
        422,
        [{ path: 'to', code }],
      ]);
    }
    expect(
      (await call('figures', { siteId: of.siteId, from: daysAgo(366), to: daysAgo(1) })).status,
    ).toBe(200);
    for (const bad of ['2026-02-30', '0000-01-01', '2026-1-1', '2026-01-01T10:00:00Z', 'x']) {
      const input = { siteId: of.siteId, from: bad, to: daysAgo(1) };
      expect([bad, (await call('figures', input)).status]).toEqual([bad, 400]);
    }
    const span = { from: daysAgo(9), to: daysAgo(0) };
    const none = await call('figures', { siteId: newId(), ...span });
    expect(none.status).toBe(404);
    expect(plain(await call('figures', { siteId: theirs.siteId, ...span }))).toBe(plain(none));
    expect(await figures(theirs, span.from, span.to, b)).toMatchObject({ totals: { visits: 9 } });
  });
});

// Review: staff ask it for one website; that it answers a list, and of one company alone, is its contract.
describe('visitsOfSites', () => {
  it('answers a list of websites in one question, each with its own sum and none of B', async () => {
    const [one, two, quiet, unasked] = [await site(), await site(), await site(), await site()];
    const theirs = await site(b);
    await addSums(one, [
      [daysAgo(0), 'visit', '', 1],
      [daysAgo(29), 'visit', '', 2],
      [daysAgo(29), 'visit', '', 4, 'about'],
      [daysAgo(30), 'visit', '', 100],
      [daysAgo(1), 'view', '', 50],
    ]);
    await addSums(two, [[daysAgo(3), 'visit', '', 9]]);
    await addSums(quiet, [[daysAgo(3), 'visit', '', 0]]);
    await addSums(unasked, [[daysAgo(3), 'visit', '', 6]]);
    await addSums(theirs, [[daysAgo(3), 'visit', '', 8]]);
    const asked = [one, two, quiet, theirs].map(({ siteId }) => siteId);
    const ask = (ws: Workspace, ids: readonly string[]) =>
      ws.db.read((tx) => visitsOfSites(tx, ids, 30));
    expect(Object.fromEntries(await ask(a, asked))).toEqual({ [one.siteId]: 7, [two.siteId]: 9 });
    expect(Object.fromEntries(await ask(b, asked))).toEqual({ [theirs.siteId]: 8 });
    expect((await ask(a, [])).size).toBe(0);
  });
});

// ---------- forgetting ----------

const deal = async (ws = a, values: Record<string, unknown> = {}): Promise<string> => {
  const made = await answer<{ id: string }>(
    app.as(ws.members.admin.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Example deal', [STAGE]: 'lead', ...values },
    }),
  );
  expect(made.status, JSON.stringify(made.data)).toBe(200);
  return made.data.id;
};
/** A visitor whose form and booking became this lead. */
async function visitorOf(of: At, recordId: string): Promise<string> {
  const made = await busyVisitor({ ...of, t: of.t as TestTenant, approvalId: '' });
  for (const id of [made.lead, made.booking]) {
    await inChange(of.t as TestTenant, (tx) =>
      changeSiteOutcome(tx, id, { lead: { typeId: DEAL, recordId } }),
    );
  }
  return made.id;
}
const auditOf = (ws: Workspace, recordId: string) =>
  rowsOf<Record<string, unknown>>(
    at(ws),
    `select action, object_kind, actor_user_id::text as "by", detail from ${AUDIT_LOG_SOURCE} x
      where tenant_id = $1::uuid and object_id = $2 and action like 'site.%' order by id`,
    [ws.tenantId, recordId],
  );
const eventsOf = (ws: Workspace, recordId: string) =>
  rowsOf<Record<string, unknown>>(
    at(ws),
    `select topic, payload from ${OUTBOX_SOURCE} x
      where tenant_id = $1::uuid and topic like 'site.visitors.%' and payload ->> 'id' = $2`,
    [ws.tenantId, recordId],
  );

describe('siteVisitors.forget', () => {
  it('forgets the visitors of a lead at two sites, with the proof, and nobody else', async () => {
    const [one, two] = [await site(), await site()];
    const [recordId, other] = [await deal(), await deal()];
    const gone = [await visitorOf(one, recordId), await visitorOf(two, recordId)];
    const stays = await visitorOf(one, other);

    const got = await call('forget', { typeId: DEAL, recordId: recordId.toUpperCase() });
    expect(got).toEqual({ status: 200, data: { visitors: 2 } });
    const online = (of: At) => ({ ...of, t: of.t as TestTenant });
    for (const id of gone)
      expect(await placesOf(online(one), id)).toEqual(['site_consents.visitor_id']);
    expect((await visitorsAt(online(one))).map(({ id }) => id)).toEqual([stays]);
    expect(await visitorsAt(online(two))).toEqual([]);
    for (const here of [one, two]) {
      expect(await consentsAt(online(here))).toMatchObject([{ basis: 'on_request' }]);
    }
    const row = {
      action: 'site.visitors.forget',
      object_kind: 'record',
      by: a.members.admin.userId,
    };
    expect(await auditOf(a, recordId)).toEqual([{ ...row, detail: { typeId: DEAL, visitors: 2 } }]);
    expect(await eventsOf(a, recordId)).toEqual([
      { topic: 'site.visitors.forgotten', payload: { typeId: DEAL, id: recordId } },
    ]);

    // Again, and for a record nobody came by: 0 is an answer.
    for (const id of [recordId, await deal()]) {
      expect(await call('forget', { typeId: DEAL, recordId: id })).toEqual({
        status: 200,
        data: { visitors: 0 },
      });
    }
    expect((await auditOf(a, recordId))[1]).toEqual({
      ...row,
      detail: { typeId: DEAL, visitors: 0 },
    });
  });

  it('a record the caller may not read is as one that is not there, and nobody is forgotten', async () => {
    const of = await site();
    const [low, high, lost, open] = [
      await deal(a, { [PROBABILITY]: 10 }),
      await deal(a, { [PROBABILITY]: 90 }),
      await deal(),
      await deal(a, { [PROBABILITY]: 10 }),
    ];
    const ids = [];
    for (const id of [low, high, lost, open]) ids.push(await visitorOf(of, id));
    const theirs = await deal(b);
    const theirVisitor = await visitorOf(await site(b), theirs);
    const removed = await app
      .as(a.members.admin.session, a.host)
      .call('records.remove', { typeId: DEAL, id: lost, expectedVersion: 1 });
    expect(removed.status).toBe(200);

    const missing = plain(await call('forget', { typeId: DEAL, recordId: newId() }));
    expect(missing).toContain('"status":404');
    const refused = async (typeId: string, recordId: string, who = a.members.admin) =>
      expect(plain(await call('forget', { typeId, recordId }, a, who))).toBe(missing);
    await refused(DEAL, lost);
    await refused(DEAL, theirs);
    await refused(COMPANY, low);
    await refused(newId(), low);
    await refused(DEAL, 'x');
    await refused('x', low);

    const seed = { userId: null, staffId: null, requestId: 'site-visitors-test' };
    const become = async (roleId: string) => {
      await setUserRoles(a.db, seed, a.mover.userId, [roleId]);
      resetLoaderCaches();
      app = testApp();
    };
    /** Whether the record itself is answered: the role is the one that was meant. */
    const reads = async (id: string) => {
      const got = await app.as(a.mover.session, a.host).call('records.get', { typeId: DEAL, id });
      return got.status === 200 && got.data !== null;
    };
    await become(BLIND.id);
    for (const id of [low, high, newId()]) await refused(DEAL, id, a.mover);
    await become(SOME.id);
    expect([await reads(low), await reads(high)]).toEqual([false, true]);
    await refused(DEAL, low, a.mover);
    await refused(DEAL, newId(), a.mover);
    expect((await visitorsAt({ ...of, t: of.t as TestTenant })).map(({ id }) => id).sort()).toEqual(
      [...ids].sort(),
    );
    for (const id of [low, lost]) expect(await auditOf(a, id)).toEqual([]);
    const forgotten = { status: 200, data: { visitors: 1 } };
    expect(await call('forget', { typeId: DEAL, recordId: high }, a, a.mover)).toEqual(forgotten);
    // Who reads the record without some of its fields may, and is told nothing of them.
    await become(HALF.id);
    expect(await call('forget', { typeId: DEAL, recordId: open }, a, a.mover)).toEqual(forgotten);
    expect(await placesOf({ t: at(b) as TestTenant }, theirVisitor)).toContain('site_visitors.id');
    await become(ROLE_IDS.viewer);
  }, 60_000);

  it('is for a person of the company alone: no support session, no preview, no key', async () => {
    const of = await site();
    const recordId = await deal();
    const visitor = await visitorOf(of, recordId);
    const { admin } = a.members;
    const support = await supportSession(app, admin.userId, a);
    for (const id of [recordId, newId()]) {
      const input = { typeId: DEAL, recordId: id };
      const asStaff = await app.as(support, a.host).call('siteVisitors.forget', input);
      expect([asStaff.status, (asStaff.data as Refusal).code]).toEqual([403, 'FORBIDDEN']);
      const preview = await app.fetch(
        new Request(`https://${a.host}/api/rpc/siteVisitors/forget`, {
          method: 'POST',
          headers: {
            origin: `https://${a.host}`,
            cookie: admin.session.cookie,
            'content-type': 'application/json',
            [PREVIEW_HEADER]: PREVIEW_VALUES.live,
          },
          body: JSON.stringify({ json: input }),
        }),
      );
      expect(preview.status).toBe(403);
    }
    const day = { siteId: of.siteId, from: daysAgo(2), to: daysAgo(1) };
    expect((await app.as(support, a.host).call('siteVisitors.figures', day)).status).toBe(200);
    expect(await auditOf(a, recordId)).toEqual([]);
    expect((await visitorsAt({ ...of, t: of.t as TestTenant })).map(({ id }) => id)).toEqual([
      visitor,
    ]);
  });

  it('both need the grant, the feature and a session; an API key reaches neither', async () => {
    const plainWs = await crmWorkspace();
    await setFeatures(plainWs.tenantId, {
      ...{ 'sites.core': true, 'sites.tracking': true, 'api.keys': true },
    });
    const of = await site(plainWs);
    const inputs = {
      figures: { siteId: of.siteId, from: daysAgo(2), to: daysAgo(1) },
      forget: { typeId: DEAL, recordId: await deal(plainWs) },
    };
    const { key } = await keyFor(plainWs, ROLE_IDS.admin);
    for (const path of ['figures', 'forget'] as const) {
      for (const name of ['viewer', 'sales', 'limited'] as const) {
        const got = await call(path, inputs[path], plainWs, plainWs.members[name]);
        expect([path, name, got.status]).toEqual([path, name, 403]);
      }
      const nobody = await app.as(null, plainWs.host).call(`siteVisitors.${path}`, inputs[path]);
      expect([path, nobody.status]).toEqual([path, 401]);
      expect((await v1(app, plainWs.host, key, `siteVisitors/${path}`, inputs[path])).status).toBe(
        404,
      );
      expect([path, (await call(path, inputs[path], plainWs)).status]).toEqual([path, 200]);
    }
    await setFeatures(plainWs.tenantId, { 'sites.tracking': false });
    app = testApp();
    for (const path of ['figures', 'forget'] as const) {
      expect([path, (await call(path, inputs[path], plainWs)).status]).toEqual([path, 404]);
    }
  }, 60_000);
});
