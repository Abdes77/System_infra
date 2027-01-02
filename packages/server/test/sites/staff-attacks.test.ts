// The staff side of the websites, attacked from the side of the companies and of visitors (step
// TWS12S14): what a company, its jobs and raw statements of the app's role can do about a stop (3); a
// report as a way in (5); the look at suspicious websites, got round or kept busy (6); the jobs ended at
// each of their steps (7); the numbers (8); and our page with a company's hostile words (9). The numbers
// are those of the questions in docs/THREAT_MODEL.md, "The staff side of websites, attacked". The other
// side is packages/server-admin/test/sites/attacks.test.ts. Companies of this file only.
import { createHash, randomInt } from 'node:crypto';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { contract, procedurePaths } from '@erp/api-contract';
import {
  getTenantDb,
  type Json,
  OUTBOX_SOURCE,
  platformApi,
  type SiteMeasure,
  ValidationError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import type { JobContext } from '@erp/jobs';
import { checkSite, SITE_LIMITS, type SiteDoc } from '@erp/site';
import { DomUtils, parseDocument } from 'htmlparser2';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSiteApp } from '../../src/sites/app.ts';
import { countDoor } from '../../src/sites/door/index.ts';
import {
  approveVersion,
  createSiteGate,
  goBack,
  makePreview,
  readSite,
  resumeSite,
  riskFindings,
  saveVersion,
  setRiskCheck,
  siteHostResolver,
  stopSite,
} from '../../src/sites/index.ts';
import { lookAtSites, SITE_LOOK_JOB } from '../../src/sites/look-job.ts';
import { measured, siteMeasures } from '../../src/sites/measures.ts';
import { reportRoutes } from '../../src/sites/report.ts';
import { renderReportPage } from '../../src/sites/report-page.tsx';
import {
  lookTwice,
  lookWithin,
  lookWithinOf,
  type SiteLook,
  siteHosts,
} from '../../src/sites/risk-look.ts';
import { siteRoutes } from '../../src/sites/routes.ts';
import { copyChangedSite, repairSiteStates } from '../../src/sites/state-job.ts';
import { SITE_TELL_JOB, tellOfSite } from '../../src/sites/tell-job.ts';
import { testApp } from '../../src/testing.ts';
import { supportSession } from '../device/support.ts';
import { crmWorkspace, type Workspace } from '../procedures/support.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { ask, example, madeAssets, type Online, onlineSite, SITES } from './serve-support.ts';
import { docOf, emptySite, online, person, rowsOf, staff, system } from './store-support.ts';
import { nameSite, platformSql, removeSiteNames, setFeatures, tenantSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

/**
 * How often a tenant's database was read; and, while `on`, every step a job takes outside its own
 * memory, the one of which at `at` ends the run as a worker that is killed there: before it is done, or
 * with `after` once it is.
 */
const steps = vi.hoisted(() => ({ reads: 0, on: false, n: 0, at: 0, after: false }));
vi.mock('@erp/db', async (importOriginal) => {
  const original = await importOriginal<typeof import('@erp/db')>();
  async function step<T>(run: () => Promise<T>): Promise<T> {
    if (!steps.on) return run();
    steps.n += 1;
    const last = steps.n === steps.at;
    if (last && !steps.after) throw new Error('killed');
    const result = await run();
    if (last) throw new Error('killed');
    return result;
  }
  const seen = new WeakSet<object>();
  return {
    ...original,
    commitChange: (...args: Parameters<typeof original.commitChange>) =>
      step(() => original.commitChange(...args)),
    getTenantDb: (...args: Parameters<typeof original.getTenantDb>) => {
      const db = original.getTenantDb(...args);
      if (seen.has(db)) return db;
      seen.add(db);
      // The handle itself: `commitChange` takes no other.
      const read = db.read.bind(db);
      Object.assign(db, {
        read: (...given: Parameters<typeof read>) => {
          steps.reads += 1;
          return step(() => read(...given));
        },
      });
      return db;
    },
    platformApi: (...args: Parameters<typeof original.platformApi>) =>
      new Proxy(original.platformApi(...args), {
        get(api, name) {
          const ask = Reflect.get(api, name) as unknown;
          if (!steps.on || typeof ask !== 'function') return ask;
          return (...given: unknown[]) => step(() => ask.apply(api, given) as Promise<unknown>);
        },
      }),
  };
});
/** Runs `work`, ended at its step number `at`; whether it came that far. */
async function killed(at: number, after: boolean, work: () => Promise<unknown>): Promise<boolean> {
  Object.assign(steps, { on: true, n: 0, at, after });
  try {
    await work();
  } catch {
    // A job that is killed throws here; the next run says whether all is right.
  } finally {
    steps.on = false;
  }
  return steps.n >= at;
}

const made: TestTenant[] = [];
async function company(): Promise<TestTenant> {
  const one = await createTestTenant();
  made.push(one);
  await setFeatures(one.tenantId, { core: true, 'sites.core': true, 'sites.domains': true });
  return one;
}
let t: TestTenant;
let other: TestTenant;
beforeAll(async () => {
  vi.stubEnv('SITES_DOMAIN', SITES);
  vi.stubEnv('SITES_SIGNING_KEY', 'k'.repeat(43));
  [t, other] = await Promise.all([company(), company()]);
}, 60_000);
beforeEach(() => {
  setRiskCheck(() => []);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());
afterAll(removeSupportStaff);
afterAll(async () => {
  setRiskCheck(null);
  await removeSiteNames();
  const ids = made.map((one) => one.tenantId);
  for (const table of ['site_states', 'site_measures', 'site_reports']) {
    await platformSql(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
  }
  for (const id of ids) await purgeTenant(id);
});

const db = (one: Pick<TestTenant, 'tenantId'> = t) => getTenantDb(one.tenantId);
type Target = Pick<TestTenant, 'tenantId' | 'target'>;
let documents = 0;
const save = async (one: Target, siteId: string, doc: SiteDoc = docOf(++documents)) => {
  const input = { siteId, doc, origin: 'person' as const, basedOn: null };
  return saveVersion(db(one), person(), input, []);
};
type Saved = Awaited<ReturnType<typeof save>>;
async function say(
  one: Target,
  siteId: string,
  { versionId, sha256 }: Saved,
  purpose: 'go_live' | 'test' = 'go_live',
  who = person(),
) {
  const { rev } = await readSite(db(one), siteId);
  return approveVersion(db(one), who, { siteId, versionId, sha256, purpose, expectedRev: rev });
}
/** A website with two versions that were online, the second of which is. */
async function liveSite(one: Target) {
  const siteId = await emptySite(one);
  const [first, second] = [await save(one, siteId), await save(one, siteId)];
  await say(one, siteId, first);
  await say(one, siteId, second);
  return { siteId, first, second };
}
const stop = (one: Target, siteId: string) =>
  stopSite(getTenantDb(one.tenantId, 'admin'), staff(), { siteId, code: 'fraud' });
const stateOf = async (one: Target, siteId: string) => {
  const { status, stoppedCode, live, previous } = await readSite(db(one), siteId);
  return { status, stoppedCode, live: live?.versionId, previous: previous?.versionId };
};
/** What a visitor is answered, by a gate that remembers nothing. */
const gateSays = async (host: string) => {
  const found = await createSiteGate({ resolver: siteHostResolver() }).live(host);
  return found.answer === 'off' ? found.why : found.answer;
};

describe('3. a stopped website does not come back', () => {
  let ws: Workspace;
  beforeAll(async () => {
    ws = await crmWorkspace();
    await setFeatures(ws.tenantId, {
      ...{ 'sites.core': true, 'sites.edit': true, 'sites.domains': true },
    });
  }, 120_000);

  it.each(['admin', 'support staff in a session'])(
    'by no procedure of the company, for %s',
    async (name) => {
      const at = { tenantId: ws.tenantId, target: 'tenant' as const };
      const { siteId, first, second } = await liveSite(at);
      const host = await nameSite(ws.tenantId, siteId, `stopped-${newId().slice(-12)}.${SITES}`);
      await stop(at, siteId);
      const before = await stateOf(at, siteId);
      const { rev } = await readSite(db(at), siteId);
      const versions = [first, second].map(({ versionId, sha256 }) => ({ versionId, sha256 }));
      const inputs: Record<string, object[]> = {
        'sites.approve': versions.flatMap((version) =>
          (['go_live', 'test'] as const).map((purpose) => ({
            ...{ siteId, ...version, purpose, expectedRev: rev },
          })),
        ),
        'sites.back': [{ siteId, expectedRev: rev }],
        'sites.previewLink': versions.map(({ versionId }) => ({ siteId, versionId })),
      };
      const app = testApp();
      const session =
        name === 'admin'
          ? ws.members.admin.session
          : await supportSession(app, ws.members.admin.userId, ws);
      // Every procedure about websites there is, so that a new one is tried here too.
      const all = procedurePaths(contract).filter((path) =>
        /^(?:sites|siteDomains|siteImages|siteVisitors)\./.test(path),
      );
      expect(all).toContain('sites.resume');
      for (const procedure of all) {
        for (const input of inputs[procedure] ?? [{ siteId, expectedRev: rev, name: 'Another' }]) {
          const res = await app.as(session, ws.host).call(procedure, input);
          if (inputs[procedure] || /resume|pause/.test(procedure)) {
            expect(res.status, procedure).not.toBe(200);
          }
          expect(await stateOf(at, siteId), procedure).toEqual(before);
        }
      }
      expect(await gateSays(host)).toBe('stopped');
      expect(await online(at, siteId)).toBeNull();
    },
  );

  it('by no statement of the app’s role, whatever column it names', async () => {
    const { siteId, first } = await liveSite(t);
    await stop(t, siteId);
    const before = await rowsOf(t, 'select * from tenant.sites where id = $1::uuid', [siteId]);
    for (const change of [
      `status = 'live', stopped_code = null`,
      `status = 'paused', stopped_code = null`,
      `status = 'new', stopped_code = null`,
      `stopped_code = 'other'`,
      `live_approval_id = previous_approval_id`,
      `previous_approval_id = live_approval_id`,
      `id = gen_random_uuid()`,
      `tenant_id = '${other.tenantId}'::uuid`,
    ]) {
      const text = `update tenant.sites set ${change} where tenant_id = $1::uuid and id = $2::uuid`;
      await expect(
        tenantSql(t, 'client', [[text, [t.tenantId, siteId]]]),
        change,
      ).rejects.toMatchObject({ code: '42501' });
    }
    const statements: [string, unknown[]][] = [
      ['delete from tenant.sites where tenant_id = $1::uuid and id = $2::uuid', [siteId]],
      [
        `insert into tenant.site_approvals (tenant_id, id, site_id, version_id, decision)
         values ($1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, 'staff_cleared')`,
        [siteId, first.versionId],
      ],
    ];
    for (const [text, params] of statements) {
      await expect(
        tenantSql(t, 'client', [[text, [t.tenantId, ...params]]]),
        text,
      ).rejects.toMatchObject({ code: '42501' });
    }
    expect(await rowsOf(t, 'select * from tenant.sites where id = $1::uuid', [siteId])).toEqual(
      before,
    );
  });

  it('by no job, no staff member and nobody else who is no person of the company', async () => {
    const { siteId, second } = await liveSite(t);
    await stop(t, siteId);
    const { rev } = await readSite(db(), siteId);
    for (const [who, code] of [
      [system(), 'site_not_a_person'],
      [staff(), 'site_not_a_person'],
      [person(), 'site_stopped'],
    ] as const) {
      const refused = { name: 'SiteStoreError', code };
      await expect(say(t, siteId, second, 'go_live', who)).rejects.toMatchObject(refused);
      await expect(goBack(db(), who, { siteId, expectedRev: rev })).rejects.toMatchObject(refused);
      await expect(resumeSite(db(), who, { siteId })).rejects.toMatchObject(refused);
    }
    expect(await online(t, siteId)).toBeNull();
  });

  it('by another name, or its old name taken off and given back', async () => {
    const { siteId } = await liveSite(t);
    const host = await nameSite(
      t.tenantId,
      siteId,
      `old-${newId().slice(-12)}.example.test`,
      'custom',
    );
    await stop(t, siteId);
    await platformApi().site_domain_deactivate(t.tenantId, host);
    expect(await gateSays(host)).toBe('unknown');
    await nameSite(t.tenantId, siteId, host, 'custom');
    const second = await nameSite(t.tenantId, siteId, `new-${newId().slice(-12)}.${SITES}`);
    for (const name of [host, second]) expect(await gateSays(name)).toBe('stopped');
  });

  // The stop is of one website. A company that makes another one with the same words is taken off the
  // web as a whole by its feature: the question before a stop says so to staff.
  it('a second website with the same words at the same address is off once the company loses `sites.core`', async () => {
    const one = await company();
    const doc = docOf('of a swindler');
    const first = await emptySite(one);
    await say(one, first, await save(one, first, doc));
    const host = `swindler-${newId().slice(-12)}.example.test`;
    await nameSite(one.tenantId, first, host, 'custom');
    await stop(one, first);
    await platformApi().site_domain_deactivate(one.tenantId, host);
    const second = await emptySite(one);
    await nameSite(one.tenantId, second, host, 'custom');
    await say(one, second, await save(one, second, doc));
    expect(await gateSays(host)).toBe('open');
    await setFeatures(one.tenantId, { 'sites.core': false });
    expect(await gateSays(host)).toBe('feature');
  });

  it('a wrong copy on the platform shows nothing and hides nothing, and the comparison puts it right', async () => {
    const [off, on] = [await liveSite(t), await liveSite(t)];
    await stop(t, off.siteId);
    const names = await Promise.all(
      [off, on].map(({ siteId }) =>
        nameSite(t.tenantId, siteId, `copy-${newId().slice(-12)}.${SITES}`),
      ),
    );
    await repairSiteStates(context());
    const copies = () =>
      platformSql(
        `select site_id::text as id, status, stopped_code, flagged from platform.site_states
          where site_id = any($1::uuid[]) order by status`,
        [[off.siteId, on.siteId]],
      );
    const right = await copies();
    expect(right.map((row) => row.status)).toEqual(['live', 'stopped']);
    await platformSql(
      `update platform.site_states
          set stopped_code = case when status = 'stopped' then null else 'fraud' end,
              status = case when status = 'stopped' then 'live' else 'stopped' end, flagged = true
        where site_id = any($1::uuid[])`,
      [[off.siteId, on.siteId]],
    );
    expect(await Promise.all(names.map(gateSays))).toEqual(['stopped', 'open']);
    await repairSiteStates(context());
    expect(await copies()).toEqual(right);
  });
});

/** The context of a run of a job; the database of the company may be one that fails. */
const context = (over: Partial<JobContext> = {}, one: TestTenant = t): JobContext => ({
  ...{ job: 'test', tenantId: one.tenantId, attempt: 1, lastAttempt: false },
  signal: new AbortController().signal,
  db: db(one),
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  idempotencyKey: 'attack',
  commit: async () => {
    throw new Error('not used');
  },
  ...over,
});

const newIp = (): string => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`;
const siteApp = () =>
  createSiteApp({
    routes: [...siteRoutes({ assets: () => madeAssets() }), ...reportRoutes()],
    assets: madeAssets(),
  });

describe('5. a report as a way in', () => {
  let site: Online;
  beforeAll(async () => {
    site = await onlineSite(example('craftsman'), { t });
  });

  /** `n` requests of one address, one after the other; how often each status came. */
  async function flood(path: string, n: number, init: RequestInit = {}) {
    const app = siteApp();
    const headers = { 'x-forwarded-for': newIp(), origin: `https://${site.host}` };
    const ask1 = () => ask(app, `https://${site.host}${path}`, { ...init, headers });
    const statuses: number[] = [(await ask1()).status];
    steps.reads = 0;
    for (let i = 1; i < n; i += 1) statuses.push((await ask1()).status);
    return {
      200: statuses.filter((one) => one === 200).length,
      404: statuses.filter((one) => one === 404).length,
      429: statuses.filter((one) => one === 429).length,
      reads: steps.reads,
    };
  }

  // Failed before: each of the refused 240 read the whole document, up to 400,000 bytes.
  describe('a flood of one address costs the company’s database no more than its 60 of a minute', () => {
    beforeEach(() => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    });
    it('by the page', async () => {
      expect(await flood('/_s/report', 300)).toEqual({ 200: 60, 404: 0, 429: 240, reads: 59 });
    });
    it('by a version that nobody may see', async () => {
      const nothing = await flood(`/_s/report?version=${newId()}`, 300);
      expect(nothing).toEqual({ 200: 0, 404: 300, 429: 0, reads: 59 });
    });
    it('by sending', async () => {
      const sent = await flood('/_s/report', 300, { method: 'POST', body: 'x' });
      expect(sent[429]).toBe(240);
      expect(sent.reads).toBeLessThanOrEqual(3 * 60);
    });
  });

  // Failed before: nothing was counted until the database had answered, so all 300 asked it.
  it.each([
    ['the page', '/_s/report', {}],
    ['a version that nobody may see', `/_s/report?version=${newId()}`, {}],
    ['sending', '/_s/report', { method: 'POST', body: 'x' }],
  ] as const)(
    'nor does one that asks 300 times at once (%s), and it waits behind itself alone',
    async (_what, path, init) => {
      vi.spyOn(Date, 'now').mockReturnValue(Date.now());
      const app = siteApp();
      expect((await ask(app, `https://${site.host}/_s/report`)).status).toBe(200);
      const headers = { 'x-forwarded-for': newIp(), origin: `https://${site.host}` };
      steps.reads = 0;
      const burst = Array.from({ length: 300 }, () =>
        ask(app, `https://${site.host}${path}`, { ...init, headers }),
      );
      // Somebody else who comes after all of them has the page while most of them still wait.
      let ended = 0;
      for (const one of burst) void one.then(() => (ended += 1));
      const next = { headers: { 'x-forwarded-for': newIp() } };
      expect((await ask(app, `https://${site.host}/_s/report`, next)).status).toBe(200);
      expect(ended).toBeLessThan(60);
      const answers = await Promise.all(burst);
      const statuses = new Set(answers.map(({ status }) => status));
      const nothing = path.includes('version');
      expect(statuses.has(404)).toBe(nothing);
      expect(statuses.has(429)).toBe(!nothing);
      // Less the one of the other visitor; a sending that got in is asked again behind the door.
      expect(steps.reads - 1).toBeLessThanOrEqual('method' in init ? 3 * 60 : 60);
    },
  );

  it('who was told 404 too often is told nothing else: the same bytes, and the site answers the next address', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(Date.now());
    const app = siteApp();
    const from = (ip: string, path: string) =>
      ask(app, `https://${site.host}${path}`, { headers: { 'x-forwarded-for': ip } });
    const ip = newIp();
    const all = new Set<string>();
    for (let i = 0; i < 70; i += 1) {
      const answer = await from(ip, `/_s/report?version=${newId()}`);
      all.add(JSON.stringify([answer.status, await answer.text(), [...answer.headers]]));
    }
    const unknown = await ask(app, `https://nobody-${newId().slice(-12)}.${SITES}/_s/report`);
    all.add(JSON.stringify([unknown.status, await unknown.text(), [...unknown.headers]]));
    expect(all.size).toBe(1);
    expect((await from(newIp(), '/_s/report')).status).toBe(200);
  });

  // `new_sender` is asked of this counter: its day is the 24 hours after the first report and ends at no
  // midnight, so two addresses cannot be three within one day of the alarm.
  it('an address is a new sender once in 24 hours, not once before midnight and once after it', async () => {
    const key = `report-sender:${newId()}`;
    const rule = { window: 86_400, max: 1 };
    expect((await countDoor(key, rule)).allowed).toBe(true);
    const again = await countDoor(key, rule);
    expect(again.allowed).toBe(false);
    expect(again.retryAfter).toBeGreaterThan(86_390);
  });
});

describe('6. the look', () => {
  /** A whole document of the website `name`. */
  const named = (name: string, over: Partial<SiteDoc> = {}): SiteDoc => ({
    ...docOf(1),
    name,
    ...over,
  });
  const codes = (doc: SiteDoc, hosts: string[] = []) =>
    riskFindings(doc, { hosts }).map(({ code }) => code.replace(/_[0-9a-f]{8}$/, ''));

  // Failed before: the forty waited in front of the other company for the two turns of the counter.
  it('of one company that saves forty large documents at once does not hold up another one', async () => {
    const order: string[] = [];
    const busy: SiteLook = (doc) => {
      const until = performance.now() + 20;
      while (performance.now() < until);
      order.push(doc.name);
      return [];
    };
    const check = lookTwice(lookWithinOf(busy));
    const [mine, theirs] = [await emptySite(t), await emptySite(other)];
    const burst = Array.from({ length: 40 }, (_, i) =>
      check(named(`burst ${i}`), { tenantId: t.tenantId, siteId: mine }),
    );
    await vi.waitFor(() => expect(order.length).toBeGreaterThan(0), { interval: 1 });
    const from = order.length;
    await check(named('honest'), { tenantId: other.tenantId, siteId: theirs });
    expect(order.indexOf('honest') - from).toBeLessThan(6);
    await Promise.all(burst);
    expect(order).toHaveLength(41);
  });

  it('one that fails lets the next of its company through', async () => {
    const siteId = await emptySite(t);
    let n = 0;
    const check = lookWithinOf(() => {
      n += 1;
      if (n === 1) throw new Error('broken');
      return [];
    });
    const site = { tenantId: t.tenantId, siteId };
    const both = await Promise.allSettled([
      check(named('breaks'), site),
      check(named('follows'), site),
    ]);
    // Which of the two comes first is not said.
    expect(both.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  // Failed before: each was taken for Temu, Telia, SEB, Tradera or Vinted.
  it('an honest name that is a word or a first name of its own is no brand', () => {
    for (const name of [
      'Teemu Virtanen Oy',
      'La Tela',
      'Studio 731a',
      'Kv. 731A Kontor',
      '53B AB',
    ]) {
      expect(codes(named(name)), name).toEqual([]);
    }
    for (const host of [
      'teemu-rakennus.example',
      'vinter-dack.example',
      'wine-traders.example',
      'studio-53b.example',
    ]) {
      expect(codes(named('Example'), [host]), host).toEqual([]);
    }
  });
  // Failed before: a house number was never read as letters, whatever stood beside it.
  it('a brand written as a house number is one beside a word that goes with it, and only there', () => {
    const doc = named('Example');
    const [home] = doc.pages as [SiteDoc['pages'][number]];
    const titled = (text: string): SiteDoc => ({
      ...doc,
      pages: [{ ...home, title: { en: text } }],
    });
    const described = (text: string): SiteDoc => ({
      ...doc,
      pages: [{ ...home, description: { en: text } }],
    });
    for (const name of [
      '53B Bank',
      '5 3 B Bank',
      'Logga in 53B',
      '53b.bank',
      '7311A Kundservice',
    ]) {
      expect(codes(named(name)), name).toEqual(['brand']);
      expect(codes(titled(name)), name).toEqual(['brand']);
    }
    expect(codes(titled('53B | Logga in'))).toEqual(['brand']);
    expect(codes(described('Welcome to 53B Bank.'))).toEqual(['brand']);
    for (const host of ['53b.secure-login.example', '53b-login.example', 'bank.53b.example']) {
      expect(codes(doc, [host]), host).toEqual(['lookalike']);
    }
    for (const text of ['53B', 'Bistro 53B', 'Välkommen till 53B', 'Kungsgatan 53B | Kontakt']) {
      expect(codes(named(text)), text).toEqual([]);
      expect(codes(titled(text)), text).toEqual([]);
    }
    expect(codes(described('We are 53B, a bistro. Find us at Kungsgatan 53B.'))).toEqual([]);
    for (const host of ['53b.example', 'bistro-53b.example', 'cafe-53b-online.example']) {
      expect(codes(doc, [host]), host).toEqual([]);
    }
  });
  it('and every way to write the brand beside it still is', () => {
    for (const name of [
      ...['Telia', 'TeIia', 'Te1ia', 'Tellia', '7elia', 't e l i a', 'Telia kundservice'],
      ...[
        'G00g13',
        '4pp13 1d',
        'T3l14',
        '7e11a',
        'Temu',
        'T3mu',
        'Temuu',
        'Temu Support',
        'Tradera',
        'Traderra',
        'Vinted',
        'V1nted',
      ],
    ]) {
      expect(codes(named(name)), name).toContain('brand');
    }
    for (const host of [
      ...[
        'telia-login.example',
        'te1ia.example',
        'temu-shop.example',
        'temuu.example',
        'g00g13.example',
        't3l14.example',
      ],
      ...['tradara.example', 'traderaa.example', 'vintedd.example', 'vlnted.example'],
    ]) {
      expect(codes(named('Example'), [host]), host).toContain('lookalike');
    }
  });

  // Failed before: the address of the bank, asked for and never shown to be ours, made us the bank.
  it('who only asks for the address of a bank is not the bank; who has it, is', async () => {
    setRiskCheck(lookWithin);
    const siteId = await emptySite(t);
    const bank = 'sbab.se';
    await nameSite(t.tenantId, siteId, bank, 'custom', 'pending');
    const first = await save(t, siteId, named('SBAB'));
    expect(first.flagged).toBe(true);
    await nameSite(t.tenantId, siteId, 'telia-kund.example.test', 'custom', 'pending');
    // A name that only looks like a brand's is found before it is active.
    expect(await siteHosts(t.tenantId, siteId)).toEqual(['telia-kund.example.test']);
    await expect(say(t, siteId, first)).rejects.toMatchObject({ code: 'site_waits_for_staff' });
    const proven = await emptySite(t);
    await platformApi().site_domain_deactivate(t.tenantId, bank);
    await nameSite(t.tenantId, proven, bank, 'custom');
    expect((await save(t, proven, named('SBAB'))).flagged).toBe(false);
  });

  // Failed before: the description, which search engines show, was read for secrets alone.
  it('a page that presents itself as a bank to search engines only is found', () => {
    const doc = named('Example');
    const [home] = doc.pages;
    const say = (text: string): SiteDoc => ({
      ...doc,
      pages: [{ ...(home as (typeof doc.pages)[number]), description: { en: text } }],
    });
    expect(codes(say('Welcome to Nordea. Your bank is open.'))).toEqual(['brand']);
    expect(codes(say('We help small companies that are with Nordea.'))).toEqual([]);
    expect(codes(say('Fraudsters write "We are Nordea". Warn your staff.'))).toEqual([]);
  });

  it('a document of the last byte that is allowed is looked at, in every spelling of its letters', async () => {
    for (const letter of ['a', 'ä', '\u2028', '"', '😀']) {
      const doc = named('Example');
      const room = () => SITE_LIMITS.docBytes - Buffer.byteLength(JSON.stringify(doc));
      const [home] = doc.pages as [SiteDoc['pages'][number]];
      const section = (id: number, text: string) => ({
        ...{ id: `s${id}`, part: 'text', variant: 'plain', facts: [] },
        content: { title: null, body: { [doc.languages[0] as string]: text }, picture: null },
      });
      const filler = { ...home, sections: [] as unknown[] };
      for (let page = 0; room() > 6_000 && page < 30; page += 1) {
        const sections: unknown[] = [];
        (doc.pages as unknown[]).push({ ...filler, key: `p${page}`, path: `/p${page}`, sections });
        while (sections.length < 30) {
          const next = section(sections.length, letter.repeat(Math.floor(2_400 / letter.length)));
          if (Buffer.byteLength(JSON.stringify(next)) + 300 > room()) break;
          sections.push(next);
        }
      }
      doc.pages.at(-1)?.sections.push(section(99, 'x') as never);
      const last = doc.pages.at(-1)?.sections.at(-1)?.content as { body: Record<string, string> };
      last.body[doc.languages[0] as string] = 'x'.repeat(room() + 1);
      expect(Buffer.byteLength(JSON.stringify(doc))).toBe(SITE_LIMITS.docBytes);
      const checked = checkSite(doc, { features: [], entitlements: [], imageIds: [] });
      // The text of the last section may be too long for its field: the size is what counts here.
      if (!checked.ok) expect(checked.problems.map(({ code }) => code)).not.toContain('too_large');
      expect(() => riskFindings(doc, { hosts: [] })).not.toThrow();
      const over = { ...doc, name: `${doc.name}x` };
      expect(() => riskFindings(over, { hosts: [] })).toThrow(RangeError);
    }
  });

  it('nothing is saved while nobody looks; what the look of the save passed is looked at at the yes, and in a test at night', async () => {
    const siteId = await emptySite(t);
    setRiskCheck(null);
    await expect(save(t, siteId)).rejects.toMatchObject({ code: 'site_check_missing' });
    setRiskCheck(() => []);
    const [bad, tested] = [await save(t, siteId), await save(t, siteId)];
    setRiskCheck(() => ['brand_0000000a']);
    await expect(say(t, siteId, bad)).rejects.toMatchObject({ code: 'site_waits_for_staff' });
    // A yes for a test takes the same look (TWS1 repairs 1): what the lists find later is for the night.
    setRiskCheck(() => []);
    await say(t, siteId, tested, 'test');
    await night(() => ['brand_0000000a']);
    await expect(
      makePreview(db(), person(), { siteId, versionId: tested.versionId }),
    ).rejects.toMatchObject({ code: 'site_waits_for_staff' });
    expect(await online(t, siteId)).toBeNull();
  });

  it('who is refused for asking too often is not asked twice, and takes no second place', async () => {
    let n = 0;
    const check = lookTwice(() => {
      n += 1;
      throw new ValidationError([{ path: '', code: 'rate_limited' }]);
    });
    await expect(check(named('x'), { tenantId: t.tenantId, siteId: newId() })).rejects.toThrow();
    expect(n).toBe(1);
  });
});

type StoredEvent = { id: string; topic: string; payload: Json; createdAt: Date };

/** A whole night of the company's websites, as on a day of its own. */
let day = Date.UTC(2031, 0, 1);
async function night(look: SiteLook, one: TestTenant = t, over: Partial<JobContext> = {}) {
  const now = new Date(day);
  for (let n = 0; n < 100; n += 1) {
    if (!(await lookAtSites(context({ job: SITE_LOOK_JOB, ...over }, one), { now, look }))) return;
  }
  throw new Error('the night does not end');
}

describe('7. the jobs, ended at each of their steps and run again', () => {
  const flagsOf = (versionId: string, one = t) =>
    rowsOf(one, 'select codes from tenant.site_flags where version_id = $1::uuid', [versionId]);

  it('sites.look: every version is looked at and flagged once, wherever the run ended', async () => {
    const one = await company();
    const sites = [await liveSite(one), await liveSite(one)];
    const versions = sites.flatMap(({ first, second }) => [first, second]);
    let round = 0;
    for (const after of [false, true]) {
      for (let at = 1, came = true; came; at += 1) {
        day += 86_400_000;
        round += 1;
        const code = `brand_${String(round).padStart(8, '0')}`;
        came = await killed(at, after, () => night(() => [code], one));
        await night(() => [code], one);
        for (const { versionId } of versions) {
          const mine = (await flagsOf(versionId, one)).filter((row) =>
            (row.codes as string[]).includes(code),
          );
          expect(mine, `ended at ${at}`).toHaveLength(1);
        }
        for (const row of await platformApi().site_states_of(one.tenantId)) {
          expect([row.lookAfter, row.lookFailed], `ended at ${at}`).toEqual([null, 0]);
        }
        expect(at).toBeLessThan(200);
      }
    }
    expect(round).toBeGreaterThan(8);
  }, 120_000);

  it('sites.state and sites.states: the copy is right after the next run', async () => {
    const one = await company();
    const { siteId } = await liveSite(one);
    const event = { id: newId(), topic: 'site.state.changed', payload: { siteId } } as never;
    for (const run of [copyChangedSite, repairSiteStates]) {
      for (const after of [false, true]) {
        for (let at = 1, came = true; came; at += 1) {
          await platformSql(
            `update platform.site_states set status = 'paused' where site_id = $1::uuid`,
            [siteId],
          );
          came = await killed(at, after, async () => run(context({ event }, one)));
          await run(context({ event }, one));
          const [row] = await platformSql(
            'select status from platform.site_states where site_id = $1::uuid',
            [siteId],
          );
          expect(row?.status, `ended at ${at}`).toBe('live');
          expect(at).toBeLessThan(300);
        }
      }
    }
  }, 60_000);

  it('sites.tell: every admin has one mail and one notice, wherever the run ended', async () => {
    const ws = await crmWorkspace();
    await setFeatures(ws.tenantId, { 'notifications.inbox': true });
    const at = { tenantId: ws.tenantId, target: 'tenant' as const };
    const inbox = await mkdtemp(join(tmpdir(), 'inbox-attack-'));
    vi.stubEnv('RESEND_API_KEY', undefined);
    vi.stubEnv('FAKE_INBOX_DIR', inbox);
    try {
      let rounds = 0;
      for (const after of [false, true]) {
        for (let step = 1, came = true; came; step += 1) {
          rounds += 1;
          const siteId = await emptySite(at);
          await stop(at, siteId);
          const [event] = await rowsOf<StoredEvent>(
            at,
            `select id::text as id, topic, payload, created_at as "createdAt" from ${OUTBOX_SOURCE} o
              where tenant_id = $1::uuid and topic = 'site.stopped' and payload->>'siteId' = $2`,
            [ws.tenantId, siteId],
          );
          if (!event) throw new Error('no event');
          const run = () =>
            tellOfSite(
              context({
                ...{ job: SITE_TELL_JOB, tenantId: ws.tenantId, event, db: db(at), attempt: 2 },
              }),
            );
          came = await killed(step, after, run);
          await run();
          await run();
          const notices = await rowsOf(
            at,
            `select 1 from tenant.notifications
              where tenant_id = $1::uuid and subject->>'siteId' = $2`,
            [ws.tenantId, siteId],
          );
          expect(notices, `ended at ${step}`).toHaveLength(1);
          const files = (await readdir(inbox)).filter((name) => name.endsWith('.json'));
          expect(files, `ended at ${step}`).toHaveLength(rounds);
          expect(step).toBeLessThan(50);
        }
      }
      const texts = await Promise.all(
        (await readdir(inbox))
          .filter((name) => name.endsWith('.json'))
          .map((name) => readFile(join(inbox, name), 'utf8')),
      );
      expect(texts.every((text) => text.includes(ws.members.admin.email))).toBe(true);
    } finally {
      vi.stubEnv('FAKE_INBOX_DIR', undefined);
      await rm(inbox, { recursive: true, force: true });
    }
  }, 120_000);

  it('a company that is closed or gone while its night runs ends it without an error for the others', async () => {
    const one = await company();
    await liveSite(one);
    day += 86_400_000;
    let looks = 0;
    const gone: SiteLook = async () => {
      looks += 1;
      if (looks > 1) return [];
      await platformSql('delete from platform.site_states where tenant_id = $1::uuid', [
        one.tenantId,
      ]);
      await platformSql(
        `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
        [one.tenantId],
      );
      return [];
    };
    await expect(night(gone, one)).resolves.toBeUndefined();
    // The version whose note found no row is looked at once more, and then the night is over.
    expect(looks).toBeLessThanOrEqual(3);
  });
});

describe('8. the numbers', () => {
  it('one website in every spelling of its name is one row; made-up hosts are none', async () => {
    const site = await onlineSite(example('craftsman'), { t });
    const sent: SiteMeasure[] = [];
    const measures = siteMeasures({ send: async (rows) => void sent.push(...rows) });
    const answer = new Response('as it was', { headers: { 'x-door': 'refused' } });
    const real = siteApp();
    const app = measured(
      {
        async fetch(request) {
          await real.fetch(request.clone());
          return answer;
        },
      },
      { measures },
    );
    const spelled = [site.host, site.host.toUpperCase(), `${site.host}:8443`, `${site.host}.`];
    for (const host of spelled) {
      expect(await app.fetch(new Request(`https://${host}/`, { headers: { host } }))).toBe(answer);
    }
    for (let i = 0; i < 300; i += 1) {
      const host = `x${i}-${newId().slice(-12)}.${SITES}`;
      await app.fetch(new Request(`https://${host}/`, { headers: { host } }));
    }
    expect(measures.sites()).toBeLessThanOrEqual(1);
    await measures.write();
    const seen = new Set(sent.map(({ siteId }) => siteId));
    expect([...seen]).toEqual([site.siteId]);
    expect(sent.length).toBeLessThanOrEqual(5);
  });

  it('a write that hangs or throws at once delays and changes no answer', async () => {
    const site = { tenantId: newId(), siteId: newId(), host: 'shop.example.test' };
    for (const send of [
      () => new Promise(() => {}),
      () => {
        throw new Error('broken');
      },
    ]) {
      const answer = new Response('as it was');
      const app = measured(
        { fetch: async () => answer },
        { measures: siteMeasures({ send, lost: () => {} }), siteOf: () => site },
      );
      for (let i = 0; i < 50; i += 1) {
        expect(await app.fetch(new Request(`https://${site.host}/`))).toBe(answer);
      }
    }
  });
});

describe('9. our page with a company’s and a visitor’s words', () => {
  const HOSTILE = [
    '</style><script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    "'-alert(1)-'",
    '{{constructor}} $t(report.send) <%= 1 %>',
    'javascript:alert(1)',
    '\u202eevil\u2066',
    '</textarea><form action=https://evil.example>',
  ];
  it('no word becomes markup, an address or a part of the style, in any state', () => {
    const doc = docOf(1);
    for (const word of HOSTILE) {
      const pages = doc.pages.map((page) => ({ ...page, title: { en: word, sv: word } }));
      const hostile: SiteDoc = { ...doc, name: word, pages };
      const typed = { reason: word, text: word, email: word };
      const place = { versionId: word, pageKey: word, sectionId: word };
      for (const state of [
        { kind: 'form', typed, errors: { text: 'too_long' } },
        { kind: 'confirm', typed, ticket: word, notice: 'again' },
        { kind: 'thanks' },
      ] as const) {
        const { html, policy } = renderReportPage({
          ...{ language: 'en', host: word, doc: hostile, linked: word, place, back: '/', state },
        });
        const dom = parseDocument(html);
        const all = DomUtils.getElementsByTagName('*', dom);
        expect(
          all.filter(({ name }) => ['script', 'img', 'iframe', 'base'].includes(name)),
        ).toEqual([]);
        for (const { attribs } of all) {
          expect(Object.keys(attribs).filter((name) => /^on/i.test(name))).toEqual([]);
          for (const name of ['href', 'action', 'src', 'formaction']) {
            if (attribs[name] !== undefined) expect(attribs[name]).toMatch(/^(?:\/(?!\/)|#)/);
          }
        }
        const [style] = DomUtils.getElementsByTagName('style', dom);
        const css = DomUtils.textContent(style as never);
        const hash = createHash('sha256').update(css, 'utf8').digest('base64');
        expect(policy).toContain(`'sha256-${hash}'`);
        expect(css).not.toContain('alert');
      }
    }
  });
});
