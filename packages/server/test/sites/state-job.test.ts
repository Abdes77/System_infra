// The jobs `sites.state` and `sites.states` (TWS12S01, packages/server/src/sites/state-job.ts;
// autobuild/SPEC.md Q45.1208): the copy of every website in the list of staff after each change of it,
// after events that come late, doubled, in the wrong order or never, after a kill between reading and
// writing, and for a company that does not pay. The changes go through the store and the jobs through
// the real dispatcher and runner. Tenants of this file only.
import { getTenantDb, platformApi, type TenantDb, writeEvent } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, createTestTenant, purgeTenant, type TestTenant } from '@erp/db/testing';
import {
  accountOf,
  enqueueJob,
  type JobContext,
  jobByName,
  registeredSchedules,
  subscribersOf,
} from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerServerJobs } from '../../src/index.ts';
import {
  approveVersion,
  createSite,
  flagVersion,
  goBack,
  pauseSite,
  readSite,
  resumeSite,
  type SiteYesPurpose,
  setRiskCheck,
  stopSite,
  withdrawApproval,
} from '../../src/sites/index.ts';
import {
  copyChangedSite,
  copySiteState,
  readSiteState,
  repairSiteStates,
  SITE_STATE_JOB,
  SITE_STATES_JOB,
} from '../../src/sites/state-job.ts';
import { inChange } from './seams-support.ts';
import { clear, emptySite, person, rowsOf, save, staff, tracesOf } from './store-support.ts';
import { platformSql, setFeatures, setOverdue, setStatus, setTenantStatus } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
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
let other: TestTenant;
beforeAll(async () => {
  [t, other] = await Promise.all([tenant(), tenant()]);
});
beforeEach(() => {
  resetJobs();
  registerServerJobs();
  // What the look finds: nothing, unless a case says so.
  setRiskCheck(() => []);
});
afterAll(async () => {
  setRiskCheck(null);
  resetJobs();
  await closeJobsHarness();
  const ids = made.map((one) => one.tenantId);
  for (const table of ['site_states', 'site_domains']) {
    await platformSql(`delete from platform.${table} where tenant_id = any($1::uuid[])`, [ids]);
  }
  for (const id of ids) await purgeTenant(id);
});

/** The copy of a site, without its times but that of the yes. */
async function copyOf(one: TestTenant, siteId: string) {
  const row = (await platformApi().site_states_of(one.tenantId)).find((s) => s.siteId === siteId);
  if (!row) return null;
  const { status, stoppedCode, flagged, liveAt } = row;
  return { status, stoppedCode, flagged, liveAt };
}
/** Every copy of the tenant as text, with the transaction that wrote it: any write shows. */
const written = (one: TestTenant) =>
  platformSql(
    `select x.xmin::text as by, x::text as row from platform.site_states x
      where x.tenant_id = $1::uuid order by 2`,
    [one.tenantId],
  );
/** The time of a yes, as the database has it. */
async function yesAt(one: TestTenant, approvalId: string | null): Promise<Date> {
  const [row] = await rowsOf<{ at: Date }>(
    one,
    'select at from tenant.site_approvals where tenant_id = $1::uuid and id = $2::uuid',
    [one.tenantId, approvalId],
  );
  return new Date((row as { at: Date }).at);
}
/** Runs what the events of the tenant started; the names of the two jobs that ran, with their end. */
const settle = async (one: TestTenant): Promise<string[]> =>
  (await runJobsUntilIdle({ tenantIds: [one.tenantId] }))
    .filter((r) => r.job === SITE_STATE_JOB || r.job === SITE_STATES_JOB)
    .map((r) => `${r.job} ${r.outcome}`);
const daily = async (one: TestTenant): Promise<string[]> => {
  await inChange(one, (tx) => enqueueJob(tx, SITE_STATES_JOB, {}));
  return settle(one);
};
const db = (one: TestTenant = t) => getTenantDb(one.tenantId);
const revOf = async (one: TestTenant, siteId: string) => (await readSite(db(one), siteId)).rev;
const say = async (
  one: TestTenant,
  siteId: string,
  version: { versionId: string; sha256: string },
  purpose: SiteYesPurpose = 'go_live',
) =>
  approveVersion(db(one), person(), {
    siteId,
    versionId: version.versionId,
    sha256: version.sha256,
    purpose,
    expectedRev: await revOf(one, siteId),
  });
/** A site that is online with its first version. */
async function liveSite(one: TestTenant): Promise<{ siteId: string; approvalId: string }> {
  const siteId = await emptySite(one);
  const { approvalId } = await say(one, siteId, await save(one, siteId, newId()));
  return { siteId, approvalId };
}

/** The context of one run of `sites.state` for an event about `payload`, as the runner gives it. */
const context = (one: TestTenant, payload: object, over: Partial<JobContext> = {}): JobContext => ({
  job: SITE_STATE_JOB,
  tenantId: one.tenantId,
  attempt: 1,
  lastAttempt: false,
  signal: new AbortController().signal,
  db: db(one),
  actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
  event: {
    id: newId(),
    topic: 'site.state.changed',
    payload: payload as { siteId: string },
    createdAt: new Date(),
  },
  idempotencyKey: `${SITE_STATE_JOB}:test`,
  commit: async () => {
    throw new Error('the jobs of the copy change nothing of the tenant');
  },
  ...over,
});
/** The tenant's database; `then` runs once the site is read whole and before anything is written. */
function readThen(one: TestTenant, then: () => Promise<void>): TenantDb {
  const real = db(one);
  let reads = 0;
  return {
    tenantId: real.tenantId,
    read: async (fn) => {
      const answer = await real.read(fn);
      reads += 1;
      if (reads === 2) await then();
      return answer;
    },
  };
}

describe('the two jobs', () => {
  it('are defined once: one on both events of a site, one daily that may wait; both go on unpaid', () => {
    registerServerJobs();
    const [copy, repair] = [jobByName(SITE_STATE_JOB), jobByName(SITE_STATES_JOB)];
    if (!copy || !repair) throw new Error('not defined');
    expect(copy).toMatchObject({ queue: 'automation', feature: 'core' });
    expect(repair).toMatchObject({ queue: 'bulk', feature: 'sites.core' });
    expect([accountOf(copy), accountOf(repair)]).toEqual(['records', 'records']);
    for (const topic of ['site.state.changed', 'site.version.saved']) {
      const names = subscribersOf(topic).map((j) => j.name);
      expect(names.filter((name) => name.startsWith('sites.state'))).toEqual([SITE_STATE_JOB]);
    }
    expect(registeredSchedules().filter((s) => s.name === SITE_STATES_JOB)).toEqual([
      expect.objectContaining({ job: repair, everySeconds: 86_400, mayWait: true }),
    ]);
  });
});

describe('sites.state', () => {
  it('every change of a site ends in the right row', async () => {
    vi.stubEnv('SITES_DOMAIN', `sj${newId().replaceAll('-', '').slice(-10)}.example.test`);
    const { siteId } = await createSite(
      db(),
      person(),
      { name: 'Example Joinery', wanted: 'joinery' },
      {},
    );
    vi.unstubAllEnvs();
    expect(await settle(t)).toEqual([`${SITE_STATE_JOB} done`]);
    const fresh = { status: 'new', stoppedCode: null, flagged: false, liveAt: null };
    expect(await copyOf(t, siteId)).toEqual(fresh);

    const one = await save(t, siteId, 'one');
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual(fresh);

    const first = await say(t, siteId, one);
    await settle(t);
    const live = { ...fresh, status: 'live', liveAt: await yesAt(t, first.approvalId) };
    expect(await copyOf(t, siteId)).toEqual(live);

    await pauseSite(db(), person(), { siteId });
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual({ ...live, status: 'paused' });
    await resumeSite(db(), person(), { siteId });
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual(live);

    // A second version online, then back: each time the yes of the version that is live.
    const second = await say(t, siteId, await save(t, siteId, 'two'));
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual({
      ...live,
      liveAt: await yesAt(t, second.approvalId),
    });
    await goBack(db(), person(), { siteId, expectedRev: await revOf(t, siteId) });
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual(live);

    // The live version is flagged: it stays online and waits, until staff clear it.
    await inChange(t, (tx) => flagVersion(tx, one.versionId, ['fake_bank']));
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual({ ...live, flagged: true });
    await clear(t, siteId, one.versionId);
    await inChange(t, (tx) => writeEvent(tx, { topic: 'site.state.changed', payload: { siteId } }));
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual(live);

    await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    await settle(t);
    expect(await copyOf(t, siteId)).toEqual({
      ...live,
      status: 'stopped',
      stoppedCode: 'fake_bank',
    });
    // The other tenant has none of it.
    expect(await written(other)).toEqual([]);
  });

  it('sees a flag on a version that is only in a test, as long as its yes holds', async () => {
    const { siteId } = await liveSite(t);
    const challenger = await save(t, siteId, newId());
    await say(t, siteId, challenger, 'test');
    // The newest is a clean one, so none of the three versions `readSite` asks about waits.
    await save(t, siteId, newId());
    await inChange(t, (tx) => flagVersion(tx, challenger.versionId, ['fake_shop']));
    await settle(t);
    expect((await readSite(db(), siteId)).waitsForStaff).toBe(false);
    expect(await copyOf(t, siteId)).toMatchObject({ status: 'live', flagged: true });

    await withdrawApproval(db(), person(), { siteId, versionId: challenger.versionId });
    await settle(t);
    expect(await copyOf(t, siteId)).toMatchObject({ status: 'live', flagged: false });
  });

  it('a clean version saved over a flagged one is put right by it, and not by the daily job', async () => {
    const siteId = await emptySite(t);
    setRiskCheck(() => ['fake_bank']);
    expect((await save(t, siteId, newId())).flagged).toBe(true);
    await settle(t);
    expect(await copyOf(t, siteId)).toMatchObject({ flagged: true });

    setRiskCheck(() => []);
    const before = (await tracesOf(t, siteId)).events.length;
    await save(t, siteId, newId());
    // The save writes this one event alone.
    expect((await tracesOf(t, siteId)).events.slice(before).map((e) => e.topic)).toEqual([
      'site.version.saved',
    ]);
    expect(await settle(t)).toEqual([`${SITE_STATE_JOB} done`]);
    expect(await copyOf(t, siteId)).toMatchObject({ flagged: false });
  });

  it('events in the wrong order and doubled end with the site as it is', async () => {
    const { siteId, approvalId } = await liveSite(t);
    await pauseSite(db(), person(), { siteId });
    const right = {
      status: 'paused',
      stoppedCode: null,
      flagged: false,
      liveAt: await yesAt(t, approvalId),
    };
    // Each event once more by hand, the newest first, before the runner delivers them itself.
    const { events } = await tracesOf(t, siteId);
    expect(events.length).toBeGreaterThanOrEqual(3);
    for (const event of [...events].reverse()) {
      await copyChangedSite(context(t, event.payload as { siteId: string }));
      expect(await copyOf(t, siteId)).toEqual(right);
    }
    await inChange(t, async (tx) => {
      for (let i = 0; i < 3; i++) {
        await writeEvent(tx, { topic: 'site.state.changed', payload: { siteId } });
      }
    });
    const ran = await settle(t);
    expect(ran.length).toBeGreaterThanOrEqual(events.length + 3);
    expect(new Set(ran)).toEqual(new Set([`${SITE_STATE_JOB} done`]));
    expect(await copyOf(t, siteId)).toEqual(right);
  });

  it('a reader held between its reading and its writing never replaces a later reading', async () => {
    const { siteId } = await liveSite(t);
    await settle(t);
    let second = false;
    const held = readThen(t, async () => {
      await pauseSite(db(), person(), { siteId });
      second = await copySiteState(db(), siteId);
    });
    expect((await readSiteState(db(), siteId))?.status).toBe('live');
    expect(await copySiteState(held, siteId)).toBe(false);
    expect(second).toBe(true);
    expect(await copyOf(t, siteId)).toMatchObject({ status: 'paused' });
  });

  it('asks the time by a statement of its own, before the rows and not at the start of the transaction', async () => {
    const { siteId } = await liveSite(t);
    const now = async () =>
      (
        (await rowsOf<{ at: string }>(t, 'select clock_timestamp()::text as at'))[0] as {
          at: string;
        }
      ).at;
    let [begun, asked] = ['', ''];
    const real = db();
    const watched: TenantDb = {
      tenantId: real.tenantId,
      read: (fn) =>
        real.read(async (tx) => {
          if (asked !== '') return fn(tx);
          // The transaction stands already: `now()` would answer an earlier time than this.
          begun = await now();
          const query: typeof tx.query = async (text, params) => {
            const rows = await tx.query(text, params);
            if (asked === '') {
              asked = await now();
              // Committed after the time was asked: the rows have to show it.
              await pauseSite(real, person(), { siteId });
            }
            return rows as never;
          };
          return fn({ ...tx, query });
        }),
    };
    const reading = await readSiteState(watched, siteId);
    expect(reading?.status).toBe('paused');
    const [order] = await rowsOf<{ right: boolean }>(
      t,
      'select $1::timestamptz <= $2::timestamptz and $2::timestamptz <= $3::timestamptz as right',
      [begun, reading?.readAt, asked],
    );
    expect(order?.right).toBe(true);
  });

  it('killed between reading and writing it writes nothing, and the next attempt ends right', async () => {
    const { siteId } = await liveSite(t);
    await settle(t);
    const before = await written(t);
    await stopSite(getTenantDb(t.tenantId, 'admin'), staff(), { siteId, code: 'fake_shop' });
    const dies = readThen(t, async () => {
      throw new Error('killed');
    });
    await expect(copyChangedSite(context(t, { siteId }, { db: dies }))).rejects.toThrow('killed');
    expect(await written(t)).toEqual(before);
    // The event is still open: the runner delivers it.
    expect(await settle(t)).toEqual([`${SITE_STATE_JOB} done`]);
    expect(await copyOf(t, siteId)).toMatchObject({ status: 'stopped', stoppedCode: 'fake_shop' });
  });

  it('an event that names no site of the tenant writes nothing, for nobody', async () => {
    const theirs = await emptySite(other);
    const before = [await written(t), await written(other)];
    for (const siteId of [theirs, newId(), 'nobody', 7, null]) {
      await copyChangedSite(context(t, { siteId, tenantId: other.tenantId }));
    }
    await copyChangedSite(context(t, []));
    expect([await written(t), await written(other)]).toEqual(before);
  });

  it('two tenants with a site of the same id keep a copy each', async () => {
    const siteId = await emptySite(t);
    await inChange(other, (tx) =>
      tx.query(
        `insert into tenant.sites (tenant_id, id, name, status) values ($1::uuid, $2::uuid, $3, 'paused')`,
        [tx.tenantId, siteId, 'Example Bakery'],
      ),
    );
    await copySiteState(db(), siteId);
    await copySiteState(db(other), siteId);
    expect(await copyOf(t, siteId)).toMatchObject({ status: 'new' });
    expect(await copyOf(other, siteId)).toMatchObject({ status: 'paused' });
  });

  it('ends quietly when the tenant is deleted between reading and writing', async () => {
    const siteId = await emptySite(t);
    const nobody = newId();
    const gone: TenantDb = { tenantId: nobody, read: (fn) => db().read(fn) };
    expect(await readSiteState(gone, siteId)).toMatchObject({ status: 'new' });
    expect(await copySiteState(gone, siteId)).toBe(false);
    expect(
      await platformSql('select 1 from platform.site_states where tenant_id = $1::uuid', [nobody]),
    ).toEqual([]);
  });

  it('copies a closed company’s site no more, and fails for nobody', async () => {
    const one = await tenant();
    const { siteId } = await liveSite(one);
    await settle(one);
    const before = await written(one);
    await pauseSite(db(one), person(), { siteId });
    await setTenantStatus(one.tenantId, 'closed');
    expect(await settle(one)).not.toContain(`${SITE_STATE_JOB} failed`);
    expect(await written(one)).toEqual(before);
  });
});

describe('sites.states', () => {
  it('puts right what a lost event left wrong, and a site that has no copy at all', async () => {
    const one = await tenant();
    const a = await liveSite(one);
    const b = await liveSite(one);
    await settle(one);
    // Changed past the store: no event tells of it.
    await setStatus(one, a.siteId, 'stopped');
    const never = await emptySite(one);
    expect(await settle(one)).toEqual([]);
    expect(await copyOf(one, a.siteId)).toMatchObject({ status: 'live' });
    expect(await copyOf(one, never)).toBeNull();
    const untouched = (await written(one)).filter((r) => String(r.row).includes(b.siteId));

    expect(await daily(one)).toEqual([`${SITE_STATES_JOB} done`]);
    expect(await copyOf(one, a.siteId)).toMatchObject({
      status: 'stopped',
      stoppedCode: 'fake_bank',
    });
    expect(await copyOf(one, never)).toMatchObject({ status: 'new' });
    expect((await written(one)).filter((r) => String(r.row).includes(b.siteId))).toEqual(untouched);
  });

  it('repairs each of the four fields', async () => {
    const one = await tenant();
    const { siteId } = await liveSite(one);
    await settle(one);
    const right = await copyOf(one, siteId);
    for (const wrong of [
      `status = 'paused'`,
      `status = 'stopped', stopped_code = 'fake_shop'`,
      'flagged = true',
      'live_at = null',
      `live_at = live_at + interval '1 second'`,
    ]) {
      await platformSql(
        `update platform.site_states set ${wrong} where tenant_id = $1::uuid and site_id = $2::uuid`,
        [one.tenantId, siteId],
      );
      expect(await copyOf(one, siteId), wrong).not.toEqual(right);
      await repairSiteStates(context(one, {}));
      expect(await copyOf(one, siteId), wrong).toEqual(right);
    }
  });

  it('a run without a difference writes nothing, in the platform or in the tenant', async () => {
    const one = await tenant();
    await liveSite(one);
    await emptySite(one);
    await settle(one);
    await daily(one);
    const before = await written(one);
    expect(before).toHaveLength(2);
    const traces = () =>
      rowsOf(one, 'select count(*)::int as n from tenant.audit_log_v2 where tenant_id = $1::uuid', [
        one.tenantId,
      ]);
    const audit = await traces();
    // `commit` of this context throws, so a change of the tenant would fail the run.
    await repairSiteStates(context(one, {}));
    await repairSiteStates(context(one, {}));
    expect(await written(one)).toEqual(before);
    expect(await traces()).toEqual(audit);
  });

  it('loses to a later reading of the event job that ran meanwhile', async () => {
    const one = await tenant();
    const { siteId } = await liveSite(one);
    await settle(one);
    await setStatus(one, siteId, 'paused');
    const real = db(one);
    let reads = 0;
    const slow: TenantDb = {
      tenantId: real.tenantId,
      read: async (fn) => {
        const answer = await real.read(fn);
        reads += 1;
        // The list, then the two reads of the only site.
        if (reads === 3) {
          await setStatus(one, siteId, 'stopped');
          await copySiteState(real, siteId);
        }
        return answer;
      },
    };
    await repairSiteStates(context(one, {}, { db: slow }));
    expect(reads).toBe(3);
    expect(await copyOf(one, siteId)).toMatchObject({ status: 'stopped' });
  });
});

describe('a company that does not pay', () => {
  it.each([
    ['restricted', 15],
    ['shut', 31],
  ] as const)('%s: both jobs go on', async (stage, days) => {
    const one = await tenant();
    const { siteId } = await liveSite(one);
    await settle(one);
    await setOverdue(one.tenantId, days);
    expect((await platformApi().billing_state(one.tenantId)).stage).toBe(stage);

    await stopSite(getTenantDb(one.tenantId, 'admin'), staff(), { siteId, code: 'fake_bank' });
    expect(await settle(one)).toEqual([`${SITE_STATE_JOB} done`]);
    expect(await copyOf(one, siteId)).toMatchObject({ status: 'stopped' });

    await setStatus(one, siteId, 'paused');
    expect(await daily(one)).toEqual([`${SITE_STATES_JOB} done`]);
    expect(await copyOf(one, siteId)).toMatchObject({ status: 'paused', stoppedCode: null });
  });
});
