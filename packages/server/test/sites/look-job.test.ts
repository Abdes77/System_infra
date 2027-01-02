// Every night again (TWS12S06a, packages/server/src/sites/look-job.ts and night-look.ts;
// autobuild/SPEC.md Q45.1204), and the look that is switched on in every process: what a changed list
// flags at night and what it leaves as it is; how far a run has come, killed, doubled and by two
// companies at once; a look that throws, or is slow, at night, at a save and at a yes. The jobs go
// through the real runner. Tenants of this file only.
import { AUDIT_LOG_SOURCE, getTenantDb, platformApi, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import { accountOf, enqueueJob, type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../i18n/locales/en.json' with { type: 'json' };
import { registerServerJobs } from '../../src/index.ts';
import {
  approveVersion,
  createSiteGate,
  goBack,
  makePreview,
  openPreview,
  passEveryLook,
  pauseSite,
  readSite,
  resumeSite,
  riskCheckSet,
  type SiteYesPurpose,
  saveVersion,
  setRiskCheck,
  shownPages,
  siteHostResolver,
  stopSite,
  withdrawApproval,
} from '../../src/sites/index.ts';
import { LOOK_RUN_MS, LOOK_SLICE, lookAtSites, SITE_LOOK_JOB } from '../../src/sites/look-job.ts';
import { mayBeShown } from '../../src/sites/pages.ts';
import { lookTwice, lookWithin, lookWithinOf, type SiteLook } from '../../src/sites/risk-look.ts';
import { inChange } from './seams-support.ts';
import { clear, docOf, emptySite, online, person, rowsOf, staff } from './store-support.ts';
import {
  nameSite,
  platformSql,
  removeSiteNames,
  setFeatures,
  setOverdue,
  tenantSql,
} from './support.ts';

/** The lists of today, as a case makes them: what they find beside the real ones, and what breaks. */
const today = vi.hoisted(() => ({
  finds: {} as Record<string, string[]>,
  throws: new Set<string>(),
  ran: [] as string[],
}));
vi.mock('../../src/sites/risk.ts', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../src/sites/risk.ts')>();
  const siteRisk: typeof original.siteRisk = (doc, site) => {
    today.ran.push(doc.name);
    if (today.throws.has(doc.name)) throw new Error(`broken by ${doc.name}`);
    return [...original.siteRisk(doc, site), ...(today.finds[doc.name] ?? [])];
  };
  return { ...original, siteRisk };
});

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const made: TestTenant[] = [];
async function tenant(): Promise<TestTenant> {
  const one = await createTestTenant();
  made.push(one);
  await setFeatures(one.tenantId, { core: true, 'sites.core': true });
  return one;
}
let t: TestTenant;
let logged: ReturnType<typeof vi.spyOn>;
beforeAll(async () => {
  t = await tenant();
});
beforeEach(() => {
  resetJobs();
  registerServerJobs();
  Object.assign(today, { finds: {}, throws: new Set(), ran: [] });
  logged = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  setRiskCheck(null);
  resetJobs();
  await closeJobsHarness();
  await removeSiteNames();
  const ids = made.map((one) => one.tenantId);
  await platformSql('delete from platform.site_states where tenant_id = any($1::uuid[])', [ids]);
  for (const id of ids) await purgeTenant(id);
});

const db = (one = t) => getTenantDb(one.tenantId);
/**
 * A name no other version of this file has. A count and no id: the real look reads names too, and one
 * id in some 2,000 holds a brand (`731a`, `750e`), so a case failed by chance.
 */
let names = 1_000;
function newName(): string {
  names += 1;
  return docOf(names).name;
}
type Saved = Awaited<ReturnType<typeof saveVersion>> & { name: string };
/** A version whose website is called `Example Consulting <n>`, or `name`. */
async function save(siteId: string, one = t, name = newName()): Promise<Saved> {
  const doc = { ...docOf(1), name };
  const input = { siteId, doc, origin: 'person' as const, basedOn: null };
  return { ...(await saveVersion(db(one), person(), input, [])), name };
}
async function say(
  siteId: string,
  v: Saved,
  purpose: SiteYesPurpose = 'go_live',
  one = t,
): Promise<Saved> {
  const { rev } = await readSite(db(one), siteId);
  const { versionId, sha256 } = v;
  await approveVersion(db(one), person(), {
    ...{ siteId, versionId, sha256, purpose, expectedRev: rev },
  });
  return v;
}
/** A site whose `n` versions were online one after the other; the last one is. */
async function liveSite(n = 1, one = t): Promise<{ siteId: string; versions: Saved[] }> {
  const siteId = await emptySite(one);
  const versions: Saved[] = [];
  for (let i = 0; i < n; i++)
    versions.push(await say(siteId, await save(siteId, one), 'go_live', one));
  return { siteId, versions };
}

const flagsOf = (v: { versionId: string }, one = t) =>
  rowsOf<{ codes: string[]; source: string }>(
    one,
    `select codes, source from tenant.site_flags
      where tenant_id = $1::uuid and version_id = $2::uuid order by at`,
    [one.tenantId, v.versionId],
  );
const rowOf = async (siteId: string, one = t) =>
  (await platformApi().site_states_of(one.tenantId)).find((row) => row.siteId === siteId);
const dayOf = (now = new Date()) => now.toISOString().slice(0, 10);

/** Runs the jobs that wait; the ends of `sites.look`. */
const settle = async (one = t): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [one.tenantId] }))
    .filter((run) => run.job === SITE_LOOK_JOB)
    .map((run) => run.outcome);
/** A new night: every site of the company is looked at again, by the real job. */
async function night(one = t): Promise<void> {
  await platformSql(
    `update platform.site_states set looked_on = looked_on - 1 where tenant_id = $1::uuid`,
    [one.tenantId],
  );
  await inChange(one, (tx) => enqueueJob(tx, SITE_LOOK_JOB, {}));
  const runs = await settle(one);
  expect(runs.at(-1)).toBe('done');
}

const context = (one = t, over: Partial<JobContext> = {}): JobContext => ({
  job: SITE_LOOK_JOB,
  tenantId: one.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db: db(one),
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  idempotencyKey: `${SITE_LOOK_JOB}:test`,
  commit: async () => {
    throw new Error('sites.look does not use the commit of the runner');
  },
  ...over,
});
/** Runs of one night until it is over, one after the other; how many there were. */
async function runs(one: TestTenant, now: Date, look: SiteLook, clock?: () => number) {
  for (let n = 1; ; n++) {
    const end = await lookAtSites(context(one), { now, look, ...(clock ? { clock } : {}) });
    if (!end) return n;
    if (n > 200) throw new Error('the night does not end');
  }
}

const waits = { name: 'SiteStoreError', code: 'site_waits_for_staff' };

describe('the look is on', () => {
  it('the job runner has the real check; the job is defined once, daily, and wakes a sleeping database', () => {
    registerServerJobs();
    expect(riskCheckSet()).toBe(true);
    const job = jobByName(SITE_LOOK_JOB);
    if (!job) throw new Error('not defined');
    expect(job).toMatchObject({ queue: 'bulk', feature: 'sites.core' });
    expect(accountOf(job)).toBe('records');
    const mine = registeredSchedules().filter((s) => s.name === SITE_LOOK_JOB);
    expect(mine).toEqual([expect.objectContaining({ job, everySeconds: 86_400 })]);
    expect(mine[0]?.mayWait).toBeFalsy();
  });

  it('a false bank page is saved, waits, and gets no private link and no yes; an honest one goes online at the yes', async () => {
    const siteId = await emptySite(t);
    const bad = await save(siteId, t, 'PayPal Security');
    expect(bad.flagged).toBe(true);
    await expect(say(siteId, bad)).rejects.toMatchObject(waits);
    await expect(say(siteId, bad, 'test')).rejects.toMatchObject(waits);
    await expect(
      makePreview(db(), person(), { siteId, versionId: bad.versionId }),
    ).rejects.toMatchObject(waits);
    const good = await say(siteId, await save(siteId));
    expect(await online(t, siteId)).toEqual({ versionId: good.versionId, wrong: [] });
  });
});

describe('a list that changed overnight', () => {
  it('flags a live site, which is still served, and a challenger, which is not shown any more', async () => {
    const { siteId, versions } = await liveSite();
    const [live] = versions as [Saved];
    const challenger = await say(siteId, await save(siteId), 'test');
    const host = await nameSite(t.tenantId, siteId, `n${newId().slice(-12)}.sites.example.test`);
    expect(await mayBeShown({ tenantId: t.tenantId, siteId }, challenger.versionId)).toBe(true);
    today.finds = { [live.name]: ['bad_link_aaaaaaaa'], [challenger.name]: ['brand_bbbbbbbb'] };
    await night();
    expect(await flagsOf(live)).toEqual([{ codes: ['bad_link_aaaaaaaa'], source: 'nightly' }]);
    expect(await flagsOf(challenger)).toEqual([{ codes: ['brand_bbbbbbbb'], source: 'nightly' }]);
    expect(await createSiteGate({ resolver: siteHostResolver() }).live(host)).toMatchObject({
      answer: 'open',
    });
    expect(await mayBeShown({ tenantId: t.tenantId, siteId }, challenger.versionId)).toBe(false);
    // The list of staff, by the event alone.
    expect(await rowOf(siteId)).toMatchObject({ status: 'live', flagged: true });
  });

  it.each(['live', 'paused', 'stopped'] as const)(
    'both versions of a site that is %s are flagged, and then neither comes back',
    async (status) => {
      const { siteId, versions } = await liveSite(2);
      if (status === 'paused') await pauseSite(db(), person(), { siteId });
      if (status === 'stopped') {
        await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fraud' });
      }
      for (const { name } of versions) today.finds[name] = ['brand_cccccccc'];
      await night();
      for (const v of versions) expect(await flagsOf(v)).toHaveLength(1);
      expect((await readSite(db(), siteId)).status).toBe(status);
      if (status === 'stopped') return;
      const { rev } = await readSite(db(), siteId);
      await expect(goBack(db(), person(), { siteId, expectedRev: rev })).rejects.toMatchObject(
        waits,
      );
      if (status === 'paused') {
        await expect(resumeSite(db(), person(), { siteId })).rejects.toMatchObject(waits);
      }
    },
  );

  it('the same codes again write nothing, a new one flags that one alone; what staff cleared stays cleared', async () => {
    const { siteId, versions } = await liveSite();
    const [v] = versions as [Saved];
    today.finds[v.name] = ['brand_11111111'];
    await night();
    await night();
    expect(await flagsOf(v)).toHaveLength(1);
    await clear(t, siteId, v.versionId);
    await night();
    expect(await flagsOf(v)).toHaveLength(1);
    expect((await readSite(db(), siteId)).waitsForStaff).toBe(false);
    for (const [n, fresh] of ['bad_link_22222222', 'lookalike_33333333'].entries()) {
      today.finds[v.name] = [...(today.finds[v.name] ?? []), fresh];
      await night();
      expect((await flagsOf(v)).map(({ codes }) => codes).at(-1)).toEqual([fresh]);
      expect(await flagsOf(v)).toHaveLength(2 + n);
      expect((await readSite(db(), siteId)).waitsForStaff).toBe(true);
      await clear(t, siteId, v.versionId);
    }
  });

  it('nothing found writes nothing of the site; versions nobody can bring back are not looked at', async () => {
    const one = await tenant();
    const { siteId, versions } = await liveSite(3, one);
    const [old, previous, live] = versions as [Saved, Saved, Saved];
    const draft = await save(siteId, one);
    const taken = await say(siteId, await save(siteId, one), 'test', one);
    await withdrawApproval(db(one), person(), { siteId, versionId: taken.versionId });
    await settle(one);
    const audit = () =>
      rowsOf(one, `select a.id from ${AUDIT_LOG_SOURCE} a where a.tenant_id = $1::uuid`, [
        one.tenantId,
      ]);
    const before = await audit();
    today.ran = [];
    await night(one);
    expect(today.ran.sort()).toEqual([previous.name, live.name].sort());
    for (const v of [old, draft, taken]) expect(today.ran).not.toContain(v.name);
    // `night` itself writes one.
    expect(await audit()).toHaveLength(before.length + 1);
    expect(await rowOf(siteId, one)).toMatchObject({
      lookedOn: dayOf(),
      lookAfter: null,
      lookFailed: 0,
    });
  });
  // The review of TWS12S06a: a private link is on the web too, and nobody says yes to it.
  it('a version behind a private link that is still open is looked at, and the link then opens nothing; an expired link asks no look', async () => {
    const one = await tenant();
    const siteId = await emptySite(one);
    const site = { tenantId: one.tenantId, siteId };
    const [linked, expired, draft] = [
      await save(siteId, one),
      await save(siteId, one),
      await save(siteId, one),
    ];
    const { token } = await makePreview(db(one), person(), { siteId, versionId: linked.versionId });
    await makePreview(db(one), person(), { siteId, versionId: expired.versionId });
    await tenantSql(one, 'migrator', [
      [
        `update tenant.site_previews set expires_at = now() - interval '1 second'
          where tenant_id = $1::uuid and version_id = $2::uuid`,
        [one.tenantId, expired.versionId],
      ],
    ]);
    expect((await openPreview(site, token))?.versionId).toBe(linked.versionId);
    for (const { name } of [linked, expired, draft]) today.finds[name] = ['bad_link_dddddddd'];
    today.ran = [];
    await night(one);
    expect(today.ran).toEqual([linked.name]);
    expect(await flagsOf(linked, one)).toEqual([
      { codes: ['bad_link_dddddddd'], source: 'nightly' },
    ]);
    expect(await openPreview(site, token)).toBeNull();
  });
});

/** `n` versions of a site, each with a yes for a test that holds; their ids in order. */
async function tested(one: TestTenant, siteId: string, n: number): Promise<string[]> {
  const ids = Array.from({ length: n }, () => newId()).sort();
  await tenantSql(one, 'migrator', [
    [
      `insert into tenant.site_versions (tenant_id, id, site_id, number, origin, doc, sha256)
       select $1::uuid, i.id, $2::uuid, i.n::int, 'person',
              jsonb_build_object('format', 1, 'name', i.id::text), repeat('a', 64)
         from unnest($3::uuid[]) with ordinality as i(id, n)`,
      [one.tenantId, siteId, ids],
    ],
    [
      `insert into tenant.site_approvals
         (tenant_id, id, site_id, version_id, sha256, decision, purpose, user_id)
       select $1::uuid, gen_random_uuid(), $2::uuid, i.id, repeat('a', 64), 'yes', 'test',
              gen_random_uuid()
         from unnest($3::uuid[]) as i(id)`,
      [one.tenantId, siteId, ids],
    ],
  ]);
  return ids;
}
const NOW = new Date('2027-02-03T01:00:00Z');

describe('how far a night has come', () => {
  it('1,100 versions of one company end in slices, each looked at once', async () => {
    const one = await tenant();
    const siteId = await emptySite(one);
    const ids = await tested(one, siteId, 1_100);
    const seen: string[] = [];
    const count = await runs(one, NOW, (doc) => {
      seen.push(doc.name);
      return [];
    });
    expect(seen).toEqual(ids);
    expect(count).toBe(Math.ceil(1_100 / LOOK_SLICE));
    expect(await rowOf(siteId, one)).toMatchObject({ lookedOn: dayOf(NOW), lookAfter: null });
    // Once a day: a second run of the same night looks at nothing.
    expect(await lookAtSites(context(one), { now: NOW, look: () => expect.fail('looked') })).toBe(
      undefined,
    );
  }, 60_000);

  it('a run ends after 5 seconds, and a document that alone takes longer is still looked at', async () => {
    const one = await tenant();
    const ids = await tested(one, await emptySite(one), 5);
    let time = 0;
    const seen: string[] = [];
    const slow =
      (ms: number): SiteLook =>
      (doc) => {
        seen.push(doc.name);
        time += ms;
        return [];
      };
    expect(
      await lookAtSites(context(one), { now: NOW, look: slow(2_000), clock: () => time }),
    ).toEqual({ again: { afterSeconds: 1 } });
    expect(seen).toHaveLength(3);
    expect(await runs(one, NOW, slow(LOOK_RUN_MS * 3), () => time)).toBe(2);
    expect(seen).toEqual(ids);
  });

  it('killed in the middle it goes on where it was; two runs at once look on and write one flag', async () => {
    const one = await tenant();
    const siteId = await emptySite(one);
    const ids = await tested(one, siteId, 9);
    const seen: string[] = [];
    const real = db(one);
    let reads = 0;
    const dying: TenantDb = {
      tenantId: real.tenantId,
      read: async (fn) => {
        reads += 1;
        if (reads > 12) throw new Error('killed');
        return real.read(fn);
      },
    };
    const look: SiteLook = (doc) => {
      seen.push(doc.name);
      return ['brand_dddddddd'];
    };
    const silent: SiteLook = (doc) => {
      seen.push(doc.name);
      return [];
    };
    await expect(
      lookAtSites(context(one, { db: dying }), { now: NOW, look: silent }),
    ).rejects.toThrow('killed');
    const at = seen.length;
    expect(at).toBeGreaterThan(1);
    expect(at).toBeLessThan(9);
    await Promise.all([runs(one, NOW, look), runs(one, NOW, look), runs(one, NOW, look)]);
    // The one that was under way at the kill may come twice; nothing before it does.
    expect(seen.slice(at)).not.toContain(ids[0]);
    expect(new Set(seen)).toEqual(new Set(ids));
    for (const versionId of ids.slice(at))
      expect(await flagsOf({ versionId }, one)).toHaveLength(1);
    expect(await rowOf(siteId, one)).toMatchObject({ lookAfter: null, lookFailed: 0 });
  });

  it('a note never goes back: not from an earlier day, and not by a slower run', async () => {
    const one = await tenant();
    const siteId = await emptySite(one);
    const ids = await tested(one, siteId, 3);
    const earlier = new Date(NOW.getTime() - 86_400_000);
    let first = true;
    // While the first version is looked at, another run does the whole night.
    await runs(one, NOW, async () => {
      if (first) {
        first = false;
        await runs(one, NOW, () => {
          throw new Error('each fails');
        });
      }
      return [];
    });
    expect(await rowOf(siteId, one)).toMatchObject({ lookAfter: null, lookFailed: ids.length });
    await lookAtSites(context(one), { now: earlier, look: () => expect.fail('looked') });
    expect(await rowOf(siteId, one)).toMatchObject({ lookedOn: dayOf(NOW) });
  });

  it('two companies at once each finish their own sites, also with sites of one id', async () => {
    const both = await Promise.all([tenant(), tenant()]);
    const shared = newId();
    for (const one of both) {
      await tenantSql(one, 'migrator', [
        [
          `insert into tenant.sites (tenant_id, id, name) values ($1::uuid, $2::uuid, 'Example')`,
          [one.tenantId, shared],
        ],
      ]);
    }
    const ids = [await tested(both[0], shared, 30), await tested(both[1], shared, 45)];
    const seen: string[][] = [[], []];
    await Promise.all(
      both.map((one, i) =>
        runs(one, NOW, (doc) => {
          seen[i]?.push(doc.name);
          return [];
        }),
      ),
    );
    expect(seen).toEqual(ids);
  });

  it('a company that is restricted and one that is shut are looked at', async () => {
    for (const days of [15, 40]) {
      const one = await tenant();
      const { versions } = await liveSite(1, one);
      const [v] = versions as [Saved];
      await setOverdue(one.tenantId, days);
      today.finds[v.name] = ['brand_eeeeeeee'];
      await night(one);
      expect(await flagsOf(v, one), `${days} days`).toHaveLength(1);
    }
  });
});

describe('a look that cannot be finished', () => {
  it('at night: two of three are looked at, the count stands, nobody is flagged for it, and the next night looks again', async () => {
    const one = await tenant();
    const { siteId, versions } = await liveSite(2, one);
    const [previous, live] = versions as [Saved, Saved];
    const third = await say(siteId, await save(siteId, one), 'test', one);
    today.throws.add(live.name);
    today.ran = [];
    await night(one);
    expect(today.ran.sort()).toEqual([previous.name, live.name, third.name].sort());
    expect(await rowOf(siteId, one)).toMatchObject({ lookAfter: null, lookFailed: 1 });
    expect(await flagsOf(live, one)).toEqual([]);
    expect(await online(one, siteId)).toEqual({ versionId: live.versionId, wrong: [] });
    const lines = JSON.stringify(logged.mock.calls);
    expect(lines).toContain(live.versionId);
    expect(lines).not.toContain(live.name);
    expect(lines).not.toContain('broken by');
    today.throws.clear();
    await night(one);
    expect(await rowOf(siteId, one)).toMatchObject({ lookFailed: 0 });
  });

  const unfinished = { name: 'ValidationError', issues: [{ path: '', code: 'look_unfinished' }] };

  it('at a save: asked twice, nothing is saved, the word is not "suspicious"; the next try saves', async () => {
    const siteId = await emptySite(t);
    const name = newName();
    today.throws.add(name);
    today.ran = [];
    await expect(save(siteId, t, name)).rejects.toMatchObject(unfinished);
    expect(today.ran).toEqual([name, name]);
    expect((await readSite(db(), siteId)).waitsForStaff).toBe(false);
    const kept = await rowsOf(
      t,
      'select 1 from tenant.site_versions where tenant_id = $1::uuid and site_id = $2::uuid',
      [t.tenantId, siteId],
    );
    expect(kept).toEqual([]);
    expect(JSON.stringify(logged.mock.calls)).not.toContain(name);
    today.throws.clear();
    expect((await save(siteId, t, name)).flagged).toBe(false);
  });

  it('at a yes: nothing goes online and nothing is flagged; the next yes puts it online', async () => {
    const siteId = await emptySite(t);
    // Without a look nothing is saved; the stand-in keeps no answer, so the yes looks anew.
    setRiskCheck(null);
    await expect(save(siteId)).rejects.toMatchObject({ code: 'site_check_missing' });
    passEveryLook();
    const v = await save(siteId);
    setRiskCheck(lookTwice(lookWithin));
    today.throws.add(v.name);
    await expect(say(siteId, v)).rejects.toMatchObject(unfinished);
    expect(await online(t, siteId)).toBeNull();
    expect(await flagsOf(v)).toEqual([]);
    today.throws.clear();
    await say(siteId, v);
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
  });

  it('once is no harm: the second try of the same call goes through', async () => {
    let n = 0;
    const check = lookTwice(() => {
      n += 1;
      if (n === 1) throw new Error('timeout');
      return [];
    });
    expect(await check(docOf(1), { tenantId: t.tenantId, siteId: newId() })).toEqual([]);
    expect(n).toBe(2);
  });

  it('a slow look is waited for and never counts against the website: save, yes and night', async () => {
    const siteId = await emptySite(t);
    const late =
      (ms: number): SiteLook =>
      async () => {
        await new Promise((done) => setTimeout(done, ms));
        return [];
      };
    setRiskCheck(lookTwice(lookWithinOf(late(400))));
    const v = await save(siteId);
    expect(v.flagged).toBe(false);
    setRiskCheck(lookTwice(lookWithinOf(late(400))));
    await say(siteId, v);
    expect(await online(t, siteId)).toEqual({ versionId: v.versionId, wrong: [] });
    const now = new Date('2027-03-01T01:00:00Z');
    await runs(t, now, late(60));
    expect(await flagsOf(v)).toEqual([]);
    expect(await rowOf(siteId)).toMatchObject({ lookedOn: dayOf(now), lookFailed: 0 });
  }, 30_000);
});

it('everything a document says and leads to is there as text, by page', () => {
  const pages = shownPages(docOf(1));
  expect(pages[0]).toMatchObject({ key: null });
  expect(pages[0]?.texts.map(({ text }) => text)).toContain(docOf(1).name);
  expect(pages.slice(1).map(({ key }) => key)).toEqual(docOf(1).pages.map(({ key }) => key));
  const all = JSON.stringify(pages);
  expect(all).toContain('Find out where your building loses energy');
  expect(pages.flatMap(({ links }) => links).length).toBeGreaterThan(0);
});

it('the word for a look that was not finished says that nothing is held against the website, and what to do', () => {
  const { look_unfinished: word } = en.common.websites;
  expect(word).toMatch(/could not be finished/);
  expect(word).toMatch(/nothing went online/);
  expect(word).toMatch(/Try again/);
  expect(word).not.toMatch(/suspicious|fraud|danger/i);
});

it('the word for what was done too often is true for every cause, and for a wait of a minute and of an hour', () => {
  const { rate_limited: word } = en.common.websites;
  expect(word).toMatch(/nothing was changed now/);
  // The same code comes for saves, for looks, and for 30 approvals or withdrawals in an hour.
  expect(word).not.toMatch(/saved|checked|approved|taken back/i);
  expect(word).toMatch(/This says nothing about your website/);
  expect(word).toMatch(/a few minutes; it can take up to an hour/);
  expect(word).not.toMatch(/suspicious|fraud|danger/i);
});
