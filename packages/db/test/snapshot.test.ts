// Snapshot reads (docs/design/part-38.md §4.3; TRST1S03): `snapshotTenantDb` on a copy of the
// tenant's database (a fake-source capture copied with `create database ... template`) reads
// only its tenant, read only, through a pool of at most 2 connections per override; a foreign
// host is refused before any connection; no error names a URL or a password; `closeSnapshot`
// ends the pool so the copy can be dropped without force.
//
// One capture (pg_dump of the test database), one run copy; both are dropped in `afterAll`.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { psql } from '../../../tools/db/lib.mjs';
import { captureFakeSnapshot, PER_TEST_SCHEMAS } from '../../../tools/tenant-restore/capture.ts';
import type { TestTenant } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import {
  closeSnapshot,
  commitChange,
  registerSnapshotHostSuffix,
  SnapshotError,
  type SnapshotOverride,
  snapshotPlatformDb,
  snapshotTenantDb,
} from '../src/index.ts';
import {
  dropFakeDatabases,
  fakeSnapshotDatabases,
  listFakeLeftovers,
  openFakeSnapshot,
} from '../src/snapshot-fake.ts';
import { closeConnections, createTestTenant, purgeTenant, withConn } from '../src/testing.ts';
import { insertSql, inTenant } from './contract/support.ts';
import { tenantRows } from './tenant-rows.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const TAG = 'db-snapshot-test';
const HOOK_MS = 120_000;
/** The tenant tables that get rows of both tenants before the capture. */
const TABLES = ['records', 'rt_sample', 'files', 'user_roles', 'search_index', 'audit_log'];
const ADMIN_PASSWORD = 'erp_admin_local';

let a: TestTenant;
let b: TestTenant;
/** The override of the copy of the tenants' database, and of the platform database. */
let tenantOverride: SnapshotOverride;
let platformOverride: SnapshotOverride;
let copies: string[] = [];
/** A schema of the kind test files make and drop beside a dump (`scratchQueue`), with a table. */
const SCRATCH_SCHEMA = `pgboss_t_${Math.floor(Date.now() / 1000)}_${newId().slice(-8)}`;
/** The schemas of the tenants' database at the capture: those there before it and after it. */
let schemasAtCapture: string[] = [];

const SCHEMAS = `select nspname::text as name from pg_namespace
  where nspname not like 'pg\\_%' and nspname <> 'information_schema' order by 1`;

const liveSchemas = async (): Promise<string[]> =>
  (await withConn('migrator', a.target, (c) => c.query<{ name: string }>(SCHEMAS))).map(
    (r) => r.name,
  );
const isPerTest = (name: string): boolean =>
  PER_TEST_SCHEMAS.some((p) => new RegExp(`^(${p})$`).test(name));

const dropScratchSchema = () =>
  withConn('migrator', a.target, (c) => c.query(`drop schema if exists ${SCRATCH_SCHEMA} cascade`));

async function dropLeftovers(): Promise<void> {
  const names = await listFakeLeftovers({ tag: TAG, olderThan: new Date(Date.now() + 86_400_000) });
  await dropFakeDatabases(names, { tag: TAG });
}

async function insertRows(tenant: TestTenant): Promise<void> {
  await inTenant(
    'migrator',
    tenant.target,
    tenant.tenantId,
    async (conn) => {
      for (const table of TABLES) {
        const factory = tenantRows[table];
        if (!factory) throw new Error(`no row factory for ${table}`);
        const { row, parents = [] } = factory(tenant.tenantId);
        for (const p of [...parents, { table, row }]) {
          const { text, params } = insertSql(p.table, p.row);
          await conn.query(text, params);
        }
      }
    },
    true,
  );
}

/** Sessions of the snapshot pools connected to `database`, seen by another role. */
async function snapshotSessions(database: string): Promise<number> {
  const [row] = await withConn('migrator', 'platform', (c) =>
    c.query<{ n: number }>(
      `select count(*)::int as n from pg_stat_activity
        where datname = $1 and application_name = 'erp_snapshot'`,
      [database],
    ),
  );
  return row?.n ?? -1;
}

beforeAll(async () => {
  await dropLeftovers();
  a = await createTestTenant();
  b = await createTestTenant();
  await insertRows(a);
  await insertRows(b);
  await withConn('migrator', a.target, async (c) => {
    await c.query(`create schema ${SCRATCH_SCHEMA}`);
    await c.query(`create table ${SCRATCH_SCHEMA}.job (id int)`);
  });
  const before = await liveSchemas();
  const captures = await captureFakeSnapshot({ tag: TAG, takenAt: new Date(Date.now() - 1_000) });
  const after = new Set(await liveSchemas());
  schemasAtCapture = before.filter((name) => after.has(name));
  await dropScratchSchema();
  const opened = await openFakeSnapshot({ tag: TAG, runId: newId(), captures });
  copies = opened.map((c) => c.database);
  const databases = fakeSnapshotDatabases();
  const copyOf = (id: string): string => {
    const db = databases.find((d) => d.ids.includes(id));
    const copy = opened.find((c) => c.dbTag === db?.dbTag);
    if (!copy) throw new Error(`no copy of database ${id}`);
    return copy.database;
  };
  tenantOverride = { database: copyOf(a.databaseId) };
  platformOverride = { database: copyOf('platform') };
  // A row written after the capture: the snapshot must not see it.
  await insertRows(a);
}, HOOK_MS);

afterAll(async () => {
  await closeSnapshot(tenantOverride ?? {});
  await closeSnapshot(platformOverride ?? {});
  await dropLeftovers();
  if (a) await dropScratchSchema();
  if (a) await purgeTenant(a.tenantId);
  if (b) await purgeTenant(b.tenantId);
}, HOOK_MS);

describe('snapshotTenantDb on a copy', () => {
  it('reads the copy, only its tenant, as it was at the capture', async () => {
    const seen = await snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride).read(
      async (tx) => {
        const [db] = await tx.query<{ name: string }>('select current_database()::text as name');
        const counts: Record<string, { mine: number; other: number; all: number }> = {};
        for (const table of TABLES) {
          const [row] = await tx.query<{ mine: number; other: number; all: number }>(
            `select count(*) filter (where tenant_id = $1::uuid)::int as mine,
                  count(*) filter (where tenant_id = $2::uuid)::int as other,
                  count(*) filter (where tenant_id <> $1::uuid)::int as all
             from tenant.${table}`,
            [a.tenantId, b.tenantId],
          );
          counts[table] = row as { mine: number; other: number; all: number };
        }
        return { db: db?.name, counts };
      },
    );
    expect(seen.db).toBe(tenantOverride.database);
    for (const table of TABLES) {
      // One row of A at the capture (the second came after it); none of B or any other tenant.
      expect(seen.counts[table], table).toEqual({ mine: 1, other: 0, all: 0 });
    }
    // The live database has both rows of A.
    const [live] = await inTenant('migrator', a.target, a.tenantId, (c) =>
      c.query<{ n: number }>('select count(*)::int as n from tenant.records where tenant_id = $1', [
        a.tenantId,
      ]),
    );
    expect(live?.n).toBe(2);
  });

  it('holds every schema of the database but those tests make for themselves', async () => {
    const copied = (
      await snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride).read((tx) =>
        tx.query<{ name: string }>(SCHEMAS),
      )
    ).map((r) => r.name);
    // The scratch schema was there all through the capture, and the dump did not touch it.
    expect(schemasAtCapture).toContain(SCRATCH_SCHEMA);
    expect(copied.filter(isPerTest)).toEqual([]);
    // Any other schema is copied, whatever its name: only the known names of tests are left out.
    const real = schemasAtCapture.filter((name) => !isPerTest(name));
    expect(real).toEqual(expect.arrayContaining(['tenant', 'tenant_fn', 'jobs', 'pgboss']));
    expect(real.filter((name) => !copied.includes(name))).toEqual([]);
  });

  it('refuses every write', async () => {
    const db = snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride);
    const { text, params } = insertSql('records', tenantRows.records?.(a.tenantId).row ?? {});
    const codeOf = (p: Promise<unknown>) =>
      p.then(
        () => 'accepted',
        (e: { code?: string }) => String(e.code),
      );
    expect(await codeOf(db.read((tx) => tx.query(text, params)))).toBe('25006');
    expect(await codeOf(db.read((tx) => tx.query('set transaction read write')))).toBe('25001');
    expect(
      await codeOf(
        db.read(async (tx) => {
          await tx.query('set default_transaction_read_only = off');
          return tx.query(text, params);
        }),
      ),
    ).toBe('25006');
    // A snapshot handle is not a handle of getTenantDb: commitChange refuses it.
    await expect(
      commitChange(db, {
        actor: { userId: null, staffId: null, requestId: 'snapshot-test' },
        action: 'x.y',
        object: { kind: 'x', id: '1' },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => 1,
        audit: () => null,
        events: () => [],
      }),
    ).rejects.toBeInstanceOf(TypeError);
    const platform = snapshotPlatformDb(platformOverride);
    expect(await codeOf(platform.query('create table public.snapshot_probe (x int)'))).toBe(
      '25006',
    );
    expect(await codeOf(platform.query('delete from platform.tenants where false'))).toBe('25006');
  });

  it('answers three parallel reads with at most 2 connections to the copy', async () => {
    const database = tenantOverride.database as string;
    let most = 0;
    let watching = true;
    const watch = (async () => {
      while (watching) {
        most = Math.max(most, await snapshotSessions(database));
        await new Promise((r) => setTimeout(r, 20));
      }
    })();
    const db = snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride);
    const answers = await Promise.all(
      [1, 2, 3].map((n) =>
        db.read(async (tx) => {
          await tx.query('select pg_sleep(0.4)');
          const [row] = await tx.query<{ n: number; inside: number }>(
            `select $1::int as n, (select count(*)::int from pg_stat_activity
               where datname = current_database() and application_name = 'erp_snapshot') as inside`,
            [n],
          );
          return row;
        }),
      ),
    );
    watching = false;
    await watch;
    expect(answers.map((r) => r?.n)).toEqual([1, 2, 3]);
    for (const r of answers) expect(r?.inside).toBeLessThanOrEqual(2);
    expect(most).toBeGreaterThanOrEqual(1);
    expect(most).toBeLessThanOrEqual(2);
  });

  it('reads the platform copy through snapshotPlatformDb', async () => {
    const rows = await snapshotPlatformDb(platformOverride).query<{ id: string }>(
      'select id::text from platform.tenants where id = $1::uuid',
      [a.tenantId],
    );
    expect(rows).toEqual([{ id: a.tenantId }]);
  });
});

describe('the database of a snapshot', () => {
  it('is the one the caller names, never the one the tenant lives in now', async () => {
    // A tenant the live platform does not know (it was deleted, or lives anywhere): nothing is
    // looked up, the row-level policy still sees no row.
    const gone = snapshotTenantDb(newId(), a.databaseId, tenantOverride);
    const [row] = await gone.read((tx) =>
      tx.query<{ name: string; n: number }>(
        'select current_database()::text as name, (select count(*)::int from tenant.files) as n',
      ),
    );
    expect(row).toEqual({ name: tenantOverride.database, n: 0 });
    // The route of `a` is not asked for an id that has no URL here.
    const nowhere = snapshotTenantDb(a.tenantId, 'nowhere_configured', tenantOverride);
    await expect(nowhere.read((tx) => tx.query('select 1'))).rejects.toMatchObject({
      code: 'snapshot_no_database',
    });
  });

  it('is required', () => {
    for (const id of ['', undefined, tenantOverride]) {
      expect(() => snapshotTenantDb(a.tenantId, id as string, tenantOverride)).toThrow(TypeError);
    }
  });
});

describe('the host rule', () => {
  it('refuses a foreign host before any connection', () => {
    for (const host of [
      'evil.example.com',
      '10.255.255.1',
      'localhost.evil.example',
      'LOCALHOST.',
    ]) {
      const tenant = () => snapshotTenantDb(a.tenantId, a.databaseId, { host, ...tenantOverride });
      const platform = () => snapshotPlatformDb({ host, ...platformOverride });
      for (const make of [tenant, platform]) {
        let caught: unknown;
        try {
          make();
        } catch (error) {
          caught = error;
        }
        expect(caught, host).toBeInstanceOf(SnapshotError);
        expect((caught as SnapshotError).code).toBe('snapshot_host_refused');
      }
    }
  });

  it('takes the configured host itself', async () => {
    const override = { host: 'localhost', ...tenantOverride };
    const [row] = await snapshotTenantDb(a.tenantId, a.databaseId, override).read((tx) =>
      tx.query<{ name: string }>('select current_database()::text as name'),
    );
    expect(row?.name).toBe(tenantOverride.database);
    await closeSnapshot(override);
  });

  it('takes a host under a registered suffix, and only a well-formed suffix', () => {
    for (const bad of ['neon.tech', '.tech', '.', '', '.a..b', '.-a.b', 'x.snapshot.test']) {
      expect(() => registerSnapshotHostSuffix(bad), bad).toThrow(TypeError);
    }
    expect(() => snapshotPlatformDb({ host: 'ep-1.snapshot.test' })).toThrow(SnapshotError);
    registerSnapshotHostSuffix('.snapshot.test');
    // Accepted by the rule (no connection is made until a query).
    expect(() => snapshotPlatformDb({ host: 'ep-1.snapshot.test' })).not.toThrow();
    expect(() => snapshotPlatformDb({ host: 'snapshot.test' })).toThrow(SnapshotError);
    expect(() => snapshotPlatformDb({ host: 'ep-1.snapshot.test.evil.example' })).toThrow(
      SnapshotError,
    );
  });

  it('refuses a malformed override', () => {
    const bad: unknown[] = [
      null,
      'x',
      { database: 'a b' },
      { database: 'x"; drop database erp_test; --' },
      { host: '' },
      { port: 1 },
      { url: 'postgres://x' },
    ];
    for (const override of bad) {
      expect(() => snapshotPlatformDb(override as SnapshotOverride)).toThrow(SnapshotError);
    }
  });
});

describe('no URL and no password leave packages/db', () => {
  it('in errors of a missing database, of SQL and of refusals', async () => {
    const missing = { database: 'erp_rstrun_000000000000_nope' };
    const errors: unknown[] = [];
    await snapshotTenantDb(a.tenantId, a.databaseId, missing)
      .read((tx) => tx.query('select 1'))
      .catch((e) => errors.push(e));
    await snapshotPlatformDb(missing)
      .query('select 1')
      .catch((e) => errors.push(e));
    await snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride)
      .read((tx) => tx.query('select * from no_such_table'))
      .catch((e) => errors.push(e));
    try {
      snapshotPlatformDb({ host: 'evil.example.com' });
    } catch (e) {
      errors.push(e);
    }
    await closeSnapshot(missing);
    expect(errors).toHaveLength(4);
    for (const error of errors) {
      const e = error as Error;
      const text = `${e.message}\n${e.stack ?? ''}\n${JSON.stringify(e)}`;
      expect(text).not.toMatch(/postgres(ql)?:\/\//i);
      expect(text).not.toContain(ADMIN_PASSWORD);
    }
  });

  it('in the handles', () => {
    const handles = [
      snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride),
      snapshotPlatformDb(platformOverride),
    ];
    for (const handle of handles) {
      const text = JSON.stringify(handle) + Object.keys(handle).join(',');
      expect(text).not.toMatch(/postgres(ql)?:\/\//i);
      expect(text).not.toContain(ADMIN_PASSWORD);
    }
  });
});

describe('closeSnapshot', () => {
  it('ends the pool, so the copy can be dropped without force', async () => {
    await snapshotTenantDb(a.tenantId, a.databaseId, tenantOverride).read((tx) =>
      tx.query('select 1'),
    );
    await snapshotPlatformDb(platformOverride).query('select 1');
    expect(await snapshotSessions(tenantOverride.database as string)).toBeGreaterThan(0);
    await closeSnapshot(tenantOverride);
    await closeSnapshot(platformOverride);
    await closeSnapshot(platformOverride);
    for (const copy of new Set(copies)) {
      // The server ends a closed session asynchronously: wait for it, then drop without force.
      for (let i = 0; i < 50 && (await snapshotSessions(copy)) > 0; i++) {
        await new Promise((r) => setTimeout(r, 20));
      }
      psql(`drop database "${copy}"`);
    }
    const left = await listFakeLeftovers({ tag: TAG, olderThan: new Date(Date.now() + 60_000) });
    expect(left.filter((n) => n.startsWith('erp_rstrun_'))).toEqual([]);
  });
});
