// The attack on consent, visits and the write without an audit row (step TWS3S17; autobuild/SPEC.md
// "Independent review"): one named case for each question of its brief, which stays. A1 to A4: does
// anything of one website, company or person count for another; B1 to B5: before the yes, after the no,
// the country, what a stranger can make us do, and what a person reads. Made-up companies under
// `.example.test`, of this file only; the two companies use the same ids on purpose.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getTenantDb, insertBeacon, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  closeConnections,
  createTestTenant,
  purgeTenant,
  scratchQueue,
  withConn,
} from '@erp/db/testing';
import { defineSchedule, registeredSchedules, runSchedules, syncSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { ANSWER_COOKIE, VISITOR_COOKIE } from '@erp/site';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../../src/index.ts';
import { createSiteApp } from '../../../src/sites/app.ts';
import {
  CHANGES,
  giveAnswer,
  NETWORK_CHANGES,
  NEW_VISITORS,
  REFUSALS,
  roomForChange,
} from '../../../src/sites/consent/answers.ts';
import { onConsent } from '../../../src/sites/consent/given.ts';
import { consentRoutes } from '../../../src/sites/consent/routes.ts';
import { tokenHash, visitorToken } from '../../../src/sites/consent/visitors.ts';
import { DOOR_RULES, makeTicket, openDoor, type SiteRef } from '../../../src/sites/door/index.ts';
import { dropSiteHost, resolveSiteHost } from '../../../src/sites/host.ts';
import { recordSiteStep, registerSites } from '../../../src/sites/index.ts';
import { tenantsWithRows } from '../../../src/sites/visits/among.ts';
import { siteFigures } from '../../../src/sites/visits/figures.ts';
import { ownNames } from '../../../src/sites/visits/own-names.ts';
import { visitRoutes } from '../../../src/sites/visits/route.ts';
import { sending } from '../door/support.ts';
import { inChange } from '../seams-support.ts';
import {
  ask,
  example,
  type Online,
  onlineSite,
  ownName,
  putVersion,
  SITES,
} from '../serve-support.ts';
import { rowsOf } from '../store-support.ts';
import {
  nameSite,
  platformSql,
  removeSiteNames,
  setFeatures,
  setTenantStatus,
} from '../support.ts';
import { foldAll, sumsIn, visitsIn } from '../visits/fold-support.ts';
import { stepOf, stepsIn } from '../visits/steps-support.ts';
import {
  anyAddress,
  Browser,
  consentsAt,
  countsInMemory,
  KEY,
  newStand,
  type Stand,
  told,
  tracesAt,
  visitorsAt,
} from './answers-support.ts';
import { beaconOf, busyVisitor, leftOf, NOTHING, newTicket, placesOf } from './back-support.ts';
import { addVisit, addVisitor } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const YES = { what: 'all' };
const NO = { what: 'none' };
const STATS = { what: 'chosen', stats: '1' };
const UNASKED = { what: 'unasked' };
const HOUR = 3_600_000;

/** A website; another one of the same company; one of another company with the very same ids. */
let site: Online;
let sister: Online;
let other: Online;
let stand: Stand;
const ran: string[] = [];
const companies: Online[] = [];
/** A website of a company of its own. */
async function newCompany(): Promise<Online> {
  const made = await onlineSite(example('consultancy'));
  companies.push(made);
  await setFeatures(made.t.tenantId, { core: true, 'sites.tracking': true });
  return made;
}
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', KEY);
  vi.stubEnv('VERCEL', '1');
  vi.stubEnv('CLIENT_COUNTRY_HEADER', '');
  registerSites();
  onConsent('attack-test', async (_tx, given) => void ran.push(given.pageKey));
  site = await onlineSite(example('consultancy'));
  sister = await onlineSite(example('craftsman'), { t: site.t });
  const theirs = await createTestTenant();
  await setFeatures(theirs.tenantId, { 'sites.core': true });
  other = await onlineSite(example('consultancy'), {
    t: theirs,
    siteId: site.siteId,
    versionId: site.versionId,
  });
  for (const { t } of [site, other]) await setFeatures(t.tenantId, { 'sites.tracking': true });
  stand = newStand();
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await removeSiteNames();
  for (const { t } of [site, other, ...companies]) await purgeTenant(t.tenantId);
});

const refOf = (at: Online, host = at.host): SiteRef => ({
  tenantId: at.t.tenantId,
  siteId: at.siteId,
  host,
});
/** Everything an answer can leave at a website. */
const all = async (at: Online) => [await visitorsAt(at), await consentsAt(at), await tracesAt(at)];
/** A browser that holds this visitor's cookie, and nothing of an answer. */
const holding = (
  token: string,
  at = site,
  nature: ConstructorParameters<typeof Browser>[2] = {},
) => {
  const browser = new Browser(stand, at, nature);
  browser.cookies.set(VISITOR_COOKIE, token);
  return browser;
};
const visitsApp = (deps: Parameters<typeof visitRoutes>[0] = {}) =>
  createSiteApp({
    routes: visitRoutes(deps),
    reportError: (error) => {
      throw error;
    },
  });
type App = ReturnType<typeof visitsApp>;
/** A page view as the script sends it. */
function view(
  app: App,
  at: Online,
  token: string | null,
  over: { fields?: Record<string, string>; headers?: Record<string, string>; host?: string } = {},
): Promise<Response> {
  const host = over.host ?? at.host;
  return ask(app, `https://${host}/_s/v`, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      origin: `https://${host}`,
      'x-forwarded-for': anyAddress(),
      'x-vercel-ip-country': 'US',
      ...(token === null ? {} : { cookie: `${VISITOR_COOKIE}=${token}` }),
      ...over.headers,
    },
    body: new URLSearchParams({ v: at.versionId, p: 'home', e: 'view', ...over.fields }),
  });
}
const beaconsOf = (at: Online, visitorId?: string) =>
  rowsOf<{ source: { from: string | null; ref: string | null } | null }>(
    at.t,
    `select source from tenant.site_beacons where tenant_id = $1::uuid
      and site_id = $3::uuid and ($2::uuid is null or visitor_id = $2::uuid) order by id`,
    [at.t.tenantId, visitorId ?? null, at.siteId],
  );
/** Whether the answer ended the visitor's cookie. */
const endsVisitor = (response: Response): boolean =>
  response.headers.getSetCookie().some((l) => l.startsWith(`${VISITOR_COOKIE}=;`));

describe('A1: nothing of one website, company or person counts for another', () => {
  it('a cookie: unknown at the sister and at the other company, whatever it sends there', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId);
    for (const at of [sister, other]) {
      const before = await visitorsAt(at);
      expect(endsVisitor(await view(visitsApp(), at, token)), 'a page view').toBe(true);
      // A yes with somebody's cookie makes nobody there: it ends as the refusal.
      for (const fields of [YES, UNASKED]) {
        const browser = holding(token, at, { country: 'US' });
        expect(await told(await browser.send(fields))).toEqual([200, { do: 'quiet' }]);
        expect(browser.token).toBeUndefined();
      }
      expect(await visitorsAt(at)).toEqual(before);
      expect(await beaconsOf(at)).toEqual([]);
    }
    expect((await visitorsAt(site)).some((row) => row.id === id)).toBe(true);
  });

  it('the same id, token and ticket in both companies: each answer changes its own alone', async () => {
    const same = { id: newId(), token: Buffer.alloc(32, 7).toString('base64url') };
    await addVisitor(site.t, site.siteId, same);
    await addVisitor(other.t, other.siteId, same);
    expect(await told(await holding(same.token, other).send(STATS))).toEqual([
      200,
      { do: 'track' },
    ]);
    const of = async (at: Online) => (await visitorsAt(at)).find(({ id }) => id === same.id);
    expect((await of(site))?.marketing).toBe(true);
    expect((await of(other))?.marketing).toBe(false);
    expect(await told(await holding(same.token, other).send(NO))).toEqual([200, { do: 'quiet' }]);
    expect([(await of(site))?.id, await of(other)]).toEqual([same.id, undefined]);
    // The token of a ticket is another one at every website.
    const command = newId();
    const tokens = [site, sister, other].map((at) => visitorToken(refOf(at), command));
    expect(new Set(tokens).size).toBe(3);
  });

  it('a ticket opens its own website and its own rule, and its words are those it was used for', async () => {
    for (const at of [sister, other]) {
      const before = await all(at);
      const ticket = new Browser(stand, site).ticket('consent');
      const given = await new Browser(stand, at).deliver(
        new Browser(stand, at).request(YES, { ticket }),
      );
      expect(given.headers.get('x-door')).toBe('confirm');
      expect(await all(at)).toEqual(before);
    }
    const browser = new Browser(stand, site, { country: 'US' });
    for (const rule of DOOR_RULES.map(({ name }) => name)) {
      for (const [fields, own] of [
        [YES, 'consent'],
        [UNASKED, 'unasked'],
      ] as const) {
        if (rule === own) continue;
        const sent = await browser.deliver(
          browser.request(fields, { ticket: browser.ticket(rule) }),
        );
        expect(sent.headers.get('x-door'), `${rule} for ${own}`).toBe('confirm');
      }
    }
    // The same command with other words, below the door: neither stored nor told the first answer.
    const ticket = { ...newTicket(site), door: 'consent' };
    const input = {
      site: refOf(site),
      ticket,
      visitor: null,
      what: 'stats' as const,
      basis: 'yes' as const,
      scripted: true,
      mayAdd: true,
      language: 'en',
      fresh: false,
      from: null,
      ref: null,
      country: 'SE',
      now: new Date(),
    };
    const db = getTenantDb(site.t.tenantId);
    expect((await giveAnswer(db, input)).state).toBe('given');
    const words = { ...ticket, digest: 'e'.repeat(32) };
    expect(await giveAnswer(db, { ...input, ticket: words, what: 'all' })).toEqual({
      state: 'reused',
    });
  });

  it('a version, a page and a section of another website: no yes, no visit and no number', async () => {
    const before = await all(sister);
    const wrong = new Browser(stand, sister);
    const place = { versionId: site.versionId };
    expect(await told(await wrong.send(YES, { place }))).toEqual([400, { code: 'bad_request' }]);
    expect(await all(sister)).toEqual(before);

    const { id, token } = await addVisitor(sister.t, sister.siteId);
    const app = visitsApp();
    await view(app, sister, token, { fields: { v: site.versionId } });
    await view(app, sister, token, { fields: { p: 'no-such-page' } });
    await view(app, sister, token, { fields: { e: 'seen:no-such-part' } });
    expect(await beaconsOf(sister, id)).toHaveLength(3);
    await foldAll(sister.t);
    expect([await beaconsOf(sister, id), await visitsIn(sister), await sumsIn(sister)]).toEqual([
      [],
      [],
      {},
    ]);
  });

  it("another visitor's id written at the wrong website or company is no row", async () => {
    const { id } = await addVisitor(site.t, site.siteId);
    for (const at of [sister, other]) {
      const row = { ...beaconOf(at, id), siteId: at.siteId };
      expect(await insertBeacon(getTenantDb(at.t.tenantId), [row])).toBe(0);
    }
  });

  it('two names of one website are one, and a name that moved leads to nobody', async () => {
    const name = ownName();
    await setFeatures(site.t.tenantId, { 'sites.domains': true });
    await nameSite(site.t.tenantId, site.siteId, name, 'custom');
    const { id, token } = await addVisitor(site.t, site.siteId);
    const app = visitsApp();
    // An own domain nobody marked asks; this visitor said yes by hand.
    expect((await view(app, site, token, { host: name })).status).toBe(204);
    expect(await beaconsOf(site, id)).toHaveLength(1);

    await platformSql('update platform.site_domains set site_id = $2::uuid where hostname = $1', [
      name,
      sister.siteId,
    ]);
    dropSiteHost(name);
    expect((await resolveSiteHost(name))?.site.siteId).toBe(sister.siteId);
    expect(endsVisitor(await view(app, sister, token, { host: name }))).toBe(true);
    expect(await beaconsOf(site, id)).toHaveLength(1);
    expect(await beaconsOf(sister)).toEqual([]);
  });

  it('the question of a schedule names nobody it was not asked about', async () => {
    const [mine, theirs] = [site.t.tenantId, other.t.tenantId];
    for (const what of ['beacons', 'any'] as const) {
      const asked: string[] = [];
      const among = tenantsWithRows(what, {
        ask: async (id) => {
          asked.push(id);
          return true;
        },
      });
      expect([await among('db', [mine]), asked]).toEqual([[mine], [mine]]);
      const failing = tenantsWithRows(what, { ask: () => Promise.reject(new Error('away')) });
      expect(await failing('db', [mine])).toEqual([mine]);
      expect(await tenantsWithRows(what)('db', [])).toEqual([]);
      expect([mine, theirs]).toEqual(
        expect.arrayContaining([...(await tenantsWithRows(what)('db', [mine, theirs]))]),
      );
    }
  });

  it('a ticket of this moment opens `unasked` and no other rule of any track', async () => {
    expect(DOOR_RULES.filter((rule) => 'young' in rule).map(({ name }) => name)).toEqual([
      'unasked',
    ]);
    const now = Date.now();
    const at = refOf(site);
    const place = { versionId: site.versionId, pageKey: 'home', sectionId: 'consent' };
    for (const rule of DOOR_RULES) {
      const { count } = countsInMemory();
      const deps = { now: () => now, count, use: async () => true };
      const ticket = makeTicket(at, place, rule.name, deps) ?? '';
      const sent = await openDoor(sending(at, { ticket, ip: anyAddress() }), at, rule, deps);
      expect([rule.name, sent.ok]).toEqual([rule.name, rule.name === 'unasked']);
      // A caller cannot give the field to a rule whose line has none, nor take it from `unasked`.
      const { young: _young, ...plain } = rule;
      const turned = rule.young ? plain : { ...rule, young: true as const };
      await expect(openDoor(sending(at, { ticket }), at, turned, deps)).rejects.toThrow(TypeError);
    }
  });

  it('`unasked` writes "not asked" from a country that does not ask, and nothing else', async () => {
    const before = await all(site);
    for (const nature of [{ country: 'SE' }, { country: null }, { country: 'us' }]) {
      const asked = await new Browser(stand, site, nature).send(UNASKED);
      expect(await told(asked)).toEqual([409, { do: 'ask' }]);
      expect(asked.headers.has('set-cookie')).toBe(false);
    }
    expect(await all(site)).toEqual(before);
    const free = new Browser(stand, site, { country: 'US' });
    // Fields of a yes by hand change nothing of it.
    const sent = { ...UNASKED, stats: '1', ads: '1', signal: '1', basis: 'yes' };
    expect(await told(await free.send(sent))).toEqual([200, { do: 'track' }]);
    const mine = (await visitorsAt(site)).find((v) => v.token_hash === tokenHash(free.token ?? ''));
    expect(mine?.basis).toBe('not_asked');
    expect(free.answer).toMatch(/\.all\.unasked$/);
  });

  it('`unasked` beside the cookie of somebody who allowed statistics alone adds no advertising', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId, { marketing: false });
    const mine = async () => (await visitorsAt(site)).find((row) => row.id === id);
    // From a country that asks nothing of the yes by hand changes.
    expect(await told(await holding(token).send(UNASKED))).toEqual([409, { do: 'ask' }]);
    expect(await mine()).toMatchObject({ basis: 'yes', marketing: false });
    const abroad = holding(token, site, { country: 'US' });
    expect(await told(await abroad.send({ ...UNASKED, ads: '1' }))).toEqual([200, { do: 'track' }]);
    expect(await mine()).toMatchObject({ marketing: false });
    expect(abroad.answer).toMatch(/\.stats\.unasked$/);
  });
});

describe('A2: the write without an audit row', () => {
  const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
  /** Files that hold statements of the product: every source and migration, no test. */
  const sources = ['packages', 'apps'].flatMap((top) =>
    readdirSync(join(ROOT, top)).flatMap((name) =>
      ['src', 'server', 'migrations', 'api'].flatMap((dir) => {
        try {
          return readdirSync(join(ROOT, top, name, dir), { recursive: true, encoding: 'utf8' })
            .filter(
              (file) => /\.(?:[cm]?[jt]sx?|sql)$/.test(file) && !file.includes('node_modules'),
            )
            .map((file) => join(top, name, dir, file));
        } catch {
          return [];
        }
      }),
    ),
  );

  it('four files write the table, and only `insertBeacon` adds a new row', () => {
    expect(sources.length).toBeGreaterThan(1_000);
    const WRITES =
      /\b(insert\s+into|update|delete\s+from|merge\s+into|truncate(?:\s+table)?|copy)\s+(?:only\s+)?tenant\.site_beacons\b/gi;
    const found: Record<string, string[]> = {};
    for (const file of sources) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      if (!text.includes('site_beacons') && !text.includes('siteBeacons')) continue;
      const verbs = [...text.matchAll(WRITES)].map((m) =>
        (m[1] as string).toLowerCase().replace(/\s+/g, ' '),
      );
      if (verbs.length > 0) found[file] = [...new Set(verbs)].sort();
    }
    expect(found).toEqual({
      'packages/db/src/site-beacons.ts': ['insert into'],
      // The same row once more, its address cut (`cutBeacons`).
      'packages/server/src/sites/consent/back.ts': ['delete from', 'insert into'],
      'packages/server/src/sites/visits/fold.ts': ['delete from'],
      'packages/server/src/sites/visits/keep.ts': ['delete from'],
    });
    // Whoever names it in code, and not in a comment.
    const callers = sources.filter((file) => {
      if (file.startsWith(join('packages', 'db', 'src')) || file.endsWith('.sql')) return false;
      const code = readFileSync(join(ROOT, file), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
      return code.includes('insertBeacon');
    });
    expect(callers).toEqual(['packages/server/src/sites/visits/route.ts']);
  });

  it('no function, rule or trigger of the database writes it, and no row can be changed', async () => {
    const functions = await rowsOf<{ name: string }>(
      site.t,
      `select n.nspname || '.' || p.proname as name from pg_proc p
         join pg_namespace n on n.oid = p.pronamespace
        where p.prosrc ilike '%site_beacons%' order by 1`,
    );
    // The guard is named after the table; the other names it among those a restore refuses.
    expect(functions.map(({ name }) => name)).toEqual(['tenant_fn.rule_of_restore']);
    const beside = await rowsOf<{ name: string }>(
      site.t,
      `select t.tgname::text as name from pg_trigger t
        where t.tgrelid = 'tenant.site_beacons'::regclass and not t.tgisinternal
       union all
       select r.rulename::text from pg_rewrite r where r.ev_class = 'tenant.site_beacons'::regclass
        order by 1`,
    );
    expect(beside).toEqual([{ name: 'site_beacons_guard' }]);

    const { id } = await addVisitor(site.t, site.siteId);
    await insertBeacon(getTenantDb(site.t.tenantId), [beaconOf(site, id)]);
    for (const role of ['client', 'admin'] as const) {
      await expect(
        withConn(role, site.t.target, async (c) => {
          await c.query('begin');
          await c.query(`select set_config('app.tenant_id', $1, true)`, [site.t.tenantId]);
          await c.query(`update tenant.site_beacons set page_key = 'x' where visitor_id = $1`, [
            id,
          ]);
        }),
      ).rejects.toMatchObject({ code: '42501' });
    }
  });

  it('whatever a row carries, only page views of this company are added', async () => {
    const { id } = await addVisitor(site.t, site.siteId);
    const tables = await rowsOf<{ name: string }>(
      site.t,
      `select c.relname as name from pg_class c
        where c.relnamespace = 'tenant'::regnamespace and c.relkind in ('r', 'p')
          and not c.relispartition and c.relname <> 'site_beacons'
          and exists (select from pg_attribute a where a.attrelid = c.oid and a.attname = 'tenant_id')
        order by 1`,
    );
    const counts = async (at: Online) => {
      const parts = tables.map(
        ({ name }) => `select '${name}' as name, count(*)::int as n from tenant."${name}"
                        where tenant_id = $1::uuid`,
      );
      // By name: PostgreSQL may read the parts of a union side by side and then answers in any order.
      return rowsOf(at.t, `${parts.join(' union all ')} order by name`, [at.t.tenantId]);
    };
    const before = [await counts(site), await counts(other)];
    const evil = {
      ...beaconOf(site, id),
      tenantId: other.t.tenantId,
      tenant_id: other.t.tenantId,
      pageKey: "x'); delete from tenant.sites; --",
      events: ["view'::jsonb); drop table tenant.sites; --"],
    };
    expect(await insertBeacon(getTenantDb(site.t.tenantId), [evil])).toBe(1);
    expect([await counts(site), await counts(other)]).toEqual(before);
    expect(await beaconsOf(other)).toEqual([]);
  });
});

describe('A3 and A4: figures, and what became of somebody', () => {
  it('the figures of a website are those of its company, also under the same id', async () => {
    const at = new Date();
    const day = at.toISOString().slice(0, 10);
    const { id } = await addVisitor(other.t, other.siteId);
    const db = getTenantDb(other.t.tenantId);
    await insertBeacon(db, [beaconOf(other, id)]);
    await foldAll(other.t);
    const asked = { siteId: site.siteId, from: day, to: day };
    const [mine, theirs] = [
      await siteFigures(getTenantDb(site.t.tenantId), asked, at),
      await siteFigures(db, asked, at),
    ];
    expect([mine.totals.visits, theirs.totals.visits]).toEqual([0, 1]);
    // One visit is somebody: nothing but the two numbers.
    expect(theirs).toMatchObject({ tooFew: true, told: null, pages: [] });
    expect(theirs.totals).toMatchObject({ arrivals: [], outcomes: [] });
  });

  it("a signup ties no visitor of another website or company, and writes in the caller's alone", async () => {
    const own = await addVisitor(site.t, site.siteId);
    const sisters = await addVisitor(sister.t, sister.siteId);
    const theirs = await addVisitor(other.t, other.siteId);
    await addVisit(other.t, other.siteId, theirs.id, '2026-12-31T10:00:00Z', null);
    for (const [visitorId, named] of [
      [own.id, own.id],
      [sisters.id, null],
      [theirs.id, null],
      [newId(), null],
    ] as const) {
      const step = stepOf({ siteId: site.siteId, visitorId });
      await inChange(site.t, (tx) => recordSiteStep(tx, step));
      const [row] = await stepsIn(site.t, step.subjectId);
      expect([row?.visitor_id, row?.visit_id]).toEqual([named, null]);
      expect(await stepsIn(other.t, step.subjectId)).toEqual([]);
    }
    const foreign = stepOf({ siteId: sister.siteId });
    await expect(inChange(other.t, (tx) => recordSiteStep(tx, foreign))).rejects.toThrow(TypeError);
    expect(await stepsIn(other.t)).toEqual([]);
  });
});

describe('B1: before the yes, where the law asks', () => {
  it('looking, by prefetch, robot or an old page, leaves no cookie and no row', async () => {
    const before = await all(site);
    const browser = new Browser(stand, site);
    const LOOKS = [
      {},
      { purpose: 'prefetch', 'sec-purpose': 'prefetch;prerender' },
      { 'user-agent': 'Googlebot/2.1' },
      { cookie: `${ANSWER_COOKIE}=1.20270102.all.yes` },
    ];
    for (const headers of LOOKS) {
      for (const path of ['/', '/_s/c', '/_s/c?said=saved', '/_s/where']) {
        const got = await browser.get(path, headers);
        expect([path, got.status, got.headers.has('set-cookie')]).toEqual([path, 200, false]);
      }
    }
    expect(await all(site)).toEqual(before);
  });

  it('a page view without a visitor is nothing, whatever the readable cookie claims', async () => {
    const before = await beaconsOf(site);
    const app = visitsApp();
    for (const cookie of ['', `${ANSWER_COOKIE}=1.20270102.all.yes`, `${VISITOR_COOKIE}=x`]) {
      const got = await view(app, site, null, { headers: { cookie } });
      expect([got.status, got.headers.has('set-cookie')]).toEqual([204, false]);
    }
    expect(await beaconsOf(site)).toEqual(before);
  });

  it('a yes that is sent again by somebody else makes nobody new, and no second visitor', async () => {
    const browser = new Browser(stand, site);
    const request = browser.request(YES);
    browser.see(await browser.deliver(request));
    const after = await visitorsAt(site);
    // The very same request later: the ticket was used, and the door asks.
    const again = await browser.deliver(request);
    expect(again.headers.get('x-door')).toBe('confirm');
    expect(again.headers.has('set-cookie')).toBe(false);
    // And after the no.
    expect(await told(await browser.send(NO))).toEqual([200, { do: 'quiet' }]);
    await browser.deliver(request);
    const left = after.filter((v) => v.token_hash !== tokenHash(browser.token ?? ''));
    expect((await visitorsAt(site)).length).toBe(left.length - 1);
  });
});

describe('B2: after the no', () => {
  it('the id, the cookie and the address are in no table of ours and in no line of a log', async () => {
    const lines: unknown[] = [];
    for (const name of ['log', 'info', 'warn', 'error'] as const) {
      vi.spyOn(console, name).mockImplementation((...args) => void lines.push(args));
    }
    // A company where nobody else has the same landing address.
    const alone = await newCompany();
    const { id, token } = await busyVisitor(alone);
    await foldAll(alone.t);
    const browser = holding(token, alone);
    expect(await told(await browser.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect(await leftOf(alone, id)).toEqual(NOTHING);
    const secrets = [id, token, tokenHash(token), 'Click987', browser.nature.ip];
    for (const secret of secrets.slice(1)) expect(await placesOf(alone, secret)).toEqual([]);
    // Beside the tables of the company: every other schema, the queue's (pgboss) among them.
    for (const target of new Set(['platform', alone.t.target])) {
      const found = await withConn('migrator', target, async (c) => {
        const columns = await c.query<{ name: string; col: string }>(
          `select format('%I.%I', n.nspname, c.relname) as name, quote_ident(a.attname) as col
             from pg_class c join pg_namespace n on n.oid = c.relnamespace
             join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
             join pg_type y on y.oid = a.atttypid
            where c.relkind = 'r' and n.nspname !~ '^(pg_|information_schema|tenant)'
              and ltrim(y.typname, '_') in ('uuid', 'text', 'varchar', 'json', 'jsonb')`,
        );
        expect(columns.length).toBeGreaterThan(50);
        const hits: string[] = [];
        for (const { name, col } of columns) {
          const rows = await c.query(
            `select 1 as hit from ${name}
              where exists (select from unnest($1::text[]) s where strpos(${col}::text, s) > 0) limit 1`,
            [secrets],
          );
          if (rows.length > 0) hits.push(`${name}.${col}`);
        }
        return hits;
      });
      expect(found, String(target)).toEqual([]);
    }
    const said = JSON.stringify(lines);
    for (const secret of secrets) expect(said).not.toContain(secret);
  });

  it('"only statistics" from a page that may no longer be shown ends advertising', async () => {
    const draft = await putVersion(
      site.t,
      site.siteId,
      { ...example('craftsman'), name: 'Draft' },
      { number: 7, yes: false },
    );
    const place = { versionId: draft.versionId };
    const { id, token } = await busyVisitor(site);
    ran.length = 0;
    const browser = holding(token);
    expect(await told(await browser.send(STATS, { place }))).toEqual([200, { do: 'track' }]);
    const [row] = (await visitorsAt(site)).filter((v) => v.id === id);
    expect([row?.marketing, row?.landing]).toEqual([false, '/offer?utm_source=paper']);
    expect((await beaconsOf(site, id)).map(({ source }) => source?.from)).toEqual([
      '/offer?utm_source=paper',
    ]);
    // What runs with a yes is not told of a page nobody checked.
    expect(ran).toEqual([]);
    // Nothing is left to take back, and a yes still belongs to a page visitors may see.
    const before = await all(site);
    for (const fields of [STATS, YES]) {
      const refused = await holding(token).send(fields, { place });
      expect(await told(refused)).toEqual([400, { code: 'bad_request' }]);
    }
    const nobody = new Browser(stand, site);
    expect((await nobody.send(STATS, { place })).status).toBe(400);
    // Another tab ended it between the look and the change: the answer is what holds, nothing is added.
    const input = {
      site: refOf(site),
      ticket: newTicket(site),
      visitor: { id },
      what: 'stats' as const,
      basis: 'yes' as const,
      scripted: true,
      mayAdd: false,
      unplaced: true as const,
      language: 'en',
      fresh: false,
      from: null,
      ref: null,
      country: null,
      now: new Date(),
    };
    expect(await giveAnswer(getTenantDb(site.t.tenantId), input)).toMatchObject({
      state: 'given',
      answer: { what: 'stats' },
      token: null,
    });
    expect(await all(site)).toEqual(before);
    expect(await told(await holding(token).send(NO, { place }))).toEqual([200, { do: 'quiet' }]);
    expect(await leftOf(site, id)).toEqual(NOTHING);
  });

  it('above the number of refusals, the yes held up before the no tracks nobody', async () => {
    const counts = countsInMemory();
    const mine = newStand({ count: counts.count });
    const browser = new Browser(mine, site);
    const ticket = browser.ticket('consent');
    const yes = browser.request(YES, { ticket });
    counts.rows.set(`consent-no:${site.t.tenantId}:${site.siteId}`, REFUSALS.max);
    const before = await all(site);
    expect(await told(await browser.send(NO, { ticket }))).toEqual([200, { do: 'quiet' }]);
    // Nothing of the no was written, so the log of commands does not know the ticket; the door does.
    expect(await all(site)).toEqual(before);
    const late = await browser.deliver(yes);
    expect([late.headers.get('x-door'), late.headers.has('set-cookie')]).toEqual([
      'confirm',
      false,
    ]);
    expect(await all(site)).toEqual(before);
    expect([browser.token, browser.answer?.endsWith('.none.no')]).toEqual([undefined, true]);
  });

  it('a page view of a company that closed is gone within the 25 hours all the same', async () => {
    resetJobs();
    registerServerJobs();
    const clean = registeredSchedules().find((s) => s.name === 'sites.visits-clean');
    expect(clean?.job.account).toBe('settles');
    const closing = await newCompany();
    const { id } = await addVisitor(closing.t, closing.siteId);
    const db = getTenantDb(closing.t.tenantId);
    const old = { ...beaconOf(closing, id), at: new Date(Date.now() - 23 * HOUR) };
    await insertBeacon(db, [old, beaconOf(closing, id)]);
    await inChange(closing.t, (tx) =>
      writeEvent(tx, { topic: 'job.sites.visits-clean', payload: {} }),
    );
    await setTenantStatus(closing.t.tenantId, 'closed');
    const done = await runJobsUntilIdle({ tenantIds: [closing.t.tenantId] });
    expect(done.filter((r) => r.job === 'sites.visits-clean').map((r) => r.outcome)).toEqual([
      'done',
    ]);
    expect(await beaconsOf(closing, id)).toHaveLength(1);
    expect(await tenantsWithRows('any')('db', [closing.t.tenantId])).toEqual([closing.t.tenantId]);
  });

  it('the schedule itself reaches the closed company, with the cleaning and not with the fold', async () => {
    resetJobs();
    registerServerJobs();
    const closing = await newCompany();
    const { id } = await addVisitor(closing.t, closing.siteId);
    await insertBeacon(getTenantDb(closing.t.tenantId), [beaconOf(closing, id)]);
    await setTenantStatus(closing.t.tenantId, 'closed');
    // The real jobs with their real questions, under names of this case: the rows are everybody's.
    const prefix = `attack.${newId().replaceAll('-', '').slice(-12)}`;
    const names = ['sites.visits', 'sites.visits-clean'].map((of) => {
      const real = registeredSchedules().find((one) => one.name === of);
      if (real === undefined) throw new Error(`no schedule ${of}`);
      const name = `${prefix}.${of.slice('sites.'.length)}`;
      defineSchedule({ ...real, name });
      return name;
    });
    const scratch = await scratchQueue({ retryDelay: 0 });
    try {
      const options = { tenantIds: [closing.t.tenantId], scheduleNames: names };
      await syncSchedules(scratch.queue, options);
      expect(await runSchedules(scratch.queue, options)).toMatchObject({ claimed: 2, sent: 1 });
      const sent = await scratch.queue.fetch('bulk', { batchSize: 10 });
      expect(sent.map(({ data }) => data)).toMatchObject([
        { job: 'sites.visits-clean', tenantId: closing.t.tenantId },
      ]);
    } finally {
      await withConn('dispatch', 'tenant', (c) =>
        c.query('delete from jobs.schedules where name like $1', [`${prefix}.%`]),
      );
      await scratch.drop();
      resetJobs();
    }
  });
});

describe('B3: the country', () => {
  it('from Sweden nothing but a yes by hand tracks, and the field `signal` makes no yes', async () => {
    const before = await visitorsAt(site);
    const tries: [Record<string, string>, number, object][] = [
      [{ ...NO, signal: '1' }, 200, { do: 'quiet' }],
      [{ what: 'chosen', signal: '1' }, 200, { do: 'quiet' }],
      [{ what: 'chosen', ads: '1', signal: '1' }, 200, { do: 'quiet' }],
      [{ signal: '1' }, 400, { code: 'bad_request' }],
      [{ what: 'yes', signal: '1' }, 400, { code: 'bad_request' }],
      [{ ...UNASKED, signal: '1' }, 409, { do: 'ask' }],
    ];
    for (const [fields, status, answer] of tries) {
      const browser = new Browser(stand, site);
      expect(await told(await browser.send(fields)), JSON.stringify(fields)).toEqual([
        status,
        answer,
      ]);
      expect(browser.token).toBeUndefined();
    }
    expect(await visitorsAt(site)).toEqual(before);
    // Where nobody is asked, the header of the signal is a no, whatever the field says.
    const free = new Browser(stand, site, { country: 'US', signal: true });
    expect(await told(await free.send({ ...UNASKED, signal: '1' }))).toEqual([
      200,
      { do: 'quiet' },
    ]);
    expect(await visitorsAt(site)).toEqual(before);
  });

  it('a forged header changes what its sender is told, and nobody else', async () => {
    const where = async (country: string, headers = {}, host = site.host) =>
      (await new Browser(stand, site, { country, host }).get('/_s/where', headers)).json();
    for (let round = 0; round < 2; round += 1) {
      expect(await where('US')).toEqual({ do: 'track' });
      expect(await where('SE')).toEqual({ do: 'ask' });
    }
    expect(await where('US, SE')).toEqual({ do: 'ask' });
    expect(await where('US', { 'cf-ray': 'x' })).toEqual({ do: 'ask' });
    // Another page cannot add the header to a visitor's request: its question is never answered.
    const asked = await stand.app.fetch(
      new Request(`https://${site.host}/_s/c`, {
        method: 'OPTIONS',
        headers: {
          origin: 'https://evil.example.test',
          'access-control-request-method': 'POST',
          'access-control-request-headers': 'x-vercel-ip-country',
        },
      }),
    );
    expect(asked.headers.has('access-control-allow-origin')).toBe(false);
    expect(asked.headers.has('access-control-allow-headers')).toBe(false);
  });

  it('somebody tracked as "not asked" who comes from Sweden is told of nowhere', async () => {
    const { id, token } = await addVisitor(site.t, site.siteId, { basis: 'not_asked' });
    const got = await view(visitsApp(), site, token, { headers: { 'x-vercel-ip-country': 'SE' } });
    expect(await got.json()).toEqual({ do: 'ask' });
    expect(await beaconsOf(site, id)).toEqual([]);
  });
});

describe('B4: what a stranger can make us do', () => {
  it('a made-up referrer costs the platform database nothing', async () => {
    const own = ownName();
    await nameSite(site.t.tenantId, site.siteId, own, 'custom');
    let asked = 0;
    const clock = { now: Date.now() };
    const isOwn = ownNames({
      now: () => clock.now,
      read: async () => {
        asked += 1;
        return new Set([own]);
      },
    });
    const names = Array.from({ length: 500 }, (_, i) => `n${i}.example.test`);
    expect(await Promise.all(names.map((name) => isOwn(refOf(site), name)))).not.toContain(true);
    expect([await isOwn(refOf(site), own), asked]).toEqual([true, 1]);
    // Another website has names of its own, and after 30 s they are read again.
    await isOwn(refOf(sister), own);
    clock.now += 30_000;
    await isOwn(refOf(site), own);
    expect(asked).toBe(3);

    // By the rows: a name of this website is none, one of its sister and a pending one are referrers.
    const pending = ownName();
    await nameSite(site.t.tenantId, site.siteId, pending, 'custom', 'pending');
    const real = ownNames();
    const is = (name: string) => real(refOf(site), name);
    expect([await is(own), await is(site.host)]).toEqual([true, true]);
    expect([await is(pending), await is(sister.host), await is(other.host)]).toEqual([
      false,
      false,
      false,
    ]);
    // A question that fails is not kept as an answer.
    let fails = true;
    const shaky = ownNames({
      read: async () => {
        if (fails) throw new Error('away');
        return new Set([own]);
      },
    });
    await expect(shaky(refOf(site), own)).rejects.toThrow('away');
    fails = false;
    expect(await shaky(refOf(site), own)).toBe(true);
  });

  it('one network has a number of changed answers, and another one still has its own', async () => {
    const counts = countsInMemory();
    const deps = { count: counts.count };
    const change = (ip: string | null, visitorId = newId()) =>
      roomForChange(refOf(site), visitorId, ip, deps);
    expect(await change('2001:db8:7:1::1')).toBe(true);
    const key = `consent-change-block:${site.t.tenantId}:2001:db8:7::/48`;
    expect(counts.rows.get(key)).toBe(1);
    counts.rows.set(key, NETWORK_CHANGES.max - 1);
    // From any address of the /48, each time as another visitor.
    expect([await change('2001:db8:7:2::1'), await change('2001:db8:7:ffff::1')]).toEqual([
      true,
      false,
    ]);
    for (const ip of ['2001:db8:8::1', '198.51.100.7', null]) expect(await change(ip)).toBe(true);
    // One visitor from many addresses: 20, and the network is not charged for the others.
    const one = newId();
    const given: boolean[] = [];
    for (let i = 0; i <= CHANGES.max; i += 1) given.push(await change(`2001:db8:9:${i}::1`, one));
    expect(given.filter(Boolean)).toHaveLength(CHANGES.max);
    expect(counts.rows.get(`consent-change-block:${site.t.tenantId}:2001:db8:9::/48`)).toBe(
      CHANGES.max,
    );
    expect(NETWORK_CHANGES.max).toBeLessThanOrEqual(NEW_VISITORS.block.max);
    // And above it a withdrawal still goes through.
    const { id, token } = await addVisitor(site.t, site.siteId);
    const mine = newStand({ count: counts.count });
    counts.rows.set(key, NETWORK_CHANGES.max);
    const browser = new Browser(mine, site, { ip: '2001:db8:7:3::1' });
    browser.cookies.set(VISITOR_COOKIE, token);
    expect(await told(await browser.send(YES))).toEqual([200, { do: 'quiet' }]);
    expect(await told(await browser.send(NO))).toEqual([200, { do: 'quiet' }]);
    expect((await visitorsAt(site)).some((row) => row.id === id)).toBe(false);
  });

  it('answers use up no trust of a form: no counter of the door is shared', async () => {
    const counts = countsInMemory();
    const mine = newStand({ count: counts.count });
    for (const fields of [YES, NO, UNASKED]) {
      await new Browser(mine, site, { country: 'US', ip: '203.0.113.5' }).send(fields);
    }
    const doors = [...counts.rows.keys()].filter((name) => name.startsWith('door:'));
    expect(doors.length).toBeGreaterThan(0);
    expect(doors.filter((name) => !/^door:(consent|consent-back|unasked):/.test(name))).toEqual([]);
  });

  it('a network that is refused page views takes none of the website from somebody else', async () => {
    const wrote: string[] = [];
    const app = visitsApp({
      now: () => 1_000_000,
      standing: async (request) => ({
        state: 'known',
        basis: 'yes',
        visitor: {
          id: request.headers.get('x-visitor') ?? '',
          marketing: false,
          landingUrl: null,
        },
      }),
      insert: async (_db, [row]) => {
        wrote.push(row?.visitorId ?? '');
        return 1;
      },
    });
    for (let i = 0; i < 3_200; i += 1) {
      // Each time another visitor and another /64 of one /48.
      const headers = {
        'x-visitor': `flood-${i}`,
        'x-forwarded-for': `2001:db8:7:${i.toString(16)}::1`,
      };
      await view(app, site, null, { headers });
    }
    expect(wrote).toHaveLength(1_000);
    await view(app, site, null, { headers: { 'x-visitor': 'somebody' } });
    expect(wrote.at(-1)).toBe('somebody');
  });
});

describe('B5: what a person reads', () => {
  it('who was tracked unasked and now comes from Sweden does not read that nothing is kept', async () => {
    const { token } = await addVisitor(site.t, site.siteId, { basis: 'not_asked' });
    const page = async (browser: Browser) => (await browser.get('/_s/c')).text();
    const here = await page(holding(token));
    expect(here).toContain('You were not asked');
    expect(here).not.toContain('your visits are not kept');
    const nobody = await page(new Browser(stand, site));
    expect(nobody).toContain('You have not answered yet, so your visits are not kept');
  });

  it('the cookies last as long as the text says, and have the names it says', async () => {
    const text = JSON.parse(
      readFileSync(
        fileURLToPath(new URL('../../../../site/locales/en.json', import.meta.url)),
        'utf8',
      ),
    )['legal.visits.cookies'] as string;
    const DAY = 86_400;
    const lasts = (response: Response) =>
      Object.fromEntries(
        response.headers.getSetCookie().map((line) => {
          const age = /; Max-Age=(\d+)/.exec(line)?.[1];
          return [line.split('=')[0], Number(age) / DAY];
        }),
      );
    const browser = new Browser(stand, site);
    expect(lasts(await browser.send(YES))).toEqual({ [ANSWER_COOKIE]: 365, [VISITOR_COOKIE]: 365 });
    expect(lasts(await browser.send(NO))).toEqual({ [ANSWER_COOKIE]: 400, [VISITOR_COOKIE]: 0 });
    for (const word of [ANSWER_COOKIE, VISITOR_COOKIE, '365 days', '400 days']) {
      expect(text).toContain(word);
    }
    // No other cookie is set by the routes of this track.
    expect(consentRoutes().map(({ method, path }) => `${method} ${path}`)).toEqual([
      'GET /_s/c',
      'POST /_s/c',
      'GET /_s/where',
    ]);
  });
});
