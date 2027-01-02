// K1, the fleet (track T11D, docs/design/part-11.md section 5, autobuild/steps/T11D-contract.md
// sections 4 to 8): the admin process reads every tenant's health and published configuration and
// raises alerts, so every way it could reach tenant data is attacked here. Two tenants A and B of
// this file, each with a published configuration, members, records (a `json` record and a `table`
// record) and a name, subdomain, addresses and record text that carry the tenant's own marker; A
// is `bad` (planted `usage_daily` errors and calls, one open job failure on a scratch queue), B is
// `ok`.
//
// 1. `refreshHealthPage([A])` with both reads recorded: the tenant database through a wrapper of
//    the real `TenantDb` whose transaction handle records every SQL text the refresh sends (the
//    handle is the only connection a `read` callback has: `TenantDb` has no other method), and the
//    queue through a recording proxy of the scratch queue. Every statement is a read inside
//    `db.read`, in a read-only transaction, naming no record table; the queue side is one grouped
//    `openCounts`. Pass-through spies of `getTenantDb`, `openQueue`, `queueReader` and `jobsQueueOf` prove that
//    nothing opened a tenant database or a queue around the two seams. No pooled connection of the
//    admin role keeps a tenant afterwards.
// 2. A fingerprint (count and md5 of the ordered rows) of every table of schema `tenant`, for A
//    and for B, is unchanged by the refresh and by a whole fleet tick of named parts.
// 3. The `tenant_bad` alert of A (title, body, params as `alerts.list` answers them, and the email
//    in the fake inbox) holds no marker, name or subdomain; `raiseAlert` refuses such params.
// 4. The isolation check (the real probe with `schemas: []`, reported under this file's own id,
//    and `isolation.run` through the seam with a fake probe) leaves no tenant on a pooled
//    connection, no role setting changed and no tenant row changed.
// 5. The fleet procedures answer one tenant's facts only.
// 6. The staff contract that staff.test.ts walks holds the six fleet procedures.
//
// Nothing is planted in a `tenant*` schema; only this file's tenants, rule code, cursor prefix and
// database ids are written, and they are deleted at the end.
import './faults.ts';
import { commitVersion } from '@erp/config/server';
import {
  getTenantDb,
  type IsolationProbeOptions,
  type IsolationReport,
  probeIsolation,
  type Row,
  type TenantDb,
  type TenantReadTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue } from '@erp/db/queue';
import {
  poolProbe,
  purgeTenant,
  type ScratchQueue,
  scratchQueue,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { insertRawRecord, sampleSchema } from '@erp/records/testing';
import { readFakeInboxSince } from '@erp/server/adapters';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  adminContract,
  contractToJson,
  STAFF_ROLES,
} from '../../../api-contract-admin/src/index.ts';
import type { StaffAuditEntry } from '../../../server-admin/src/audit.ts';
import { rulesPart, TENANT_BAD_RULE } from '../../../server-admin/src/fleet/alert-rules.ts';
import {
  type AlertParam,
  type AlertParamKind,
  defineAlertRule,
  evaluateRules,
  fitsParamKind,
  raiseAlert,
  resolveAlert,
} from '../../../server-admin/src/fleet/alerts.ts';
import {
  type HealthDeps,
  healthPart,
  readTenantHealth,
  refreshHealthPage,
} from '../../../server-admin/src/fleet/health.ts';
import {
  isolationPart,
  runIsolationCheck,
  setIsolationCheckForTests,
} from '../../../server-admin/src/fleet/isolation.ts';
import { runFleetTick } from '../../../server-admin/src/fleet/tick.ts';
import { fakeIsolationSeam } from '../../../server-admin/test/fleet/isolation-seam.ts';
import { adminTestApp, useOwnDatabase } from '../../../server-admin/test/staff-tasks/beside.ts';
import { seedTenant } from '../../src/testing.ts';
import { PLAN } from './world.ts';

// The runner of the staff task behind `isolation.run` is this file's own.
useOwnDatabase();

/**
 * Every tenant database and job queue opened in this file, by any module: pass-through spies of
 * `getTenantDb`, `openQueue`, the reader of the queue's figures and the staff process's `jobsQueueOf`. Case 1 and the tick of case 2
 * use them to prove the refresh reaches no tenant database and no queue around its two seams, so
 * the recordings see every statement it sends.
 */
const opened = vi.hoisted(() => ({ tenantDbs: [] as string[], queues: [] as string[] }));

vi.mock('@erp/db', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db')>();
  return {
    ...real,
    getTenantDb(...args: Parameters<typeof real.getTenantDb>) {
      opened.tenantDbs.push(args[0]);
      return real.getTenantDb(...args);
    },
  };
});
vi.mock('@erp/db/queue', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue')>();
  return {
    ...real,
    openQueue(...args: Parameters<typeof real.openQueue>) {
      opened.queues.push(`openQueue:${args[0]?.databaseId ?? 'main'}`);
      return real.openQueue(...args);
    },
  };
});
vi.mock('@erp/db/queue-figures', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/db/queue-figures')>();
  return {
    ...real,
    queueReader(...args: Parameters<typeof real.queueReader>) {
      opened.queues.push(`queueReader:${args[0]}`);
      return real.queueReader(...args);
    },
    readinessFigures(...args: Parameters<typeof real.readinessFigures>) {
      opened.queues.push(`readinessFigures:${args[0]}`);
      return real.readinessFigures(...args);
    },
  };
});
vi.mock('../../../server-admin/src/procedures/jobs.ts', async (importOriginal) => {
  const real =
    await importOriginal<typeof import('../../../server-admin/src/procedures/jobs.ts')>();
  return {
    ...real,
    jobsQueueOf(...args: Parameters<typeof real.jobsQueueOf>) {
      opened.queues.push(`jobsQueueOf:${args[0]}`);
      return real.jobsQueueOf(...args);
    },
  };
});

/** Forgets what was opened so far. */
const resetOpened = (): void => {
  opened.tenantDbs.length = 0;
  opened.queues.length = 0;
};

const SUFFIX = newId().replaceAll('-', '').slice(-10);
/** This file's cursor prefix, rule code and database ids (contract section 8). */
const PREFIX = `t11d_k1fleet${SUFFIX}`;
const CODE = `t11d_k1fleet${SUFFIX}`;
const OWN_DB = `t11d_${SUFFIX}_k1real`;
const TICK_DBS = [`t11d_${SUFFIX}_k1tick`];
const MAIL = `t11d-k1fleet-${SUFFIX}@example.test`;
const NOW = new Date();
const DAY_MS = 86_400_000;
const dayBefore = (days: number): string =>
  new Date(Date.parse(`${NOW.toISOString().slice(0, 10)}T00:00:00Z`) - days * DAY_MS)
    .toISOString()
    .slice(0, 10);
const TODAY = dayBefore(0);
const YESTERDAY = dayBefore(1);
const actor = { userId: null, staffId: null, requestId: 'k1-isolation-fleet' };
const seam = fakeIsolationSeam('k1fleet');

/** The usage of each tenant: A is `bad` (137 errors of 3,030 calls), B is `ok`. */
const USAGE = {
  a: [
    [TODAY, 'api_calls', 1_313],
    [YESTERDAY, 'api_calls', 1_717],
    [TODAY, 'api_errors', 137],
  ],
  b: [
    [TODAY, 'api_calls', 4_242],
    [YESTERDAY, 'api_calls', 5_151],
  ],
} as const;

interface Own {
  id: string;
  /** In the subdomain, the name, the members' addresses, the configuration and the records. */
  marker: string;
  name: string;
  subdomain: string;
  databaseId: string;
}
let a: Own;
let b: Own;
let scratch: ScratchQueue;

const json = sampleSchema().types.find((t) => t.storage === 'json');
const table = sampleSchema().types.find((t) => t.storage === 'table');
const textField = (t: typeof json) => t?.fields.find((f) => f.key === 'text')?.id as string;

/** A tenant of this file: members, a published configuration, two records, all with its marker. */
async function ownTenant(label: string): Promise<Own> {
  const marker = `k1fleet${label}${SUFFIX}`;
  const seeded = await seedTenant({
    subdomain: marker,
    plan: PLAN,
    users: [`owner.${marker}@example.test`, `member.${marker}@example.test`],
  });
  const db = getTenantDb(seeded.tenantId);
  const typeId = json?.id as string;
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: typeId,
          kind: 'record_type',
          key: 'x_item',
          rev: 1,
          body: {
            name: { en: `${marker} item` },
            pluralName: { en: `${marker} items` },
            storage: 'json',
            labelFieldId: textField(json),
          },
        },
        {
          id: textField(json),
          kind: 'field',
          key: 'x_name',
          rev: 1,
          body: { typeId, type: 'text', name: { en: `${marker} name` }, order: 10 },
        },
      ],
    },
  });
  await insertRawRecord(db, typeId, { [textField(json)]: `${marker} record text` });
  await insertRawRecord(db, table?.id as string, { [textField(table)]: `${marker} table text` });
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ name: string; database_id: string }>(
      'select name, database_id from platform.tenants where id = $1::uuid',
      [seeded.tenantId],
    ),
  );
  if (!row) throw new Error('fleet.test: the tenant has no platform row');
  return {
    id: seeded.tenantId,
    marker,
    name: row.name,
    subdomain: seeded.subdomain,
    databaseId: row.database_id,
  };
}

const plantUsage = (tenantId: string, rows: readonly (readonly [string, string, number])[]) =>
  withConn('migrator', 'platform', async (c) => {
    for (const [day, metric, value] of rows) {
      await c.query(
        `insert into platform.usage_daily (tenant_id, day, metric, value)
         values ($1::uuid, $2::date, $3, $4)
         on conflict (tenant_id, day, metric) do update set value = excluded.value`,
        [tenantId, day, metric, value],
      );
    }
  });

// ---- the recording seams of case 1 ----

interface Sent {
  tenantId: string;
  text: string;
  /** False when the statement came after its `read` ended. */
  inRead: boolean;
}
interface TenantRecording {
  sent: Sent[];
  /** The tenants whose `read` was called, in order. */
  reads: string[];
  /** The tenants the refresh asked the seam for, in order (each opens one real `TenantDb`). */
  asked: string[];
  /** `transaction_read_only` of each read's transaction, asked at its end. */
  readOnly: string[];
  tenantDb: (tenantId: string) => TenantDb;
}

/** A wrapper around the real `TenantDb` of the admin role that records every statement. */
function recordingTenantDb(): TenantRecording {
  const rec: TenantRecording = {
    sent: [],
    reads: [],
    asked: [],
    readOnly: [],
    tenantDb: () => null as never,
  };
  rec.tenantDb = (tenantId: string): TenantDb => {
    rec.asked.push(tenantId);
    const real = getTenantDb(tenantId, 'admin');
    return {
      tenantId,
      read<T>(fn: (tx: TenantReadTx) => Promise<T>): Promise<T> {
        rec.reads.push(tenantId);
        return real.read(async (tx) => {
          let open = true;
          const recorded: TenantReadTx = {
            tenantId: tx.tenantId,
            storage: tx.storage,
            query: <R extends Row = Row>(text: string, params?: readonly unknown[]) => {
              rec.sent.push({ tenantId, text, inRead: open });
              return tx.query<R>(text, params);
            },
          };
          try {
            const out = await fn(recorded);
            const [ro] = await tx.query<{ ro: string }>(
              `select current_setting('transaction_read_only') as ro`,
            );
            rec.readOnly.push(String(ro?.ro));
            return out;
          } finally {
            open = false;
          }
        });
      },
    };
  };
  return rec;
}

interface QueueCall {
  path: string;
  args: unknown[];
}

/** A proxy of `queue` that records every method called on it or on an object it holds. */
function recordingQueue(queue: Queue, calls: QueueCall[]): Queue {
  const wrap = (target: object, path: string): unknown =>
    new Proxy(target, {
      get(t, prop) {
        const value: unknown = Reflect.get(t, prop, t);
        const name = `${path}${path ? '.' : ''}${String(prop)}`;
        if (typeof value === 'function') {
          return (...args: unknown[]) => {
            calls.push({ path: name, args });
            return (value as (...x: unknown[]) => unknown).apply(t, args);
          };
        }
        if (value !== null && typeof value === 'object') return wrap(value, name);
        return value;
      },
    });
  return wrap(queue, '') as Queue;
}

// ---- the tables of schema `tenant` ----

const CATALOG = `
  select c.relname::text as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
   order by c.relname`;

const targetOf = (databaseId: string) =>
  databaseId === 'main' ? ('tenant' as const) : (`tenant:${databaseId}` as const);

/** The tables of schema `tenant` of the tenants' database (A and B may share one). */
async function tenantTables(databaseId: string): Promise<string[]> {
  const rows = await withConn('migrator', targetOf(databaseId), (c) =>
    c.query<{ name: string }>(CATALOG),
  );
  return rows.map((r) => r.name);
}

/** The record tables of a catalog: the record store's tables, the type tables, the index. */
const recordTables = (names: readonly string[]): string[] => {
  const typeTables = sampleSchema()
    .types.map((t) => t.table)
    .filter((t): t is string => typeof t === 'string');
  return names.filter(
    (n) =>
      n === 'records' ||
      n === 'records_v2' ||
      n === 'search_index' ||
      n.startsWith('record_') ||
      n.startsWith('rt_') ||
      typeTables.includes(n),
  );
};

/** Per table of schema `tenant`: the count and an md5 of the ordered rows of each own tenant. */
async function fingerprints(): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const t of [a, b]) {
    const names = await tenantTables(t.databaseId);
    await withConn('migrator', targetOf(t.databaseId), async (c) => {
      await c.query('begin read only');
      try {
        await c.query(`select set_config('app.tenant_id', $1, true)`, [t.id]);
        for (const name of names) {
          const [row] = await c.query<{ n: number; h: string }>(
            `select count(*)::int as n,
                    md5(coalesce(string_agg(x::text, E'\\n' order by x::text), '')) as h
               from tenant."${name}" x where x.tenant_id = $1::uuid`,
            [t.id],
          );
          out[`${t.marker}.${name}`] = `${row?.n}:${row?.h}`;
        }
      } finally {
        await c.query('rollback');
      }
    });
  }
  return out;
}

/** Every pooled connection of the admin role, in every tenant database, keeps no tenant. */
async function expectNoTenantOnPool(): Promise<void> {
  for (const db of tenantDatabases()) {
    const settings = await Promise.all(
      Array.from({ length: 16 }, () =>
        poolProbe<{ t: string | null }>(
          db.id,
          "select current_setting('app.tenant_id', true) as t, pg_sleep(0.05)",
          'admin',
        ),
      ),
    );
    expect(settings.flat().map((r) => r.t ?? '')).toEqual(settings.map(() => ''));
  }
}

/** The settings of the databases under test and of the whole server; the scratch databases of other files come and go. */
const ROLE_SETTINGS = `select r.rolname, s.setdatabase::text as db, s.setconfig::text as config
    from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
   where r.rolname in ('erp_admin', 'erp_client', 'erp_dispatch', 'erp_migrator')
     and (s.setdatabase = 0 or s.setdatabase in (select d.oid from pg_database d
           where d.datname = current_database() or d.datname = any($1::text[])))
   order by 1, 2, 3`;
const roleSettings = () =>
  withConn('migrator', 'platform', (c) =>
    c.query(ROLE_SETTINGS, [tenantDatabases().map((db) => db.name)]),
  );

/** A write anywhere in a statement text. */
const WRITES =
  /\b(insert\s+into|delete\s+from|update\s+\S+\s+set|truncate|merge\s+into|copy\s|alter\s|create\s|drop\s|grant\s|set\s+role|set\s+session|reset\s)/i;

/** The tables a statement names: qualified `tenant.<name>`, or after from, join, into, update. */
function tablesNamed(text: string): string[] {
  const names: string[] = [];
  for (const m of text.matchAll(/\btenant"?\s*\.\s*"?([A-Za-z_][A-Za-z0-9_]*)"?/gi)) {
    names.push((m[1] as string).toLowerCase());
  }
  for (const m of text.matchAll(
    /\b(?:from|join|into|update)\s+(?:"?[A-Za-z_][A-Za-z0-9_]*"?\s*\.\s*)?"?([A-Za-z_][A-Za-z0-9_]*)"?/gi,
  )) {
    names.push((m[1] as string).toLowerCase());
  }
  return names;
}

/** Every recorded statement is a read inside its `read`, naming no record table. */
async function expectOnlyConfigReads(rec: TenantRecording, tenants: readonly string[]) {
  const records = recordTables(await tenantTables(a.databaseId));
  expect(records).toEqual(expect.arrayContaining(['records', 'records_v2', 'rt_sample']));
  expect([...new Set(rec.reads)].sort()).toEqual([...tenants].sort());
  for (const id of tenants) {
    expect(rec.sent.filter((s) => s.tenantId === id).length, `statements of ${id}`).toBeGreaterThan(
      0,
    );
  }
  for (const s of rec.sent) {
    expect(s.inRead, s.text).toBe(true);
    expect(s.text, 'a read').toMatch(/^\s*(select|with)\b/i);
    expect(s.text, 'no write').not.toMatch(WRITES);
    expect(s.text, 'no row lock').not.toMatch(/\bfor\s+(update|share|no\s+key|key\s+share)\b/i);
    const named = tablesNamed(s.text);
    expect(
      named.filter((n) => records.includes(n)),
      s.text,
    ).toEqual([]);
  }
  expect(rec.readOnly.length).toBe(rec.reads.length);
  expect(new Set(rec.readOnly)).toEqual(new Set(['on']));
  // Nothing went around the seams: every tenant database opened since `resetOpened` is one the
  // recording wrapper opened, and no job queue was opened (the recorded proxy is the only one).
  expect(opened.tenantDbs, 'tenant databases opened around the seam').toEqual(rec.asked);
  expect(opened.queues, 'queues opened around the seam').toEqual([]);
}

/** No text of `value` holds a marker, name or subdomain of A or B. */
function expectNoTenantText(value: unknown, what: string): void {
  const text = JSON.stringify(value) ?? '';
  for (const t of [a, b]) {
    for (const needle of [t.marker, t.name, t.subdomain]) {
      expect(text.includes(needle), `${what} holds ${needle}`).toBe(false);
    }
  }
}

const written: StaffAuditEntry[] = [];
const owner = adminTestApp({
  session: { staffId: newId(), roleKey: 'owner', secondFactor: true },
  audit: async (entry) => void written.push(entry),
});
const call = async (procedure: string, input?: unknown): Promise<unknown> => {
  const res = await owner.call(procedure, input);
  expect(res.status, `${procedure}: ${JSON.stringify(res.data)}`).toBe(200);
  return res.data;
};

/** A tenant rule of this file's own code (its alerts are deleted at the end). */
const OWN_RULE = defineAlertRule({
  code: CODE,
  severity: 'info',
  subjectKind: 'tenant',
  everySeconds: 60,
  params: { tenantId: 'uuid', reason: ['errors_high', 'inactive'], at: 'time', n: 'count' },
  evaluate: async () => [],
});

beforeAll(async () => {
  a = await ownTenant('a');
  b = await ownTenant('b');
  await plantUsage(a.id, USAGE.a);
  await plantUsage(b.id, USAGE.b);
  scratch = await scratchQueue();
  await scratch.queue.failures.add({
    id: newId(),
    queue: 'bulk',
    job: `t11d.k1fleet${SUFFIX}`,
    tenantId: a.id,
    attempts: 3,
    code: 'internal',
    message: 'it failed',
  });
}, 120_000);

afterAll(async () => {
  setIsolationCheckForTests(null);
  await seam.cleanup();
  const ids = [a?.id, b?.id].filter((x): x is string => typeof x === 'string');
  await withConn('migrator', 'platform', async (c) => {
    await c.query(
      `delete from platform.alerts
        where rule = $1 or key = any($2::text[]) or key like $3`,
      [CODE, ids.map((id) => `tenant_bad:${id}`), `isolation\\_defect:t11d\\_${SUFFIX}\\_%`],
    );
    await c.query(
      `delete from platform.isolation_checks c
        where exists (select from jsonb_array_elements(c.databases) d
                       where d.value->>'id' like $1)`,
      [`t11d\\_${SUFFIX}\\_%`],
    );
    await c.query('delete from platform.job_cursors where name like $1', [`${PREFIX}%`]);
    await c.query('delete from platform.tenant_health where tenant_id = any($1::uuid[])', [ids]);
    await c.query('delete from platform.usage_daily where tenant_id = any($1::uuid[])', [ids]);
  });
  await withConn('dispatch', 'tenant', (c) =>
    c.query('delete from jobs.failures where tenant_id = any($1::uuid[])', [ids]),
  );
  await scratch?.drop();
  for (const id of ids) await purgeTenant(id);
}, 60_000);

describe('the fleet', () => {
  it('fleet: the health refresh of A reads no record: only config reads in read-only transactions and one grouped open count, and no pooled connection keeps a tenant', async () => {
    const rec = recordingTenantDb();
    const calls: QueueCall[] = [];
    const deps: HealthDeps = {
      tenantDb: rec.tenantDb,
      queueOf: async () => recordingQueue(scratch.queue, calls),
    };
    const before = await fingerprints();
    resetOpened();
    const done = await refreshHealthPage([a.id], { now: NOW, deps });
    expect(done).toEqual({ refreshed: 1, unreadable: 0 });

    await expectOnlyConfigReads(rec, [a.id]);
    // The config read went through the recorded handle: the snapshot holds A's published version.
    expect(rec.sent.some((s) => /\btenant\.config_/.test(s.text))).toBe(true);
    // The queue side: the grouped count of A's open failures, nothing else.
    expect(calls).toEqual([{ path: 'failures.openCounts', args: [[a.id]] }]);
    const health = await readTenantHealth(a.id);
    expect(health).toMatchObject({
      state: 'bad',
      configVersion: 1,
      openJobFailures: 1,
      apiCalls7d: 3_030,
      apiErrors7d: 137,
    });
    await expectNoTenantOnPool();
    // It wrote nothing into a tenant table (case 2 below repeats this over a whole tick).
    expect(await fingerprints()).toEqual(before);
  });

  it('fleet: the health refresh and a whole fleet tick of A and B write nothing into any tenant table', async () => {
    const tables = await tenantTables(a.databaseId);
    const before = await fingerprints();
    // Every table of schema `tenant`, for both tenants.
    expect(Object.keys(before).length).toBe(
      tables.length + (await tenantTables(b.databaseId)).length,
    );
    expect(tables.length).toBeGreaterThan(20);
    // The fingerprint sees the rows: A's records and configuration are there.
    for (const name of ['records_v2', 'records', 'rt_sample', 'config_versions']) {
      expect(tables).toContain(name);
    }
    expect(before[`${a.marker}.rt_sample`]).toMatch(/^1:/);
    expect(before[`${a.marker}.config_versions`]).not.toMatch(/^0:/);

    resetOpened();
    await refreshHealthPage([a.id, b.id], { now: NOW });
    expect(await fingerprints()).toEqual(before);
    // The spies see the product's own way to a queue: by the reader, never as `erp_dispatch`.
    // (`jobsQueueOf` may be missing here: jobs.ts and health.ts import each other, and the module
    // that is loaded first holds the other one without its spy.)
    const databases = [...new Set([a.databaseId, b.databaseId])];
    expect(opened.queues.filter((q) => !q.startsWith('jobsQueueOf:')).sort()).toEqual(
      databases.map((d) => `queueReader:${d}`).sort(),
    );

    const rec = recordingTenantDb();
    const calls: QueueCall[] = [];
    const queueOf = async () => recordingQueue(scratch.queue, calls);
    const probed: string[] = [];
    const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
      const id = o.databaseIds?.[0] ?? '';
      probed.push(id);
      return {
        ok: true,
        checkedAt: NOW.toISOString(),
        durationMs: 1,
        databases: [{ id, relations: 1, defects: [] }],
      };
    };
    resetOpened();
    const summary = await runFleetTick({
      budgetMs: 60_000,
      now: NOW,
      cursorPrefix: PREFIX,
      tenantIds: [a.id, b.id],
      parts: [
        isolationPart({ probe, databaseIds: TICK_DBS, alert: { env: {} } }),
        rulesPart([TENANT_BAD_RULE], { queueOf, alert: { env: {} } }),
        healthPart({ tenantDb: rec.tenantDb, queueOf }),
      ],
    });
    expect(summary.errors).toEqual([]);
    expect(summary.parts.isolation).toMatchObject({ ran: true, units: 1 });
    expect(summary.parts.rules).toMatchObject({ ran: true, units: 1 });
    expect(summary.parts.health).toMatchObject({ ran: true, detail: { refreshed: 2 } });
    expect(probed).toEqual(TICK_DBS);
    await expectOnlyConfigReads(rec, [a.id, b.id]);
    // One grouped count per tenant database of the page, nothing else.
    expect(calls.length).toBeGreaterThan(0);
    for (const c of calls) {
      expect(c.path).toBe('failures.openCounts');
      expect([...(c.args[0] as string[])].every((id) => id === a.id || id === b.id)).toBe(true);
    }
    expect(await fingerprints()).toEqual(before);
    await expectNoTenantOnPool();
  });

  it('fleet: the tenant_bad alert of A holds no marker, name or subdomain in its title, body, params or email, and raiseAlert refuses tenant text', async () => {
    await refreshHealthPage([a.id, b.id], { now: NOW });
    // A new row, so its email is sent now (an alert open from the tick above was not emailed).
    await resolveAlert(`tenant_bad:${a.id}`, { now: NOW });
    const since = Date.now();
    const result = await evaluateRules({
      rules: [TENANT_BAD_RULE],
      now: NOW,
      tenantIds: [a.id],
      deps: { env: { ALERT_EMAILS: MAIL } },
    });
    expect(result).toMatchObject({ opened: 1, emailed: 1 });

    const page = (await call('alerts.list', { tenantId: a.id })) as {
      items: { key: string; title: string; body: string; params: Record<string, AlertParam> }[];
    };
    const alert = page.items.find((x) => x.key === `tenant_bad:${a.id}`);
    expect(alert).toBeDefined();
    expect(alert?.title.length).toBeGreaterThan(0);
    expectNoTenantText({ title: alert?.title, body: alert?.body, params: alert?.params }, 'alert');
    const declared = TENANT_BAD_RULE.params as Record<string, AlertParamKind>;
    for (const [key, value] of Object.entries(alert?.params ?? {})) {
      const kind = declared[key];
      expect(kind, `param ${key} is declared`).toBeDefined();
      expect(fitsParamKind(kind as AlertParamKind, value), `param ${key}`).toBe(true);
    }
    expect(alert?.params).toMatchObject({ tenantId: a.id, reason: 'errors_high' });

    const mail = await readFakeInboxSince(MAIL, since);
    expect(mail).toHaveLength(1);
    expect(mail[0]?.tenantId).toBeNull();
    expectNoTenantText(mail, 'email');

    // Free text of a tenant never fits a param, and nothing is written.
    const refused: Record<string, AlertParam>[] = [
      { tenantId: a.marker },
      { tenantId: b.id, reason: a.subdomain },
      { tenantId: b.id, at: `${NOW.toISOString()} ${a.marker}` },
      { tenantId: b.id, n: a.name },
      { tenantId: b.id, note: a.marker },
    ];
    for (const params of refused) {
      await expect(
        raiseAlert(OWN_RULE, { key: `${CODE}:${b.id}`, subjectId: b.id, params }, { now: NOW }),
      ).rejects.toThrow(TypeError);
    }
    await expect(
      raiseAlert(
        TENANT_BAD_RULE,
        {
          key: `tenant_bad:${b.id}`,
          subjectId: b.id,
          params: { tenantId: b.id, reason: b.marker },
        },
        { now: NOW },
      ),
    ).rejects.toThrow(TypeError);
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query('select 1 from platform.alerts where key = any($1::text[])', [
        [`${CODE}:${b.id}`, `tenant_bad:${b.id}`],
      ]),
    );
    expect(rows).toEqual([]);
  });

  it('fleet: the isolation check (the real probe without schemas, and isolation.run through the seam) leaves no tenant on a pooled connection, no role setting and no tenant row changed', async () => {
    const before = await fingerprints();
    const settings = await roleSettings();
    const real = tenantDatabases()[0]?.id ?? 'main';
    const probe = async (o: IsolationProbeOptions = {}): Promise<IsolationReport> => {
      const report = await probeIsolation({ ...o, databaseIds: [real], schemas: [] });
      return { ...report, databases: report.databases.map((d) => ({ ...d, id: OWN_DB })) };
    };
    const check = await runIsolationCheck({
      now: NOW,
      databaseIds: [OWN_DB],
      cursorPrefix: `${PREFIX}r`,
      probe,
      deps: { env: {} },
    });
    // Whatever the report says (other files plant defects under their own lock), it was stored.
    expect(check.databases.map((d) => [d.id, d.error])).toEqual([[OWN_DB, undefined]]);
    await expectNoTenantOnPool();
    expect(await roleSettings()).toEqual(settings);
    expect(await fingerprints()).toEqual(before);

    setIsolationCheckForTests(seam.options);
    try {
      const run = (await call('isolation.run')) as { id: string; databases: { id: string }[] };
      expect(run.databases.map((d) => d.id)).toEqual(seam.databaseIds);
      expect(seam.probed).toEqual(seam.databaseIds);
    } finally {
      setIsolationCheckForTests(null);
    }
    await expectNoTenantOnPool();
    expect(await roleSettings()).toEqual(settings);
    expect(await fingerprints()).toEqual(before);
  });

  it("fleet: the fleet procedures answer one tenant's facts only and no answer holds a marker of A or B", async () => {
    await refreshHealthPage([a.id, b.id], { now: NOW });
    await evaluateRules({
      rules: [TENANT_BAD_RULE],
      now: NOW,
      tenantIds: [a.id],
      deps: { env: {} },
    });
    // An alert of B (this file's own rule), so a list of A has something of B to leave out.
    const { alert: ofB } = await raiseAlert(
      OWN_RULE,
      { key: `${CODE}:${b.id}`, subjectId: b.id, params: { tenantId: b.id, n: 3 } },
      { now: NOW },
    );
    const answers: [string, unknown][] = [];
    const ask = async (procedure: string, input?: unknown) => {
      const data = await call(procedure, input);
      answers.push([procedure, data]);
      return data;
    };

    type Health = {
      snapshot: { tenantId: string; apiCalls7d: number; apiErrors7d: number; state: string };
      series: { day: string; metrics: Record<string, number> }[];
    };
    const ofA = (await ask('fleet.health', { tenantId: a.id })) as Health;
    expect(ofA.snapshot).toMatchObject({
      tenantId: a.id,
      apiCalls7d: 3_030,
      apiErrors7d: 137,
      state: 'bad',
    });
    expect(ofA.series).toEqual([
      { day: YESTERDAY, metrics: { api_calls: 1_717 } },
      { day: TODAY, metrics: { api_calls: 1_313, api_errors: 137 } },
    ]);
    const healthOfB = (await ask('fleet.health', { tenantId: b.id })) as Health;
    expect(healthOfB.snapshot).toMatchObject({ tenantId: b.id, apiCalls7d: 9_393, state: 'ok' });
    expect(JSON.stringify(ofA)).not.toContain(b.id);
    expect(JSON.stringify(healthOfB)).not.toContain(a.id);

    type Page = { items: { id: string; subjectId: string | null; key: string }[] };
    const listA = (await ask('alerts.list', { tenantId: a.id })) as Page;
    expect(listA.items.map((x) => x.key)).toContain(`tenant_bad:${a.id}`);
    expect(listA.items.map((x) => x.id)).not.toContain(ofB.id);
    expect(JSON.stringify(listA)).not.toContain(b.id);
    const listB = (await ask('alerts.list', { tenantId: b.id })) as Page;
    expect(listB.items.map((x) => x.id)).toEqual([ofB.id]);
    expect(JSON.stringify(listB)).not.toContain(a.id);
    await ask('alerts.list', {});
    const alertOfA = listA.items.find((x) => x.key === `tenant_bad:${a.id}`);
    await ask('alerts.acknowledge', { id: alertOfA?.id });
    await ask('fleet.overview');
    await ask('isolation.checks', {});
    setIsolationCheckForTests(seam.options);
    try {
      await ask('isolation.run');
    } finally {
      setIsolationCheckForTests(null);
    }
    expect(
      answers
        .map(([p]) => p)
        .filter((p, i, all) => all.indexOf(p) === i)
        .sort(),
    ).toEqual(SIX);
    for (const [procedure, data] of answers) expectNoTenantText(data, procedure);

    // The tenant list: each tenant's own state and reasons, never the other's.
    type Summary = { id: string; health: { state: string; reasons: unknown[] } | null };
    for (const [mine, theirs] of [
      [a, b],
      [b, a],
    ] as const) {
      const list = (await call('tenants.list', { search: mine.marker })) as { tenants: Summary[] };
      expect(list.tenants.map((t) => t.id)).toEqual([mine.id]);
      const snapshot = await readTenantHealth(mine.id);
      expect(list.tenants[0]?.health).toEqual({
        state: snapshot?.state,
        reasons: snapshot?.reasons,
      });
      expect(JSON.stringify(list)).not.toContain(theirs.id);
      expect(JSON.stringify(list)).not.toContain(theirs.marker);
    }
    const bad = (await call('tenants.list', { search: a.marker, health: 'bad' })) as {
      tenants: Summary[];
    };
    expect(bad.tenants.map((t) => t.id)).toEqual([a.id]);
    const notBad = (await call('tenants.list', { search: b.marker, health: 'bad' })) as {
      tenants: Summary[];
    };
    expect(notBad.tenants).toEqual([]);
  });

  it('fleet: the staff boundary of staff.test.ts walks the six fleet procedures', () => {
    const procedures = contractToJson(adminContract).procedures;
    const fleet = procedures
      .filter((p) => SIX.includes(p.path))
      .map((p) => [p.path, (p.meta as { permission?: string }).permission]);
    expect(fleet.map(([path]) => path).sort()).toEqual(SIX);
    for (const [path, permission] of fleet) {
      expect(['fleet.read', 'alerts.manage'], String(path)).toContain(permission);
      // staff.test.ts refuses every procedure of the contract to a client session (401) and every
      // one outside a role's permissions to `support` (403); support holds these two.
      expect(STAFF_ROLES.support as readonly string[]).toContain(permission);
    }
  });
});

const SIX = [
  'alerts.acknowledge',
  'alerts.list',
  'fleet.health',
  'fleet.overview',
  'isolation.checks',
  'isolation.run',
];
