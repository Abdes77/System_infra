// The hourly summary (docs/design/part-09.md 2.12; step T09AS10): the job `api_keys.audit` writes
// one audit row per API key and finished hour with calls, never an hour twice, and drops the
// platform rows older than 100 days. Its clock is the test's: two days in the past, so that the
// database's own clock (which the prune goes by) is after every hour written here.
// `commitChange` and `platformApi` are the real ones, watched.
import {
  AUDIT_TABLES,
  commitChange,
  getTenantDb,
  OUTBOX_TABLES,
  platformApi,
  TenantMovedError,
  TenantMovingError,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, purgeTenant, withConn } from '@erp/db/testing';
import { type JobContext, jobByName, registeredSchedules } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { revokeApiKey } from '../../src/api-keys/store.ts';
import { registerServerJobs } from '../../src/index.ts';
import {
  API_KEYS_AUDIT_COMMITS_MAX,
  API_KEYS_AUDIT_JOB,
  apiKeysAuditRun,
  registerApiKeysAuditJob,
} from '../../src/jobs/api-keys-audit.ts';
import { seedTenant } from '../../src/testing.ts';
import { overrideFeatures } from '../permissions/support.ts';
import { tenantSql } from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const watch = vi.hoisted(() => ({
  /** The `api_key.usage` changes handed to `commitChange`. */
  commits: 0,
  /** Runs after each one that landed; a throw is a crash of the run right after it. */
  after: null as (() => void) | null,
  /** The ranges read with `api_key_usage_of`. */
  reads: [] as [Date, Date][],
}));
vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    commitChange: (async (db, change) => {
      if (change.action !== 'api_key.usage') return real.commitChange(db, change);
      watch.commits += 1;
      const result = await real.commitChange(db, change);
      watch.after?.();
      return result;
    }) as typeof real.commitChange,
    platformApi: (...given: Parameters<typeof real.platformApi>) => {
      const api = real.platformApi(...given);
      const of: typeof api.api_key_usage_of = (tenantId, from, to) => {
        watch.reads.push([from, to]);
        return api.api_key_usage_of(tenantId, from, to);
      };
      return { ...api, api_key_usage_of: of };
    },
  };
});

const CASE_MS = 120_000;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** Midnight UTC two days ago. */
const DAY = Math.floor(Date.now() / DAY_MS) * DAY_MS - 2 * DAY_MS;
/** The end of the last finished hour of an ordinary run: 12:00. */
const UNTIL = DAY + 12 * HOUR_MS;
const ORDINARY = new Date(UNTIL + 30 * 60_000);
/** The first run of the next UTC day. */
const MIDNIGHT = new Date(DAY + DAY_MS + 30 * 60_000);
/** The start of the `n`th finished hour before `UNTIL`; 0 is the running one. */
const hour = (n: number): Date => new Date(UNTIL - n * HOUR_MS);

let clock = ORDINARY;
const tenants: string[] = [];

/** A tenant with its own `api.keys` switch, on unless said otherwise. */
async function tenant(on = true): Promise<string> {
  const unique = `ka${newId().replaceAll('-', '').slice(-12)}`;
  const t = await seedTenant({ subdomain: unique, plan: 'standard', users: [`${unique}@ka.test`] });
  tenants.push(t.tenantId);
  await overrideFeatures(t.tenantId, { 'api.keys': on });
  return t.tenantId;
}

/** `count` keys summarised up to `auditedUntil`; their ids, ascending. */
async function keys(
  tenantId: string,
  count: number,
  auditedUntil: Date,
  status: 'active' | 'revoked' = 'active',
): Promise<string[]> {
  const ids = Array.from({ length: count }, () => newId()).sort();
  await tenantSql(
    tenantId,
    `insert into tenant.api_keys
       (tenant_id, id, name, role_id, secret_hash, last4, status, audited_until, created_by)
     select $1::uuid, i, 'Test key', $2::uuid, repeat('ab', 32), 'abcd', $3, $4::timestamptz,
            $2::uuid
       from unnest($5::uuid[]) as i`,
    [tenantId, newId(), status, auditedUntil.toISOString(), ids],
  );
  return ids;
}

const platform = (text: string, params: unknown[]): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'platform', (c) => c.query(text, params));

/** One call of the key in each of these hours. */
async function used(tenantId: string, keyId: string, hours: Date[]): Promise<void> {
  await platform(
    `insert into platform.api_key_hours (tenant_id, key_id, hour, calls)
     select $1::uuid, $2::uuid, h, 1 from unnest($3::timestamptz[]) as h`,
    [tenantId, keyId, hours.map((h) => h.toISOString())],
  );
}

const hourRows = async (tenantId: string): Promise<string[]> =>
  (
    await platform(
      'select hour from platform.api_key_hours where tenant_id = $1::uuid order by hour',
      [tenantId],
    )
  ).map((r) => new Date(r.hour as string).toISOString());

/** Rows of the tenant's own tables, read as the table owner. */
const rowsOf = (tenantId: string, text: string): Promise<Record<string, unknown>[]> =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('select set_config($1, $2, false)', ['app.tenant_id', tenantId]);
    return c.query(text);
  });

interface Entry {
  actor_user_id: string | null;
  actor_staff_id: string | null;
  object_kind: string;
  object_id: string;
  detail: { hour: string; calls: number; errors: number; addresses: string[] };
}

const audit = async (tenantId: string): Promise<Entry[]> =>
  (await rowsOf(
    tenantId,
    AUDIT_TABLES.map(
      (t) => `select id, actor_user_id::text as actor_user_id,
                     actor_staff_id::text as actor_staff_id, object_kind,
                     object_id::text as object_id, detail
                from ${t} where action = 'api_key.usage'`,
    ).join(' union '),
  )) as unknown as Entry[];

/** `<key> <hour>` of every audit row, sorted. */
const written = async (tenantId: string): Promise<string[]> =>
  (await audit(tenantId)).map((e) => `${e.object_id} ${e.detail.hour}`).sort();

const expected = (keyId: string, hours: Date[]): string[] =>
  hours.map((h) => `${keyId} ${h.toISOString()}`);

const auditedUntil = async (tenantId: string, keyId: string): Promise<string> => {
  const [row] = await rowsOf(
    tenantId,
    `select audited_until from tenant.api_keys where id = '${keyId}'`,
  );
  return new Date(row?.audited_until as string).toISOString();
};

/** The job's runs of the tenant, started by its queued topic, until nothing is left to do. */
async function runs(tenantId: string): Promise<string[]> {
  await commitChange(getTenantDb(tenantId), {
    actor: { userId: null, staffId: null, requestId: newId() },
    action: 'test.start',
    object: { kind: 'test', id: newId() },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => {},
    audit: () => ({}),
    events: () => [{ topic: `job.${API_KEYS_AUDIT_JOB}`, payload: {} }],
  });
  const ran = await runJobsUntilIdle({ tenantIds: [tenantId] });
  return ran.filter((r) => r.job === API_KEYS_AUDIT_JOB).map((r) => r.outcome);
}

/** The context of one run, for a run beside another or one that is cut off. */
function context(tenantId: string, signal = new AbortController().signal): JobContext {
  const db = getTenantDb(tenantId);
  return {
    job: API_KEYS_AUDIT_JOB,
    tenantId,
    attempt: 1,
    lastAttempt: false,
    signal,
    db,
    actor: { userId: null, staffId: null, requestId: `job:${newId()}` },
    idempotencyKey: `${API_KEYS_AUDIT_JOB}:${tenantId}:test`,
    commit: (change) => commitChange(db, change),
  };
}

beforeAll(() => {
  resetJobs();
  registerApiKeysAuditJob({ now: () => clock });
});
beforeEach(() => {
  clock = ORDINARY;
  watch.commits = 0;
  watch.after = null;
  watch.reads = [];
});
afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.due where tenant_id = any($1::uuid[])', [tenants]),
  );
  for (const id of tenants) await purgeTenant(id);
  resetJobs();
}, CASE_MS);

describe('api_keys.audit', () => {
  it('is registered on queue bulk, feature api.keys, scheduled every hour', () => {
    resetJobs();
    registerServerJobs();
    expect(jobByName(API_KEYS_AUDIT_JOB)).toMatchObject({ queue: 'bulk', feature: 'api.keys' });
    expect(registeredSchedules().find((s) => s.name === API_KEYS_AUDIT_JOB)).toMatchObject({
      everySeconds: 3600,
    });
    resetJobs();
    registerApiKeysAuditJob({ now: () => clock });
  });

  it(
    'writes one row per key and hour with the sums, a revoked key too',
    async () => {
      const t = await tenant();
      const [live = ''] = await keys(t, 1, hour(10));
      const [revoked = ''] = await keys(t, 1, hour(10), 'revoked');
      const add = platformApi().api_key_usage_add;
      await add(t, live, hour(2), 3, 1, '198.51.100.1');
      await add(t, live, hour(2), 2, 0, '198.51.100.2');
      await add(t, live, hour(1), 1, 0, null);
      await add(t, revoked, hour(2), 4, 4, null);

      expect(await runs(t)).toEqual(['done']);

      const rows = (await audit(t)).sort(
        (a, b) => a.detail.hour.localeCompare(b.detail.hour) || a.detail.calls - b.detail.calls,
      );
      const entry = (object_id: string, detail: Entry['detail']) => ({
        id: expect.any(String),
        actor_user_id: null,
        actor_staff_id: null,
        object_kind: 'api_key',
        object_id,
        detail,
      });
      const h2 = hour(2).toISOString();
      expect(rows).toEqual([
        entry(revoked, { hour: h2, calls: 4, errors: 4, addresses: [] }),
        entry(live, {
          hour: h2,
          calls: 5,
          errors: 1,
          addresses: ['198.51.100.1', '198.51.100.2'],
        }),
        entry(live, { hour: hour(1).toISOString(), calls: 1, errors: 0, addresses: [] }),
      ]);
      expect(await auditedUntil(t, live)).toBe(hour(0).toISOString());
      expect(await auditedUntil(t, revoked)).toBe(hour(1).toISOString());
      const events = await rowsOf(
        t,
        OUTBOX_TABLES.map(
          (table) => `select id, payload from ${table} where topic = 'api_key.usage'`,
        ).join(' union '),
      );
      expect(events.map((e) => (e.payload as { keyId: string }).keyId).sort()).toEqual(
        [live, live, revoked].sort(),
      );
    },
    CASE_MS,
  );

  it(
    'leaves the running hour, and an hour that ended less than five minutes ago',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(10));
      await used(t, key, [hour(1), hour(0)]);

      expect(await runs(t)).toEqual(['done']);
      expect(await written(t)).toEqual(expected(key, [hour(1)]));

      clock = new Date(UNTIL + HOUR_MS + 4 * 60_000);
      await runs(t);
      expect(await written(t)).toEqual(expected(key, [hour(1)]));
      expect(await auditedUntil(t, key)).toBe(hour(0).toISOString());

      clock = new Date(UNTIL + HOUR_MS + 5 * 60_000);
      await runs(t);
      expect(await written(t)).toEqual(expected(key, [hour(1), hour(0)]));
    },
    CASE_MS,
  );

  it(
    'writes nothing more on a second run, or on two runs at once',
    async () => {
      const t = await tenant();
      const ids = await keys(t, 3, hour(10));
      const hours = [hour(5), hour(4), hour(3), hour(2), hour(1)];
      for (const id of ids) await used(t, id, hours);
      const all = ids.flatMap((id) => expected(id, hours)).sort();

      await Promise.all([
        apiKeysAuditRun(context(t), { now: ORDINARY }),
        apiKeysAuditRun(context(t), { now: ORDINARY }),
      ]);
      // Both runs tried hours the other had written, and each was written once.
      expect(watch.commits).toBeGreaterThan(all.length);
      expect(await written(t)).toEqual(all);

      watch.commits = 0;
      expect(await runs(t)).toEqual(['done']);
      expect(watch.commits).toBe(0);
      expect(await written(t)).toEqual(all);
    },
    CASE_MS,
  );

  it(
    'while the workspace moves nothing is written, moved on or pruned; afterwards each hour once',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(10));
      const hours = [hour(3), hour(2), hour(1)];
      await used(t, key, [new Date(DAY - 200 * DAY_MS), ...hours]);
      const setState = (state: string) =>
        withConn('migrator', 'tenant', (c) =>
          c.query('select hosting.set_state($1::uuid, $2::text, $3::text)', [
            t,
            state,
            state === 'moved' ? 'elsewhere' : null,
          ]),
        );
      // `read_only` refuses the write, `moved` the read of the keys already.
      for (const state of ['read_only', 'moved']) {
        await setState(state);
        await expect(apiKeysAuditRun(context(t), { now: ORDINARY })).rejects.toThrow(
          state === 'moved' ? TenantMovedError : TenantMovingError,
        );
      }
      await setState('active');
      expect(await written(t)).toEqual([]);
      expect(await auditedUntil(t, key)).toBe(hour(10).toISOString());
      // The counts stand in the platform's database, which a move leaves where it is.
      expect(await hourRows(t)).toHaveLength(4);

      expect(await runs(t)).toEqual(['done']);
      expect(await written(t)).toEqual(expected(key, hours));
      expect(await hourRows(t)).toEqual(hours.map((h) => h.toISOString()));
    },
    CASE_MS,
  );

  it(
    'a key revoked while its hours are written: it stays revoked and no hour is lost or doubled',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(10));
      const hours = [hour(4), hour(3), hour(2), hour(1)];
      await used(t, key, hours);
      let revoking: Promise<void> | undefined;
      // Sent after the first hour landed, so it meets the writes of the next ones at the row.
      watch.after = () => {
        revoking ??= revokeApiKey(
          getTenantDb(t),
          { userId: newId(), staffId: null, requestId: newId() },
          key,
        );
      };
      await apiKeysAuditRun(context(t), { now: ORDINARY });
      expect(revoking).toBeDefined();
      await revoking;
      expect(await written(t)).toEqual(expected(key, hours));
      expect(await auditedUntil(t, key)).toBe(hour(0).toISOString());
      const row = `select status, version, revoked_at from tenant.api_keys where id = '${key}'`;
      // The hours are no edit: the revoke alone moved the version.
      expect(await rowsOf(t, row)).toMatchObject([
        { status: 'revoked', version: 2, revoked_at: expect.anything() },
      ]);
    },
    CASE_MS,
  );

  it(
    'goes on with the next hour after a run that was cut off after a commit',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(10));
      const hours = [hour(3), hour(2), hour(1)];
      await used(t, key, hours);

      // A crash right after the first commit: the queue's next attempt finishes the rest.
      watch.after = () => {
        watch.after = null;
        throw new Error('the process went away');
      };
      expect(await runs(t)).toEqual(['failed', 'done']);
      expect(watch.commits).toBe(3);
      expect(await written(t)).toEqual(expected(key, hours));

      // The same with the run given up: it writes no further row and asks to go on.
      const u = await tenant();
      const [other = ''] = await keys(u, 1, hour(10));
      await used(u, other, hours);
      const given = new AbortController();
      watch.after = () => given.abort();
      expect(await apiKeysAuditRun(context(u, given.signal), { now: ORDINARY })).toEqual({
        again: { afterSeconds: 0 },
      });
      expect(await written(u)).toEqual(expected(other, [hour(3)]));
      expect(await auditedUntil(u, other)).toBe(hour(2).toISOString());
      watch.after = null;
      await runs(u);
      expect(await written(u)).toEqual(expected(other, hours));
    },
    CASE_MS,
  );

  it(
    'takes several runs for more than 200 hours, and prunes only once none is left',
    async () => {
      const t = await tenant();
      const ids = await keys(t, 10, hour(47));
      const hours = Array.from({ length: 45 }, (_, i) => hour(i + 1));
      for (const id of ids) await used(t, id, hours);
      const old = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 101 * DAY_MS);
      await used(t, ids[0] ?? '', [old]);

      expect(await apiKeysAuditRun(context(t), { now: ORDINARY })).toEqual({
        again: { afterSeconds: 0 },
      });
      const first = (await written(t)).length;
      expect(first).toBeGreaterThan(0);
      expect(first).toBeLessThanOrEqual(API_KEYS_AUDIT_COMMITS_MAX);
      expect(await hourRows(t)).toContain(old.toISOString());

      const outcomes = await runs(t);
      expect(outcomes.length).toBeGreaterThanOrEqual(2);
      expect(outcomes.at(-1)).toBe('done');
      expect(outcomes.slice(0, -1).every((o) => o === 'again')).toBe(true);
      expect(await written(t)).toEqual(ids.flatMap((id) => expected(id, hours)).sort());
      expect(await hourRows(t)).not.toContain(old.toISOString());
    },
    CASE_MS,
  );

  it(
    'writes every hour kept after sleeping 50 days, of a key used today and of one that is not',
    async () => {
      const t = await tenant();
      const slept = hour(50 * 24);
      const [today = '', idle = ''] = await keys(t, 2, slept);
      const ofToday = Array.from({ length: 300 }, (_, i) => hour(1 + i * 4));
      // Nothing of the second key in the last ten days.
      const ofIdle = Array.from({ length: 190 }, (_, i) => hour(10 * 24 + 1 + i * 5));
      // Summarised before it fell asleep: not written again.
      await used(t, idle, [hour(60 * 24)]);
      await used(t, today, ofToday);
      await used(t, idle, ofIdle);

      const outcomes = await runs(t);

      expect(outcomes.length).toBeGreaterThanOrEqual(3);
      expect(await written(t)).toEqual(
        [...expected(today, ofToday), ...expected(idle, ofIdle)].sort(),
      );
    },
    CASE_MS,
  );

  it(
    'loses no hour when a run is cut at the last hour before the 48 hours',
    async () => {
      const t = await tenant();
      // The key that was used today has the smaller id: by hour and id alone it would be written
      // first at the 49th hour, the 200th row would leave the other one's row of that hour behind,
      // and no later run of the day would read it.
      const [today = '', idle = ''] = await keys(t, 2, hour(30 * 24));
      const ofIdle = Array.from({ length: 200 }, (_, i) => hour(49 + i));
      await used(t, idle, ofIdle);
      await used(t, today, [hour(49), hour(1)]);

      await runs(t);

      expect(await written(t)).toEqual(
        [...expected(today, [hour(49), hour(1)]), ...expected(idle, ofIdle)].sort(),
      );
    },
    CASE_MS,
  );

  it(
    'finds the older hours of a key without recent calls in the first run of a UTC day',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(200));
      await used(t, key, [hour(100)]);

      await runs(t);
      expect(await written(t)).toEqual([]);
      expect(watch.reads).toEqual([[hour(48), hour(0)]]);

      watch.reads = [];
      clock = MIDNIGHT;
      await runs(t);
      expect(await written(t)).toEqual(expected(key, [hour(100)]));
      // 100 days up to the start of the day, in windows of at most 35.
      const end = DAY + DAY_MS;
      const at = (days: number) => new Date(end - days * DAY_MS);
      expect(watch.reads).toEqual([
        [at(100), at(65)],
        [at(65), at(30)],
        [at(30), at(0)],
      ]);
    },
    CASE_MS,
  );

  it(
    'costs one read of 48 hours in an ordinary run for a key idle for a year',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(365 * 24));

      expect(await runs(t)).toEqual(['done']);

      expect(watch.reads).toEqual([[hour(48), hour(0)]]);
      expect(watch.commits).toBe(0);
      // No calls: no row, and no move either.
      expect(await auditedUntil(t, key)).toBe(hour(365 * 24).toISOString());
    },
    CASE_MS,
  );

  it(
    'ends at once for a tenant without a key',
    async () => {
      const t = await tenant();
      expect(await runs(t)).toEqual(['done']);
      expect(watch.reads).toEqual([]);
    },
    CASE_MS,
  );

  it(
    'summarises all of 210 keys, the revoked ones too',
    async () => {
      const t = await tenant();
      const ids = [...(await keys(t, 140, hour(10))), ...(await keys(t, 70, hour(10), 'revoked'))];
      for (const id of ids) await used(t, id, [hour(1)]);

      await runs(t);

      expect(await written(t)).toEqual(ids.flatMap((id) => expected(id, [hour(1)])).sort());
    },
    CASE_MS,
  );

  it(
    'drops the rows older than 100 days and keeps the younger ones',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(10));
      const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
      const older = new Date(now - 101 * DAY_MS);
      const younger = new Date(now - 99 * DAY_MS);
      await used(t, key, [older, younger]);

      await runs(t);

      expect(await hourRows(t)).toEqual([younger.toISOString()]);
    },
    CASE_MS,
  );

  it(
    'writes what was counted before the feature went off once it is on again',
    async () => {
      const t = await tenant();
      const [key = ''] = await keys(t, 1, hour(100));
      await used(t, key, [hour(60), hour(3)]);
      await overrideFeatures(t, { 'api.keys': false });

      expect(await runs(t)).toEqual(['skipped']);
      expect(await written(t)).toEqual([]);

      await overrideFeatures(t, { 'api.keys': true });
      expect(await runs(t)).toEqual(['done']);
      expect(await written(t)).toEqual(expected(key, [hour(60), hour(3)]));
    },
    CASE_MS,
  );

  it(
    'does not touch a tenant without the feature',
    async () => {
      const t = await tenant(false);
      const [key = ''] = await keys(t, 1, hour(10));
      const old = new Date(Math.floor(Date.now() / HOUR_MS) * HOUR_MS - 101 * DAY_MS);
      await used(t, key, [old, hour(2)]);

      expect(await runs(t)).toEqual(['skipped']);

      expect(await written(t)).toEqual([]);
      expect(await auditedUntil(t, key)).toBe(hour(10).toISOString());
      expect(await hourRows(t)).toEqual([old.toISOString(), hour(2).toISOString()]);
      expect(watch.reads).toEqual([]);
    },
    CASE_MS,
  );
});
