// Nothing of a profile is kept longer than 28 days (Q41.2304): every case of step TADQS06, the job
// `advertising.business-profile.clean` started by its schedule and run by the runner, and what a
// reader is given. Rows of day 29 in every table: `day-29.test.ts`.
import { commitChange } from '@erp/db';
import type { Queue } from '@erp/db/queue';
import { type ScratchQueue, scratchQueue, withConn } from '@erp/db/testing';
import {
  type JobContext,
  jobByName,
  registeredJobs,
  registeredSchedules,
  runJob,
  runSchedules,
  syncSchedules,
} from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LIFECYCLE_HOURLY } from '../../../../server-admin/src/lifecycle/index.ts';
import { signInStaff, staffApp } from '../../../../server-admin/src/testing.ts';
import { setEgressForTests } from '../../../src/adapters/egress.ts';
import {
  BUSINESS_PROFILE_CLEAN_JOB,
  cleanBusinessProfile,
} from '../../../src/advertising/business-profile/clean-job.ts';
import { BUSINESS_PROFILE_FORGOTTEN } from '../../../src/advertising/business-profile/copies.ts';
import { readBusinessProfile } from '../../../src/advertising/business-profile/read-job.ts';
import { readFresh } from '../../../src/advertising/business-profile/store.ts';
import { googleBusiness } from '../../../src/connectors/index.ts';
import { registerServerJobs } from '../../../src/jobs/index.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { casesOf, type ProfileRow, type RunAttack } from './cases/cases.ts';
import { connectBusinessProfile, type FakeGoogle, startFakeGoogle } from './fake-google.ts';
import {
  actor,
  answered,
  type Columns,
  closeByBilling,
  columnsOf,
  contextOf,
  expectRow,
  type ProfileTenant,
  profileTenant,
  putRow,
  removeRow,
  STORED,
  setConnectedAt,
  setUnpaid,
  statusOf,
  written,
} from './support.ts';

const NOW = '2027-03-01T09:00:00.000Z';
const DAY = 86_400_000;
const daysBefore = (days: number, from = NOW) =>
  new Date(Date.parse(from) - days * DAY).toISOString();

let google: FakeGoogle;
let a: ProfileTenant;
let connectionId: string;
/** The tenants whose id names a cursor of the hourly part. */
const closedByBilling = new Set<string>();

const requests = () => google.vendor.requests.length;
const rowOf = async (t = a) => (await columnsOf(t.tenantId)) as Columns;
const forgotten = (t = a) => written(t.tenantId, 'audit', BUSINESS_PROFILE_FORGOTTEN);
const connect = async (t: ProfileTenant, at: string | null) => {
  const { connectionId: id } = await connectBusinessProfile(t.db, actor, google);
  await setConnectedAt(t.tenantId, id, at);
  return id;
};
const billingCloses = async (t: ProfileTenant) => {
  closedByBilling.add(t.tenantId);
  await closeByBilling(t.tenantId);
};
const clean = (at = NOW, t = a, signal?: AbortSignal, commit?: JobContext['commit']) =>
  cleanBusinessProfile(
    contextOf(t, commit ?? ((change) => commitChange(t.db, change)), undefined, signal),
    () => new Date(at),
  );

/** Facts of 29 days ago, in `ready`. */
const old: ProfileRow = {
  state: 'ready',
  location_id: '4711000000000000001',
  candidates: null,
  more: false,
  listed_at: null,
  facts: 'stored',
  read_at: daysBefore(29),
  next_read_at: daysBefore(22),
  asked_at: null,
  tried_at: daysBefore(29),
  missing_at: null,
  error_code: null,
};

beforeAll(async () => {
  google = await startFakeGoogle();
  google.vendor.stubClientEnv(googleBusiness);
  setEgressForTests(google.vendor.gate);
  a = await profileTenant();
  connectionId = await connect(a, daysBefore(30));
}, 60_000);

beforeEach(() => google.clear());

afterAll(async () => {
  await withConn('migrator', 'platform', (c) =>
    c.query('delete from platform.job_cursors where name = any($1::text[])', [
      [...closedByBilling].map((id) => `test-${id}.business-profiles`),
    ]),
  );
  vi.unstubAllEnvs();
  resetJobs();
  setEgressForTests(null);
  await google?.close();
});

describe('the cases of the table', () => {
  for (const c of casesOf('TADQS06')) {
    if (!('line' in c)) continue;
    it(`${c.line} [${c.id}] ${c.title}`, async () => {
      await setConnectedAt(a.tenantId, connectionId, c.connected_at);
      await overrideFeatures(a.tenantId, { 'advertising.business_profile': !c.key_off });
      await putRow(a.tenantId, connectionId, c.row);
      const before = await rowOf();
      const audit = (await forgotten()).length;
      await clean(c.now);
      const row = await rowOf();
      expect(requests()).toBe(c.expect.requests);
      if (c.expect.unchanged) {
        expect(row).toEqual(before);
        expect(await forgotten()).toHaveLength(audit);
        return;
      }
      if (c.expect.row) expectRow(row, c.expect.row, null);
      expect(row.version).toBe(before.version + 1);
      // Nothing else of the row changes.
      const free = ['state', 'error_code', 'facts', 'candidates', 'tried_at'];
      const rest = (columns: Columns) =>
        Object.entries(columns).filter(
          ([name]) => ![...free, 'version', 'updated_at'].includes(name),
        );
      expect(rest(row)).toEqual(rest(before));
      if (c.line === 'T4') expect(row.tried_at).toBe(before.tried_at);
      expect((await forgotten()).slice(audit).map((entry) => entry.detail)).toEqual([
        { all: false, rows: { ads_business_profiles: 1 } },
      ]);
      // A second run finds nothing.
      await clean(c.now);
      expect(await rowOf()).toEqual(row);
      expect(await forgotten()).toHaveLength(audit + 1);
    });
  }
});

describe('attacks', () => {
  const isRun = (c: { given?: unknown }): c is RunAttack => 'given' in c;
  const close = async (tenantId: string) => {
    const owner = await signInStaff('owner');
    const res = await staffApp().call('tenants.close', { tenantId }, owner.cookie);
    expect(res.status, JSON.stringify(res.data)).toBe(200);
  };
  for (const c of casesOf('TADQS06').filter(isRun)) {
    it(`[${c.id}] ${c.title}`, async () => {
      const { given, expect: expected } = c;
      const at = () => new Date(given.now);
      // A closing ends a tenant for good: each case has its own.
      const tenants: Partial<Record<'A' | 'B', ProfileTenant>> = {};
      for (const name of ['A', 'B'] as const) {
        const tenant = given.tenants[name];
        if (tenant === undefined) continue;
        const t = await profileTenant();
        tenants[name] = t;
        await putRow(t.tenantId, await connect(t, tenant.connected_at), tenant.row);
        if (tenant.key_off) {
          await overrideFeatures(t.tenantId, { 'advertising.business_profile': false });
        }
      }
      const A = tenants.A as ProfileTenant;
      const before = tenants.B && (await columnsOf(tenants.B.tenantId));
      google.clear();
      const act = async (does: string | undefined) => {
        if (does === 'tenants.close') await close(A.tenantId);
        else if (does === 'platform_api.billing_advance') await billingCloses(A);
        else if (does === BUSINESS_PROFILE_CLEAN_JOB) await clean(given.now, A);
        else throw new Error(`no way to do ${does}`);
      };
      if (given.run === 'A') {
        for (const answer of given.answers ?? []) {
          if ('code' in answer) throw new Error('no such answer in these cases');
          expect(answered(answer)).not.toBeNull();
          google.next(answer);
        }
        google.onRequest = async ({ nth }) => {
          if (nth === given.meanwhile?.while_request) await act(given.meanwhile.does);
        };
        const ctx = contextOf(A, (change) => commitChange(A.db, change));
        expect(await readBusinessProfile(ctx, at)).toBeUndefined();
      } else {
        await act(given.act);
      }
      if (given.act !== BUSINESS_PROFILE_CLEAN_JOB) {
        expect(await statusOf(A.tenantId)).toBe('closed');
      }
      if (given.then_runs === 'lifecycle_hourly') {
        // `billing_advance` knows no profile: the row is still there.
        expect(await columnsOf(A.tenantId)).not.toBeNull();
        const report = await LIFECYCLE_HOURLY.businessProfiles?.({
          now: at(),
          left: () => 60_000,
          cursorPrefix: `test-${A.tenantId}`,
          tenantIds: Object.values(tenants).map((t) => t.tenantId),
        });
        expect(report).toMatchObject({ units: 1, detail: { looked: 1, forgotten: 1 } });
      }

      expect(requests()).toBe(expected.requests);
      for (const [name, want] of Object.entries(expected.tenants)) {
        const row = await columnsOf((tenants[name as 'A' | 'B'] as ProfileTenant).tenantId);
        if (want === null) expect(row).toBeNull();
        else if (want === 'unchanged') expect(row).toEqual(before);
        else if (typeof want === 'string') throw new Error(`no way to look at ${want}`);
        else expectRow(row as Columns, want, null);
      }
    }, 60_000);
  }
});

describe('a trial that the billing closes', () => {
  it('while its reading job waits for Google: the hourly part deletes, the job brings nothing back', async () => {
    const [closing, open] = [await profileTenant(), await profileTenant()];
    const due = { ...old, read_at: daysBefore(7), tried_at: daysBefore(7) };
    for (const t of [closing, open]) {
      await putRow(t.tenantId, await connect(t, daysBefore(20)), due);
    }
    const ofOpen = await rowOf(open);
    google.clear();
    const held = google.hold('get_location');
    const running = readBusinessProfile(
      contextOf(closing, (change) => commitChange(closing.db, change)),
      () => new Date(NOW),
    );
    await held.reached;
    await billingCloses(closing);
    expect(await statusOf(closing.tenantId)).toBe('closed');
    const hourly = () =>
      LIFECYCLE_HOURLY.businessProfiles?.({
        now: new Date(NOW),
        left: () => 60_000,
        cursorPrefix: `test-${closing.tenantId}`,
        tenantIds: [closing.tenantId, open.tenantId],
      });
    expect(await hourly()).toMatchObject({ units: 1, detail: { looked: 1 } });
    held.release();
    expect(await running).toBeUndefined();
    expect(await columnsOf(closing.tenantId)).toBeNull();
    expect(await rowOf(open)).toEqual(ofOpen);
  }, 60_000);
});

describe('a run', () => {
  it('makes one query and no change while nothing is too old', async () => {
    let reads = 0;
    const db = {
      tenantId: a.tenantId,
      read: ((fn) => {
        reads += 1;
        return a.db.read(fn);
      }) as typeof a.db.read,
    };
    const refuse = () => Promise.reject(new Error('a change was made'));
    await putRow(a.tenantId, connectionId, { ...old, read_at: daysBefore(27) });
    await clean(NOW, { ...a, db }, undefined, refuse);
    await removeRow(a.tenantId);
    await clean(NOW, { ...a, db }, undefined, refuse);
    expect(reads).toBe(2);
  });

  it('that is cut off deletes nothing', async () => {
    await putRow(a.tenantId, connectionId, old);
    const before = await rowOf();
    await expect(clean(NOW, a, AbortSignal.abort())).rejects.toThrow('cut off');
    expect(await rowOf()).toEqual(before);
  });

  it('that finds the row gone at its change writes nothing', async () => {
    await putRow(a.tenantId, connectionId, old);
    const audit = (await forgotten()).length;
    await clean(NOW, a, undefined, async (change) => {
      await removeRow(a.tenantId);
      return commitChange(a.db, change);
    });
    expect(await columnsOf(a.tenantId)).toBeNull();
    expect(await forgotten()).toHaveLength(audit);
  });

  it('that the database refuses throws the code alone', async () => {
    await putRow(a.tenantId, connectionId, old);
    const before = await rowOf();
    const error = await clean(NOW, a, undefined, (change) =>
      commitChange(a.db, {
        ...change,
        async apply(tx) {
          await tx.query(`update tenant.ads_business_profiles set state = 'lost'`);
          return change.apply(tx);
        },
      }),
    ).catch((thrown: unknown) => thrown);
    expect(error).toMatchObject({ code: '23514' });
    const all = Object.getOwnPropertyNames(error).map((name) =>
      String(Reflect.get(error as object, name)),
    );
    expect(all.join('\n')).not.toContain('Zeppelin');
    expect(await rowOf()).toEqual(before);
  });
});

describe('what a reader is given', () => {
  const candidates = { items: [{ id: '1', title: 'x', city: null, verified: true }], cursor: null };
  const list: ProfileRow = {
    ...old,
    state: 'choose',
    location_id: null,
    facts: null,
    read_at: null,
    candidates,
    listed_at: daysBefore(1),
  };
  const fresh = async (row: ProfileRow, connectedAt: string) => {
    await setConnectedAt(a.tenantId, connectionId, connectedAt);
    await putRow(a.tenantId, connectionId, row);
    const { facts, candidates: found } = (await readFresh(a.db, new Date(NOW))) ?? {};
    return { facts, candidates: found };
  };
  const minute = 1 / 1_440;

  it('is facts and candidates only while they are younger than 28 days', async () => {
    const signedIn = daysBefore(40);
    expect(await fresh({ ...old, read_at: daysBefore(28 - minute) }, signedIn)).toEqual({
      facts: STORED,
      candidates: null,
    });
    const nothing = { facts: null, candidates: null };
    expect(await fresh({ ...old, read_at: daysBefore(28) }, signedIn)).toEqual(nothing);
    expect(await fresh({ ...list, listed_at: daysBefore(28 - minute) }, signedIn)).toEqual({
      facts: null,
      candidates,
    });
    expect(await fresh({ ...list, listed_at: daysBefore(28) }, signedIn)).toEqual(nothing);
  });

  it('is nothing that is older than the sign-in, and no facts of a failed read', async () => {
    const nothing = { facts: null, candidates: null };
    const at = daysBefore(1);
    expect((await fresh({ ...old, read_at: at }, at)).facts).toEqual(STORED);
    expect(await fresh({ ...old, read_at: at }, daysBefore(1 - minute))).toEqual(nothing);
    expect(await fresh(list, daysBefore(1 - minute))).toEqual(nothing);
    const failed = { ...old, state: 'failed', error_code: 'http_400', read_at: at } as const;
    expect(await fresh(failed, daysBefore(2))).toEqual(nothing);
    await removeRow(a.tenantId);
    expect(await readFresh(a.db, new Date(NOW))).toBeNull();
  });
});

describe('the registered job', () => {
  let scratch: ScratchQueue;
  let queue: Queue;

  beforeAll(async () => {
    resetJobs();
    registerServerJobs();
    scratch = await scratchQueue({ retryDelay: 0 });
    queue = scratch.queue;
  }, 60_000);

  afterAll(async () => {
    await withConn('dispatch', 'tenant', (c) =>
      c.query('delete from jobs.schedules where name = $1', [BUSINESS_PROFILE_CLEAN_JOB]),
    );
    await scratch?.drop();
  }, 30_000);

  it('is on the queue `bulk` with the key `core`, every day, once', () => {
    registerServerJobs();
    const job = jobByName(BUSINESS_PROFILE_CLEAN_JOB);
    expect(job).toMatchObject({ queue: 'bulk', feature: 'core' });
    expect(registeredJobs().filter((j) => j.name === BUSINESS_PROFILE_CLEAN_JOB)).toEqual([job]);
    expect(registeredSchedules().filter((s) => s.job === job)).toMatchObject([
      { name: BUSINESS_PROFILE_CLEAN_JOB, everySeconds: 86_400 },
    ]);
  });

  // Started by the schedule and run by the runner: when those ask for the billing stage, a job that
  // does not say that it runs in every stage turns this red (`account: 'records'`).
  it.each([
    ['restricted', 20],
    ['shut', 400],
  ])(
    'its schedule deletes in an account that is %s',
    async (state, overdue) => {
      const t = await profileTenant();
      const real = (days: number) => daysBefore(days, new Date().toISOString());
      await putRow(t.tenantId, await connect(t, real(40)), {
        ...old,
        read_at: real(29),
        tried_at: real(29),
        next_read_at: real(22),
      });
      await overrideFeatures(t.tenantId, { 'advertising.business_profile': false });
      expect(await setUnpaid(t.tenantId, { overdue })).toBe(state);

      const scope = { scheduleNames: [BUSINESS_PROFILE_CLEAN_JOB] };
      await syncSchedules(queue, scope);
      await withConn('dispatch', 'tenant', (c) =>
        c.query(
          `update jobs.schedules set next_run_at = now() - interval '1 second' where name = $1`,
          [BUSINESS_PROFILE_CLEAN_JOB],
        ),
      );
      expect(await runSchedules(queue, { ...scope, tenantIds: [t.tenantId] })).toMatchObject({
        claimed: 1,
        sent: 1,
      });
      const outcomes: string[] = [];
      for (const job of await queue.fetch('bulk', { batchSize: 10 })) {
        expect(job.data).toMatchObject({ job: BUSINESS_PROFILE_CLEAN_JOB, tenantId: t.tenantId });
        outcomes.push(await runJob(job, { queue }));
      }
      expect(outcomes).toEqual(['done']);
      expect(await rowOf(t)).toMatchObject({ state: 'failed', error_code: 'expired', facts: null });
    },
    60_000,
  );
});
