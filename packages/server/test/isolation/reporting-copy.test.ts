// K1, the reporting copy of track TS9A (design part-32 5.1; autobuild SPEC Q32.5): every way the
// copy could let one tenant reach another's rows, write, or keep a tenant on a pooled connection
// has a case here, numbered `TS9A case <n>:`. The cases that need only @erp/db live here too, so
// `pnpm kpi:k1` runs them (docs/DECISIONS.md, TS9AS05). The stand-in for the copy is the tenant
// database itself under this file's one `application_name` (`reportingStandInEnv`), so a read
// shows which pool ran it; its URL is built at run time, never named here. Tenants A and B are made
// the way the product makes them, with the same type and role ids (two tenants on one template),
// and their records are written through the API, so B's rows are present in every case.
import './faults.ts';
import { commitVersion } from '@erp/config/server';
import {
  type Change,
  commitChange,
  failEvent,
  getTenantDb,
  markEventDone,
  reportingState,
  setTenantWorkLimit,
  settleEvents,
  TenantBusyError,
  type TenantReadTx,
  TransactionTimeoutError,
  tenantWorkInUse,
} from '@erp/db';
import { newId } from '@erp/db/id';
import {
  createTestTenant,
  endReportingPools,
  poolProbe,
  purgeTenant,
  reportingStandInEnv,
  setReportingProbeForTests,
  setTenantWorkWaitMs,
  tenantDatabases,
  withConn,
} from '@erp/db/testing';
import { setUserRoles } from '@erp/permissions/server';
import { recordTablesOf, testJsonTypeId } from '@erp/records/testing';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { tenantDbFor } from '../../../db/src/tenant-db.ts';
import { superuserQuery } from '../../../db/test/superuser.ts';
import { tableOf } from '../../../records/src/store/get.ts';
import { parseCsv } from '../../src/procedures/csv.ts';
import { seedTenant, signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { grantFeatures } from '../print/support.ts';
import { callAs, REFUSED } from './api.ts';
import { PLAN } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const hex = (n: number): string => newId().replaceAll('-', '').slice(-n);
/** The one `application_name` of this file's stand-in: each name is a pool of up to ten connections. */
const NAME = `erp_rep_k1_${hex(12)}`;
const REPORTING = { copy: 'reporting' } as const;
const READ_ONLY = 'the reporting copy is read-only';
const CONFLICT = Object.assign(new Error('canceling statement due to conflict with recovery'), {
  code: '40001',
});
const actor = { userId: null, staffId: null, requestId: 'k1-reporting-copy' };
const en = (text: string) => ({ en: text });
/** The records a tenant holds: half of them `open`, the only ones the limited role reads. */
const RECORDS = 6;

const stub = (vars: Record<string, string>): void => {
  for (const [name, value] of Object.entries(vars)) vi.stubEnv(name, value);
};
/** The stand-in as the reporting copy of the database `main`, where seedTenant makes tenants. */
const withCopy = (fromDatabaseId = 'main', fromRole: 'client' | 'admin' = 'client'): void =>
  stub(reportingStandInEnv('main', NAME, fromDatabaseId, fromRole));
/** No reporting variable for `main` (its name taken from the helper, never written here). */
const withoutCopy = (): void => {
  for (const name of Object.keys(reportingStandInEnv('main', NAME))) vi.stubEnv(name, '');
};

let lines: string[] = [];
// The stand-in's pool is ended after every case, so this file holds none of its connections
// between cases (the connection budget of `pnpm test:split`, docs/DECISIONS.md TS9AS05).
afterEach(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await endReportingPools();
});
afterAll(async () => {
  setReportingProbeForTests(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await endReportingPools();
});
/** Collects the `reporting.fallback` lines and keeps the others off the output. */
const listenForFallback = (): void => {
  lines = [];
  vi.spyOn(console, 'warn').mockImplementation((...args: unknown[]) => {
    const line = String(args[0]);
    if (line.startsWith('reporting.fallback ')) lines.push(line);
  });
};
const fallbackLine = (reason: string) =>
  `reporting.fallback ${JSON.stringify({ databaseId: 'main', reason })}`;

// ---------- the two tenants ----------

const app = testApp();
const created: string[] = [];

interface Ids {
  type: string;
  name: string;
  kind: string;
  secret: string;
  full: string;
  limited: string;
}
interface ApiTenant {
  tenantId: string;
  host: string;
  sentinel: string;
  owner: TestSession;
  member: TestSession;
  /** The ids of its records of the shared type, and of the `open` ones. */
  records: string[];
  open: string[];
  /** A record type only this tenant has. */
  ownType: string;
}

/**
 * A tenant on plan `isolation` with `records.csv` on, one record type (`x_name`, `x_kind`,
 * `x_secret`), a role that may do everything (the owner's) and a role `limited` (a member's) that
 * reads only the records whose `x_kind` is `open` and never sees `x_secret`; a record type of its
 * own; and six records written by the owner through the API.
 */
async function apiTenant(ids: Ids): Promise<ApiTenant> {
  const sentinel = `k1rep${hex(10)}`;
  const ownerEmail = `owner.${sentinel}@example.test`;
  const memberEmail = `member.${sentinel}@example.test`;
  const seeded = await seedTenant({
    subdomain: sentinel,
    plan: PLAN,
    users: [ownerEmail, memberEmail],
  });
  created.push(seeded.tenantId);
  await grantFeatures(seeded.tenantId, ['records.csv']);
  const all = { allow: true };
  const ownType = newId();
  const ownName = newId();
  const db = getTenantDb(seeded.tenantId);
  await commitVersion(db, actor, {
    source: 'provision',
    expectedVersion: null,
    pins: [],
    doc: {
      schemaVersion: 1,
      objects: [
        {
          id: ids.type,
          kind: 'record_type',
          key: 'x_reported',
          rev: 1,
          body: {
            name: en('Reported'),
            pluralName: en('Reported'),
            storage: 'json',
            labelFieldId: ids.name,
          },
        },
        {
          id: ids.name,
          kind: 'field',
          key: 'x_name',
          rev: 1,
          body: { typeId: ids.type, type: 'text', name: en('Name'), order: 10 },
        },
        {
          id: ids.kind,
          kind: 'field',
          key: 'x_kind',
          rev: 1,
          body: { typeId: ids.type, type: 'text', name: en('Kind'), order: 20 },
        },
        {
          id: ids.secret,
          kind: 'field',
          key: 'x_secret',
          rev: 1,
          body: { typeId: ids.type, type: 'text', name: en('Secret'), order: 30 },
        },
        {
          id: ownType,
          kind: 'record_type',
          key: `x_own_${sentinel}`,
          rev: 1,
          body: {
            name: en(`Own ${sentinel}`),
            pluralName: en(`Own ${sentinel}`),
            storage: 'json',
            labelFieldId: ownName,
          },
        },
        {
          id: ownName,
          kind: 'field',
          key: 'x_own_name',
          rev: 1,
          body: { typeId: ownType, type: 'text', name: en('Name'), order: 10 },
        },
        {
          id: ids.full,
          kind: 'role',
          key: 'x_full',
          rev: 1,
          body: {
            name: en('Full'),
            grants: {},
            rules: {
              [ids.type]: { read: all, create: all, update: all, delete: all },
              [ownType]: { read: all, create: all, update: all, delete: all },
            },
          },
        },
        {
          id: ids.limited,
          kind: 'role',
          key: 'x_limited',
          rev: 1,
          body: {
            name: en('Limited'),
            grants: {},
            rules: {
              [ids.type]: {
                read: {
                  allow: true,
                  when: {
                    v: 1,
                    root: { op: 'eq', left: { field: ids.kind }, right: { value: 'open' } },
                  },
                },
                fields: { [ids.secret]: 'hidden' },
              },
              [ownType]: { read: all },
            },
          },
        },
      ],
    } as never,
  });
  await setUserRoles(db, actor, seeded.users[ownerEmail] as string, [ids.full]);
  await setUserRoles(db, actor, seeded.users[memberEmail] as string, [ids.limited]);
  const owner = await signInAs(ownerEmail, seeded.host);
  const member = await signInAs(memberEmail, seeded.host);
  const records: string[] = [];
  const open: string[] = [];
  for (let i = 0; i < RECORDS; i += 1) {
    const kind = i % 2 === 0 ? 'open' : 'closed';
    const res = await app.as(owner, seeded.host).call('records.create', {
      typeId: ids.type,
      values: {
        [ids.name]: `${sentinel} ${i}`,
        [ids.kind]: kind,
        [ids.secret]: `hidden-${sentinel}-${i}`,
      },
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    const id = (res.data as { id: string }).id;
    records.push(id);
    if (kind === 'open') open.push(id);
  }
  const own = await app.as(owner, seeded.host).call('records.create', {
    typeId: ownType,
    values: { [ownName]: `${sentinel} own` },
  });
  expect(own.status, JSON.stringify(own.data)).toBe(200);
  return {
    tenantId: seeded.tenantId,
    host: seeded.host,
    sentinel,
    owner,
    member,
    records: records.sort(),
    open: open.sort(),
    ownType,
  };
}

const ids: Ids = {
  type: testJsonTypeId(),
  name: newId(),
  kind: newId(),
  secret: newId(),
  full: newId(),
  limited: newId(),
};
/** The shared type as `tableOf` takes it: a `json` type, whose table follows the tenant's layout. */
const TYPE = {
  id: ids.type,
  key: 'x_reported',
  storage: 'json',
  fields: [],
} as unknown as Parameters<typeof tableOf>[0];
let a: ApiTenant;
let b: ApiTenant;

beforeAll(async () => {
  a = await apiTenant(ids);
  b = await apiTenant(ids);
}, 180_000);
afterAll(async () => {
  for (const id of created) await purgeTenant(id);
}, 120_000);

// ---------- what a read sees ----------

interface Seen {
  app: string;
  tenant: string;
  pid: number;
  source: TenantReadTx['source'];
  /** `tenant_id` and `id` of every row of the shared type in `tableOf`'s table. */
  records: { tenant: string; id: string }[];
  /** `tenant_id` and `id` of every row of `tenant.outbox`. */
  outbox: { tenant: string; id: string }[];
}
const WHERE = `select current_setting('application_name') as app,
  coalesce(current_setting('app.tenant_id', true), '') as tenant, pg_backend_pid() as pid`;
async function whereOf(tx: TenantReadTx) {
  const [row] = await tx.query<{ app: string; tenant: string; pid: number }>(WHERE);
  if (!row) throw new Error('no row');
  return row;
}
async function see(tx: TenantReadTx): Promise<Seen> {
  const where = await whereOf(tx);
  const records = await tx.query<{ tenant: string; id: string }>(
    `select tenant_id::text as tenant, id::text as id from ${tableOf(TYPE)}
      where type_id = $1 order by id`,
    [ids.type],
  );
  const outbox = await tx.query<{ tenant: string; id: string }>(
    'select tenant_id::text as tenant, id::text as id from tenant.outbox order by id',
  );
  return {
    ...where,
    source: tx.source,
    records: records.map((r) => ({ ...r })),
    outbox: outbox.map((r) => ({ ...r })),
  };
}
const readA = (opts?: typeof REPORTING) => getTenantDb(a.tenantId, 'client', opts).read(see);

/** Only A's rows: every record of the shared type is A's and they are exactly A's records. */
const expectOnlyA = (seen: Seen, where: string) => {
  expect(seen.tenant, where).toBe(a.tenantId);
  expect(new Set(seen.records.map((r) => r.tenant)), where).toEqual(new Set([a.tenantId]));
  expect(seen.records.map((r) => r.id).sort(), where).toEqual(a.records);
  expect(seen.outbox.length, where).toBeGreaterThan(0);
  expect(new Set(seen.outbox.map((r) => r.tenant)), where).toEqual(new Set([a.tenantId]));
};

/** B's rows are there: its records of the shared type and its outbox rows (seen as the superuser). */
const expectBPresent = async () => {
  const { records } = await recordTablesOf(getTenantDb(b.tenantId, 'admin'), ids.type);
  const [row] = await superuserQuery<{ records: number; outbox: number }>(
    'main',
    `select (select count(*) from ${records} where tenant_id = $1 and type_id = $2)::int as records,
            (select count(*) from tenant.outbox where tenant_id = $1)::int as outbox`,
    [b.tenantId, ids.type],
  );
  expect(row?.records).toBe(RECORDS);
  expect(row?.outbox).toBeGreaterThan(0);
};

/** Connections with this file's `application_name` in the cluster, once closing ones are gone. */
const openOfName = async (settle: boolean): Promise<number> => {
  const count = () =>
    withConn('client', 'tenant', async (c) => {
      const [row] = await c.query<{ n: number }>(
        'select count(*)::int as n from pg_stat_activity where application_name = $1',
        [NAME],
      );
      return row?.n ?? -1;
    });
  let n = await count();
  for (let i = 0; settle && n > 0 && i < 30; i++) {
    await new Promise((r) => setTimeout(r, 100));
    n = await count();
  }
  return n;
};

/**
 * Every open connection of a pool of `main` (the reporting copy's, or the client role's of the
 * database itself), by ten probes held at once (a pool holds up to ten): each pid with the tenant
 * its session holds outside a transaction.
 */
const connectionsOf = (copy: boolean) =>
  Promise.all(
    Array.from({ length: 10 }, () =>
      poolProbe<{ pid: number; tenant: string | null }>(
        'main',
        `select pg_backend_pid() as pid, current_setting('app.tenant_id', true) as tenant,
                pg_sleep(0.1)::text as slept`,
        'client',
        copy ? REPORTING : undefined,
      ),
    ),
  ).then((rows) => rows.flat());

/** The connection `pid` of the pool is among its open ones, and no open one holds a tenant. */
const expectNoTenantOn = async (pid: number, copy = true) => {
  const connections = await connectionsOf(copy);
  expect(connections.map((c) => c.pid)).toContain(pid);
  for (const c of connections) expect(['', null]).toContain(c.tenant);
};

// ---------- the cases ----------

describe('the reporting copy of TS9A', () => {
  it('TS9A case 1: a reporting read of tenant A (role client, the copy usable) returns only A rows of the records table and of tenant.outbox with B rows present, and leaves no tenant on the pooled connection, after a read, a timeout, a throw and the recovery-conflict rerun', async () => {
    await expectBPresent();
    const plain = await readA();
    expectOnlyA(plain, 'the database itself');
    withCopy();
    expect(await reportingState('main')).toMatchObject({ usable: true });

    const db = getTenantDb(a.tenantId, 'client', REPORTING);
    const seen = await db.read(see);
    expect(seen.app).toBe(NAME);
    expect(seen.source).toBe('reporting');
    expectOnlyA(seen, 'the copy');
    expect(seen.records).toEqual(plain.records);
    await expectNoTenantOn(seen.pid);

    // A timeout on the copy.
    vi.stubEnv('TENANT_TX_LIMIT_MS', '300');
    let timedPid = 0;
    await expect(
      db.read(async (tx) => {
        const where = await whereOf(tx);
        expect(where.app).toBe(NAME);
        expect(where.tenant).toBe(a.tenantId);
        timedPid = where.pid;
        await tx.query('select pg_sleep(2)');
      }),
    ).rejects.toBeInstanceOf(TransactionTimeoutError);
    vi.stubEnv('TENANT_TX_LIMIT_MS', '60000');
    expect(timedPid).toBeGreaterThan(0);
    await expectNoTenantOn(timedPid);

    // `fn` throws on the copy.
    let thrownPid = 0;
    await expect(
      db.read(async (tx) => {
        const where = await whereOf(tx);
        expect(where.app).toBe(NAME);
        thrownPid = where.pid;
        throw new Error('fn failed');
      }),
    ).rejects.toThrow('fn failed');
    await expectNoTenantOn(thrownPid);

    // A recovery conflict on the copy: the rerun on the database itself sees only A's rows, and
    // neither the copy's connection nor the database's keeps the tenant.
    let copyPid = 0;
    const sources: TenantReadTx['source'][] = [];
    const rerun = await db.read(async (tx) => {
      sources.push(tx.source);
      if (tx.source === 'reporting') {
        copyPid = (await whereOf(tx)).pid;
        throw CONFLICT;
      }
      return see(tx);
    });
    expect(sources).toEqual(['reporting', 'main']);
    expect(rerun.app).not.toBe(NAME);
    expectOnlyA(rerun, 'the rerun');
    expect(copyPid).toBeGreaterThan(0);
    await expectNoTenantOn(copyPid);
    await expectNoTenantOn(rerun.pid, false);
  }, 60_000);

  it('TS9A case 2: commitChange with a reporting handle (role client and role admin) rejects with TypeError and leaves no audit row, outbox row or jobs.due row of the request, on the database and through the copy', async () => {
    withCopy();
    const request = `k1-reporting-${hex(12)}`;
    const topic = `test.ts9a.${hex(12)}`;
    let ran = 0;
    const change: Change<number> = {
      actor: { userId: null, staffId: null, requestId: request },
      action: 'test.write',
      object: { kind: 'test', id: newId() },
      authorize: async () => {
        ran++;
      },
      validate: async () => {},
      apply: async () => 1,
      audit: () => ({ request }),
      events: () => [{ topic, payload: { request } }],
    };
    for (const role of ['client', 'admin'] as const) {
      const failure = commitChange(getTenantDb(a.tenantId, role, REPORTING), change);
      await expect(failure, role).rejects.toBeInstanceOf(TypeError);
      await expect(failure, role).rejects.toThrow(READ_ONLY);
    }
    // The outbox-only transactions, on a real open event of A: refused too, and it stays open.
    const event = await superuserQuery<{ id: string }>(
      'main',
      'select id::text as id from tenant.outbox where tenant_id = $1 and processed_at is null limit 1',
      [a.tenantId],
    ).then(([row]) => row?.id as string);
    expect(event).toEqual(expect.any(String));
    for (const role of ['client', 'admin'] as const) {
      const db = getTenantDb(a.tenantId, role, REPORTING);
      await expect(markEventDone(db, event, 'x', []), role).rejects.toThrow(READ_ONLY);
      await expect(settleEvents(db, [event]), role).rejects.toThrow(READ_ONLY);
      await expect(failEvent(db, event), role).rejects.toThrow(READ_ONLY);
    }
    const [open] = await superuserQuery<{ open: boolean; attempts: number; done: number }>(
      'main',
      `select processed_at is null as open, attempts,
              (select count(*) from tenant.jobs_done d
                where d.tenant_id = $1 and d.outbox_id = $2)::int as done
         from tenant.outbox where tenant_id = $1 and id = $2`,
      [a.tenantId, event],
    );
    expect(open).toMatchObject({ open: true, attempts: 0, done: 0 });
    expect(ran).toBe(0);
    // The same change for B on its own handle: B's rows with this request id are there.
    await commitChange(getTenantDb(b.tenantId, 'admin'), change);
    expect(ran).toBe(1);

    const counts = (tenantId: string) =>
      superuserQuery<{ audit: number; outbox: number; due: number }>(
        'main',
        `select (select count(*) from tenant.audit_log
                  where tenant_id = $1 and request_id = $2)::int as audit,
                (select count(*) from tenant.outbox
                  where tenant_id = $1 and (topic = $3 or payload->>'request' = $2))::int as outbox,
                (select count(*) from jobs.due where tenant_id = $1 and topic = $3)::int as due`,
        [tenantId, request, topic],
      ).then(([row]) => row);
    expect(await counts(a.tenantId)).toEqual({ audit: 0, outbox: 0, due: 0 });
    const ofB = await counts(b.tenantId);
    expect(ofB?.audit).toBe(1);
    expect(ofB?.outbox).toBe(1);
    // Through the copy, as A (role client reads the outbox; the audit log and jobs.due it may not).
    const throughCopy = await getTenantDb(a.tenantId, 'client', REPORTING).read(async (tx) => {
      const where = await whereOf(tx);
      const [row] = await tx.query<{ n: number }>(
        `select count(*)::int as n from tenant.outbox where topic = $1 or payload->>'request' = $2`,
        [topic, request],
      );
      return { app: where.app, source: tx.source, outbox: row?.n };
    });
    expect(throughCopy).toEqual({ app: NAME, source: 'reporting', outbox: 0 });
  }, 60_000);

  it('TS9A case 3: getTenantDb(A, "admin", { copy: "reporting" }) and the migrator read the database itself: its application_name, source "main", no stand-in connection opened', async () => {
    withCopy();
    await endReportingPools();
    expect(await openOfName(true)).toBe(0);
    let asked = 0;
    setReportingProbeForTests(() => {
      asked++;
      return { usable: true, lagSeconds: 0, asOf: new Date() };
    });
    const handles = {
      admin: {
        plain: getTenantDb(a.tenantId, 'admin'),
        copy: getTenantDb(a.tenantId, 'admin', REPORTING),
      },
      migrator: {
        plain: tenantDbFor(a.tenantId, 'migrator'),
        copy: tenantDbFor(a.tenantId, 'migrator', undefined, REPORTING),
      },
    };
    for (const [role, { plain, copy }] of Object.entries(handles)) {
      const main = await plain.read(see);
      const seen = await copy.read(see);
      expect(seen.app, role).toBe(main.app);
      expect(seen.app, role).not.toBe(NAME);
      expect(seen.source, role).toBe('main');
      expectOnlyA(seen, role);
      expect(seen.records, role).toEqual(main.records);
    }
    expect(asked).toBe(0);
    expect(await openOfName(false)).toBe(0);
  }, 60_000);

  it('TS9A case 4: a reporting variable for a database id no tenant of the run uses (zz, and under test:split the other database) is never opened for A, and A, whose database has no variable, reads the database itself', async () => {
    withoutCopy();
    stub(reportingStandInEnv('zz', NAME, 'main'));
    const other = tenantDatabases().find((d) => d.id !== 'main');
    if (other) stub(reportingStandInEnv(other.id, NAME, other.id));
    await endReportingPools();
    expect(await openOfName(true)).toBe(0);
    expect(await reportingState('main')).toMatchObject({ reason: 'not_configured' });

    const plain = await readA();
    const seen = await readA(REPORTING);
    expect(seen.app).not.toBe(NAME);
    expect(seen.source).toBe('main');
    expectOnlyA(seen, 'no variable for main');
    expect(seen.records).toEqual(plain.records);
    expect(await openOfName(false)).toBe(0);

    if (other) {
      // The other way round: the variable of `main` is set, a tenant of the other database (which
      // has none now) reads its database itself, and nothing opens the copy of `main`.
      vi.stubEnv(Object.keys(reportingStandInEnv(other.id, NAME))[0] as string, '');
      withCopy();
      const c = await createTestTenant({ database: other.id });
      created.push(c.tenantId);
      const where = await getTenantDb(c.tenantId, 'client', REPORTING).read(async (tx) => ({
        ...(await whereOf(tx)),
        source: tx.source,
      }));
      expect(where.app).not.toBe(NAME);
      expect(where.tenant).toBe(c.tenantId);
      expect(where.source).toBe('main');
      expect(await openOfName(false)).toBe(0);
    }
  }, 60_000);

  it('TS9A case 5: the fallback (the probe says lag, error, not_configured) returns exactly the rows of the read without the option, with the same tenant and source "main"', async () => {
    listenForFallback();
    withCopy();
    const plain = await readA();
    expectOnlyA(plain, 'the database itself');
    for (const reason of ['lag', 'error', 'not_configured'] as const) {
      setReportingProbeForTests(() => ({
        usable: false,
        lagSeconds: reason === 'lag' ? 900 : null,
        asOf: new Date(),
        reason,
      }));
      const seen = await readA(REPORTING);
      expect(seen.app, reason).not.toBe(NAME);
      expect(seen.source, reason).toBe('main');
      expectOnlyA(seen, reason);
      expect(seen.records, reason).toEqual(plain.records);
      expect(seen.outbox, reason).toEqual(plain.outbox);
    }
  }, 60_000);

  it('TS9A case 6: records.exportCsv through the copy, for a member of A whose role hides a field and has a read condition, equals the export without a reporting variable; a call naming B own type is refused as without the copy', async () => {
    interface Exported {
      csv: string;
      rows: number;
      truncated: boolean;
    }
    const exportOf = async (session: TestSession, typeId: string) =>
      callAs(app, { host: a.host, cookie: session.cookie }, 'records.exportCsv', { typeId });
    const csvOf = async (session: TestSession): Promise<Exported> => {
      const res = await exportOf(session, ids.type);
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      return res.data as Exported;
    };

    withoutCopy();
    const plain = await csvOf(a.member);
    const plainOwner = await csvOf(a.owner);
    const plainForeign = await exportOf(a.member, b.ownType);

    await endReportingPools();
    expect(await openOfName(true)).toBe(0);
    withCopy();
    const copied = await csvOf(a.member);
    // The copy was really used.
    expect(await openOfName(false)).toBeGreaterThan(0);
    const copiedOwner = await csvOf(a.owner);
    const copiedForeign = await exportOf(a.member, b.ownType);

    expect(copied.csv).toBe(plain.csv);
    expect(copied.rows).toBe(plain.rows);
    expect(copied.truncated).toBe(plain.truncated);
    const [header = [], ...rows] = parseCsv(copied.csv);
    expect(header).toContain('x_name');
    expect(header).toContain('x_kind');
    expect(header).not.toContain('x_secret');
    expect(copied.csv).not.toContain('hidden-');
    expect(rows.map((r) => r[0]).sort()).toEqual(a.open);
    expect(copied.rows).toBe(a.open.length);
    expect(copied.csv).not.toContain(b.sentinel);
    for (const id of b.records) expect(copied.csv).not.toContain(id);

    // The owner sees the field the member's role hides, with the copy as without.
    expect(copiedOwner.csv).toBe(plainOwner.csv);
    expect(parseCsv(copiedOwner.csv)[0]).toContain('x_secret');
    expect(copiedOwner.rows).toBe(RECORDS);
    expect(copiedOwner.csv).not.toContain(b.sentinel);

    // B's own type, named by A: refused as without the copy.
    expect(REFUSED).toContain(copiedForeign.status);
    expect(copiedForeign.status).toBe(plainForeign.status);
    expect(copiedForeign.data).toEqual(plainForeign.data);
    expect(JSON.stringify(copiedForeign.data)).not.toContain(b.sentinel);
  }, 120_000);

  it('TS9A case 7: a copy URL that is not erp_client on the tenant own database (built from the admin role, and under test:split from the other database) is refused by reportingState with one reporting.fallback line, and A reads the database itself with only A rows', async () => {
    const plain = await readA();
    const other = tenantDatabases().find((d) => d.id !== 'main');
    const stands: [string, () => void][] = [['admin', () => withCopy('main', 'admin')]];
    if (other) stands.push([`database ${other.id}`, () => withCopy(other.id)]);
    for (const [what, set] of stands) {
      // A clean state and limiter for each stand-in.
      setReportingProbeForTests(null);
      vi.restoreAllMocks();
      listenForFallback();
      set();
      expect(await reportingState('main'), what).toMatchObject({ usable: false, reason: 'error' });
      for (let i = 0; i < 2; i += 1) {
        const seen = await readA(REPORTING);
        expect(seen.app, what).not.toBe(NAME);
        expect(seen.source, what).toBe('main');
        expectOnlyA(seen, what);
        expect(seen.records, what).toEqual(plain.records);
      }
      expect(lines, what).toEqual([fallbackLine('error')]);
    }
  }, 60_000);

  it('TS9A case 8: reporting reads of A take the places of A alone: with every place of A taken on the copy, A is refused without a run on the database itself and B is served its own rows; a rerun of A takes no second place', async () => {
    listenForFallback();
    withCopy();
    setTenantWorkWaitMs(100);
    setTenantWorkLimit(a.tenantId, { max: 1, enforce: true });
    setTenantWorkLimit(b.tenantId, { max: 1, enforce: true });
    try {
      const db = getTenantDb(a.tenantId, 'client', REPORTING);
      let release: () => void = () => {};
      const until = new Promise<void>((resolve) => {
        release = resolve;
      });
      let holds: () => void = () => {};
      const holding = new Promise<void>((resolve) => {
        holds = resolve;
      });
      const first = db.read(async (tx) => {
        expect(tx.source).toBe('reporting');
        holds();
        await until;
      });
      await holding;
      expect(tenantWorkInUse(a.tenantId)).toBe(1);
      expect(tenantWorkInUse(b.tenantId)).toBe(0);
      let ran = 0;
      await expect(
        db.read(async () => {
          ran++;
        }),
      ).rejects.toBeInstanceOf(TenantBusyError);
      expect(ran).toBe(0);
      const ofB = await getTenantDb(b.tenantId, 'client', REPORTING).read(see);
      expect(ofB.tenant).toBe(b.tenantId);
      expect(new Set(ofB.records.map((r) => r.tenant))).toEqual(new Set([b.tenantId]));
      expect(ofB.records.map((r) => r.id).sort()).toEqual(b.records);
      release();
      await first;

      const rerun = await db.read(async (tx) => {
        expect(tenantWorkInUse(a.tenantId)).toBe(1);
        if (tx.source === 'reporting') throw CONFLICT;
        return see(tx);
      });
      expectOnlyA(rerun, 'the rerun at the cap');
      expect(tenantWorkInUse(a.tenantId)).toBe(0);
      expect(tenantWorkInUse(b.tenantId)).toBe(0);
      expect(lines).toEqual([]);
    } finally {
      setTenantWorkWaitMs(null);
      for (const t of [a, b]) setTenantWorkLimit(t.tenantId, { max: 4, enforce: false });
    }
  }, 60_000);
});
