// A tenant database reached only through sealed credentials (TS6AS09, docs/design/part-30.md 2.2,
// 2.3 and 2.11), on target `multi`: the environment the code under test gets has no
// `*_TENANT_DATABASE_URL_B` variable at all, so `erp_multi_b` (id `b`) is reached only through its
// registry row and the sealed credentials of `client`, `admin` and `migrator`, written with the
// functions of `pnpm db:databases` (tools/db/databases.mjs) from the target's own `_B` URLs and a
// key list made here. Each path the app and the tools take is walked: tenant reads and
// `commitChange` writes, an online step's `forEachTenant`, the isolation probe, `purgeTenantData`,
// the batch deletion (`purgeOrder`, `purgeTenantBatch`), `tenantDatabaseIds` and the synchronous
// `tenantPool`; then the same paths without the key.
//
// This file is the only one that writes `b`'s credentials on `multi`; `afterAll` removes them, the
// file's tenant, its scratch bookkeeping schema and its job cursor, so `multi` is left as found
// (`b`'s registry row stays: `createMultiTenant` makes it for every file that places a tenant on
// `b`). The fixture itself (placing and removing the tenant, the owner's counts) uses the
// migrator's direct URLs of the target, as `createMultiTenant` does; the code under test never
// gets them. The cases run in order on one tenant.
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, inject, it, vi } from 'vitest';
import { checkCredentialUrl, setCredential } from '../../../../tools/db/databases.mjs';
import { expireFeed, readFeedHeads } from '../../src/change-feed.ts';
import {
  type Change,
  type OnlineStep,
  SealError,
  UnknownDatabaseError,
} from '../../src/contract.ts';
import {
  datedPartsDatabaseIds,
  datedPartsStatus,
  maintainDatedParts,
} from '../../src/dated-parts.ts';
import { type Env, loadDbEnv } from '../../src/env.ts';
import { probeIsolation } from '../../src/isolation-probe.ts';
import { runOnline } from '../../src/online.ts';
import { platformApi } from '../../src/platform-api.ts';
import {
  closeTenantToChanges,
  purgeOrder,
  purgeTenantBatch,
  purgeTenantData,
} from '../../src/purge.ts';
import { resetRegistryCaches, tenantDatabaseIds } from '../../src/registry.ts';
import { loadSecretKeys, type RingKey } from '../../src/seal.ts';
import { endTenantPools, tenantDbFor, tenantPool } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { passwordsOf } from '../../src/url-scrub.ts';
import { commitChange } from '../../src/write-path.ts';
import { insertSql } from '../contract/support.ts';
import { madeTooLate } from '../dated/parts-support.ts';
import { createMultiTenant, type MultiTenant, multiEnv } from '../multi.ts';
import { tenantRows } from '../tenant-rows.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  await closeConnections();
  vi.resetModules();
});

type Sql = ReturnType<typeof postgres>;
type SealedRole = 'client' | 'admin' | 'migrator';

const ROLES: readonly SealedRole[] = ['client', 'admin', 'migrator'];
const APP_ROLES: readonly ('client' | 'admin')[] = ['client', 'admin'];
const PREFIX: Record<SealedRole, string> = {
  client: 'CLIENT',
  admin: 'ADMIN',
  migrator: 'MIGRATOR',
};
const B_URL = /TENANT_DATABASE_URL_B$/;
const tag = randomBytes(4).toString('hex');
/** The scratch schema of the online step's bookkeeping (never the real `meta`). */
const SCHEMA = `meta_t_${tag}`;
const STEP_ID = `0000_ts6as09_sealed_${tag}`;
const CURSOR = `online:${SCHEMA}:${STEP_ID}`;
const DB_TIMEOUT_MS = 30_000;

/** The target's full environment: the fixture's only (it holds the `_B` URLs). */
let fixture: Env = {};
/** What the code under test gets: no `_B` variable, the key list of this file. */
let env: Env = {};
let keys: RingKey[] = [];
let platform: Sql | undefined;
const owners: Partial<Record<'main' | 'b', Sql>> = {};
let tenant: MultiTenant | undefined;
/** Every URL, password and key text of this file; none may appear in an error. */
const secrets: string[] = [];

const tenantId = (): string => {
  if (!tenant) throw new Error('the tenant of this file was not created');
  return tenant.tenantId;
};

/** The migrator's direct connection to `main` (`erp_multi_a`) or `b` (`erp_multi_b`): fixture only. */
function owner(id: 'main' | 'b'): Sql {
  const url = loadDbEnv('migrator', fixture).tenantUrls[id];
  if (!url) throw new Error(`target multi has no tenant database "${id}"`);
  owners[id] ??= postgres(url, { max: 1, onnotice: () => {} });
  return owners[id];
}

/**
 * The tenant's row count of every base table with a `tenant_id` column in schemas `tenant`, `jobs`
 * and `hosting` of one database, read by its owner with the tenant set (the forced row-level
 * security binds the owner too); only tables with rows are named.
 */
async function rowsOf(id: 'main' | 'b', of = tenantId()): Promise<Record<string, number>> {
  return owner(id).begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [of]);
    const tables = await tx.unsafe(
      `select format('%I.%I', c.table_schema, c.table_name) as name
         from information_schema.columns c
         join information_schema.tables t
           on t.table_schema = c.table_schema and t.table_name = c.table_name
        where c.table_schema in ('tenant', 'jobs', 'hosting') and c.column_name = 'tenant_id'
          and t.table_type = 'BASE TABLE'
        order by 1`,
    );
    const counts: Record<string, number> = {};
    for (const { name } of tables) {
      const [row] = await tx.unsafe(
        `select count(*)::int as n from ${String(name)} where tenant_id = $1::uuid`,
        [of],
      );
      if (Number(row?.n) > 0) counts[String(name)] = Number(row?.n);
    }
    return counts;
  });
}

/** One row (with its parents) of every table with a factory for `of` in one database, as its owner. */
async function plant(id: 'main' | 'b', of: string): Promise<void> {
  await owner(id).begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [of]);
    for (const [table, factory] of Object.entries(tenantRows)) {
      const made = factory(of);
      for (const p of [...(made.parents ?? []), { table, row: made.row }]) {
        // This connection turns an object into the JSON text itself.
        await tx.unsafe(insertSql(p.table, p.row).text, [p.row as never]);
      }
    }
  });
}

function change(request: string): Change<string> {
  return {
    actor: { userId: null, staffId: null, requestId: request },
    action: 'test.sealed',
    object: { kind: 'test', id: request },
    authorize: async () => {},
    validate: async () => {},
    apply: async () => 'written',
    audit: () => ({ request }),
    events: () => [{ topic: 'test.sealed', payload: { request } }],
  };
}

/** The error a promise rejects with; fails when it resolves. */
async function rejection(promise: Promise<unknown>): Promise<Error> {
  try {
    await promise;
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a rejection');
}

/** The error a synchronous call throws; fails when it returns. */
function thrown(fn: () => unknown): Error {
  try {
    fn();
  } catch (error) {
    return error as Error;
  }
  throw new Error('expected a throw');
}

/** Fails when the error's message, stack or JSON names a URL, a password or a key of this file. */
function expectClean(error: Error): void {
  const text = `${error.message}\n${error.stack ?? ''}\n${JSON.stringify(error)}`;
  expect(text).not.toMatch(/postgre(?:s|sql):\/\//i);
  for (const s of secrets) expect(text).not.toContain(s);
}

beforeAll(async () => {
  fixture = await multiEnv();
  const ring = `k1:${randomBytes(32).toString('base64')}`;
  keys = loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
  secrets.push(ring.slice(3));
  env = Object.fromEntries(Object.entries(fixture).filter(([name]) => !B_URL.test(name)));
  env.DATABASE_SECRET_KEYS = ring;
  for (const role of ROLES) {
    const url = fixture[`${PREFIX[role]}_TENANT_DATABASE_URL_B`] ?? '';
    secrets.push(url, ...passwordsOf(url));
  }
  platform = postgres(loadDbEnv('migrator', fixture).platformUrl, {
    max: 1,
    onnotice: () => {},
  });
  // Makes `b`'s registry row when it is missing (shared, active, accepting, as `main`).
  tenant = await createMultiTenant(fixture, 'b');
}, DB_TIMEOUT_MS);

afterAll(async () => {
  try {
    await platform?.unsafe(
      `delete from platform.database_credentials
        where database_id = 'b' and role in ('client', 'admin', 'migrator')`,
    );
    await platform?.unsafe('delete from platform.job_cursors where name = $1', [CURSOR]);
    await platform?.unsafe(`drop schema if exists ${SCHEMA} cascade`);
    await tenant?.remove();
  } finally {
    await endTenantPools();
    resetRegistryCaches();
    await Promise.all(Object.values(owners).map((sql) => sql?.end({ timeout: 5 })));
    await platform?.end({ timeout: 5 });
  }
}, DB_TIMEOUT_MS);

describe('a tenant database reached only through sealed credentials (target multi, no _B variable)', () => {
  it('1. seals the credentials of b for client, admin and migrator with the db:databases functions', async () => {
    expect(Object.keys(env).filter((name) => B_URL.test(name))).toEqual([]);
    for (const role of ROLES) {
      expect(loadDbEnv(role, env).tenantUrls).toEqual({ main: expect.any(String) });
      const url = checkCredentialUrl(fixture[`${PREFIX[role]}_TENANT_DATABASE_URL_B`] ?? '', role);
      expect(await setCredential(platform, { id: 'b', role }, url, keys)).toBe('k1');
    }
    const rows = await platform?.unsafe(
      `select role, key_id, sealed from platform.database_credentials
        where database_id = 'b' order by role`,
    );
    expect(rows?.map((r) => [r.role, r.key_id])).toEqual([
      ['admin', 'k1'],
      ['client', 'k1'],
      ['migrator', 'k1'],
    ]);
    for (const row of rows ?? [])
      for (const s of secrets) expect(String(row.sealed)).not.toContain(s);
  });

  it('2. places the tenant on b: the placement trigger keeps it', async () => {
    const [row] = (await platform?.unsafe(
      'select database_id from platform.tenants where id = $1::uuid',
      [tenantId()],
    )) ?? [{}];
    expect(row?.database_id).toBe('b');
    for (const role of APP_ROLES) {
      expect((await platformApi(role, env).tenant_runtime(tenantId()))?.databaseId).toBe('b');
    }
  });

  it('3. as client and admin: reads see the rows of the tenant in b, a commitChange write lands in b, main holds nothing', async () => {
    for (const role of APP_ROLES) {
      expect(await commitChange(tenantDbFor(tenantId(), role, env), change(`by ${role}`))).toBe(
        'written',
      );
    }
    for (const role of APP_ROLES) {
      const seen = await tenantDbFor(tenantId(), role, env).read(async (tx) => {
        const [db] = await tx.query<{ name: string }>('select current_database() as name');
        const rows = await tx.query<{ request: string }>(
          `select payload->>'request' as request from tenant.outbox
            where tenant_id = $1::uuid and topic = 'test.sealed' order by created_at, id`,
          [tx.tenantId],
        );
        return { database: db?.name, requests: rows.map((r) => r.request).sort() };
      });
      expect(seen).toEqual({ database: 'erp_multi_b', requests: ['by admin', 'by client'] });
    }
    const audit = await owner('b').begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId()]);
      return tx.unsafe(
        `select request_id from tenant.audit_log
          where tenant_id = $1::uuid and action = 'test.sealed' order by request_id`,
        [tenantId()],
      );
    });
    expect(audit.map((r) => r.request_id)).toEqual(['by admin', 'by client']);
    const onB = await rowsOf('b');
    expect(onB['tenant.audit_log']).toBe(2);
    expect(onB['tenant.outbox']).toBe(2);
    expect(onB['hosting.tenants']).toBe(1);
    expect(await rowsOf('main')).toEqual({});
  });

  it('4. as migrator: the forEachTenant of an online step reaches the tenant on b, acting on this tenant only', async () => {
    const visited: string[] = [];
    const acted: { database: string | undefined; audit: number }[] = [];
    const step: OnlineStep = {
      id: STEP_ID,
      async run(ctx) {
        await ctx.forEachTenant(async (db, id) => {
          visited.push(id);
          if (id !== tenantId()) return;
          acted.push(
            await db.read(async (tx) => {
              const [row] = await tx.query<{ name: string; audit: number }>(
                `select current_database() as name,
                        (select count(*)::int from tenant.audit_log where tenant_id = $1::uuid) as audit`,
                [tx.tenantId],
              );
              return { database: row?.name, audit: Number(row?.audit) };
            }),
          );
        });
      },
    };
    const result = await runOnline({ env, steps: [step], schema: SCHEMA, log: () => {} });
    expect(result).toEqual({ ran: [STEP_ID], skipped: [] });
    expect(visited.filter((id) => id === tenantId())).toHaveLength(1);
    expect(acted).toEqual([{ database: 'erp_multi_b', audit: 2 }]);
    const [done] = (await platform?.unsafe(
      `select status from ${SCHEMA}.online_steps where id = $1`,
      [STEP_ID],
    )) ?? [{}];
    expect(done?.status).toBe('done');
    const [real] = (await platform?.unsafe(
      'select count(*)::int as n from meta.online_steps where id = $1',
      [STEP_ID],
    )) ?? [{}];
    expect(real?.n).toBe(0);
  });

  it('5. probeIsolation reaches b through the admin credential and reports no defect', async () => {
    const report = await probeIsolation({ env, databaseIds: ['b'] });
    expect(report.databases.map((d) => [d.id, d.defects])).toEqual([['b', []]]);
    expect(report.databases[0]?.relations).toBeGreaterThan(0);
    expect(report.ok).toBe(true);
  });

  it('5a. probeIsolation without a list probes every database the role reaches: main and b (TS6AS11)', async () => {
    const report = await probeIsolation({ env });
    expect(report.databases.map((d) => [d.id, d.defects])).toEqual([
      ['b', []],
      ['main', []],
    ]);
    expect(report.ok).toBe(true);
  });

  it("5b. the change feed's heads and expiry and the dated parts' status and owner run reach b (TS6A merge of main)", async () => {
    expect(await datedPartsDatabaseIds({ env })).toEqual(['b', 'main']);
    const parts = await datedPartsStatus('b', { env });
    expect(new Set(parts.map((p) => p.parent)).size).toBeGreaterThan(0);
    // The run after the migrations made every part: the owner run has nothing left to create but
    // a day that became due since, at midnight UTC.
    const actions = await maintainDatedParts('b', { env });
    const made = actions.filter((a) => a.action === 'created').map((a) => a.part);
    const migratedAt = new Date(inject('migrationsStartedAt'));
    expect(madeTooLate(made, migratedAt, new Date())).toEqual([]);
    // The two feed calls read the process environment: that of this file for the case, with every
    // other URL (the `_B` ones of a split run) empty.
    try {
      for (const name of Object.keys(process.env).filter((n) => /DATABASE_URL/.test(n))) {
        vi.stubEnv(name, '');
      }
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value ?? '');
      const { horizon, heads } = await readFeedHeads('b', null);
      expect(horizon).toBeGreaterThan(0n);
      // The tenant of this file wrote to b (case 1), so b's ticks hold it.
      expect(heads.has(tenantId())).toBe(true);
      await expireFeed('b');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('5c. purgeOrder and purgeTenantBatch empty the tenant on b only, not its neighbour there and no copy on main, and refuse without the key (TS6B merge of T11F)', async () => {
    const [doomed, neighbour] = [
      await createMultiTenant(fixture, 'b'),
      await createMultiTenant(fixture, 'b'),
    ];
    // Rows with the same tenant id on main (as a moved tenant's old copy) show which database a
    // call reached.
    await plant('b', doomed.tenantId);
    await plant('main', doomed.tenantId);
    await plant('b', neighbour.tenantId);
    const before = {
      doomed: await rowsOf('b', doomed.tenantId),
      copy: await rowsOf('main', doomed.tenantId),
      neighbour: await rowsOf('b', neighbour.tenantId),
    };
    expect(Object.keys(before.doomed).length).toBeGreaterThan(50);
    expect(before.copy).toEqual(before.doomed);
    // Both read the process environment, as in case 5b.
    try {
      for (const name of Object.keys(process.env).filter((n) => /DATABASE_URL/.test(n))) {
        vi.stubEnv(name, '');
      }
      for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value ?? '');
      // Nothing is warm: each call finds b's credential itself.
      resetRegistryCaches();
      vi.stubEnv('DATABASE_SECRET_KEYS', '');
      for (const refused of [
        await rejection(purgeOrder('b')),
        await rejection(purgeTenantBatch(doomed.tenantId, 'audit_log', 1000)),
      ]) {
        expect(refused).toBeInstanceOf(SealError);
        expectClean(refused);
      }
      expect(await rowsOf('b', doomed.tenantId)).toEqual(before.doomed);

      vi.stubEnv('DATABASE_SECRET_KEYS', env.DATABASE_SECRET_KEYS ?? '');
      resetRegistryCaches();
      const order = await purgeOrder('b');
      resetRegistryCaches();
      await closeTenantToChanges(doomed.tenantId);
      const deleted: Record<string, number> = {};
      for (const table of order) {
        for (;;) {
          const n = await purgeTenantBatch(doomed.tenantId, table, 1000);
          if (n === 0) break;
          deleted[`tenant.${table}`] = (deleted[`tenant.${table}`] ?? 0) + n;
        }
      }
      expect(deleted).toEqual(before.doomed);
    } finally {
      vi.unstubAllEnvs();
    }
    expect(await rowsOf('b', doomed.tenantId)).toEqual({ 'hosting.tenants': 1 });
    expect(await rowsOf('main', doomed.tenantId)).toEqual(before.copy);
    expect(await rowsOf('b', neighbour.tenantId)).toEqual(before.neighbour);
  });

  it('5d. the batch purge of a deletion (purgeOrder, purgeTenantBatch) as admin reaches b (T11F merged with TS6A)', async () => {
    const order = await purgeOrder('b', env);
    const before = await rowsOf('b');
    const [table] = order.filter((name) => (before[`tenant.${name}`] ?? 0) > 0);
    if (!table) throw new Error('the tenant of this file has no row on b');
    await closeTenantToChanges(tenantId(), env);
    expect(await purgeTenantBatch(tenantId(), table, 10_000, env)).toBe(before[`tenant.${table}`]);
    expect(await purgeTenantBatch(tenantId(), table, 10_000, env)).toBe(0);
    const { [`tenant.${table}`]: _gone, ...rest } = before;
    expect(await rowsOf('b')).toEqual(rest);
  });

  it('6. purgeTenantData as admin empties the rows of the tenant on b and leaves its hosting row', async () => {
    await purgeTenantData(tenantId(), env);
    const onB = await rowsOf('b');
    expect(Object.keys(onB).filter((table) => table.startsWith('tenant.'))).toEqual([]);
    expect(onB['hosting.tenants']).toBe(1);
    expect(await rowsOf('main')).toEqual({});
  });

  it('7. tenantDatabaseIds lists main and b; then tenantPool answers synchronously for each role', async () => {
    resetRegistryCaches();
    for (const role of ROLES) {
      expect(thrown(() => tenantPool('b', role, env))).toBeInstanceOf(UnknownDatabaseError);
    }
    expect(await tenantDatabaseIds({ env })).toEqual(['b', 'main']);
    for (const role of ROLES) {
      expect(await tenantDatabaseIds({ env, role })).toEqual(['b', 'main']);
      const [row] = await tenantPool('b', role, env).unsafe(
        'select current_database() as name, session_user as login',
      );
      expect(row).toEqual({ name: 'erp_multi_b', login: `erp_${role}` });
    }
  });

  it('8. without the key list, or with its key removed, b fails with SealError or UnknownDatabaseError naming no URL or password', async () => {
    const noKeys: Env = { ...env };
    delete noKeys.DATABASE_SECRET_KEYS;
    const otherRing = `k2:${randomBytes(32).toString('base64')}`;
    secrets.push(otherRing.slice(3));
    const keyRemoved: Env = { ...env, DATABASE_SECRET_KEYS: otherRing };
    // No cache reset: the credentials opened under this file's ring are warm (case 7).
    for (const bad of [noKeys, keyRemoved]) {
      const errors: Error[] = [];
      const expectSeal = (error: Error): void => {
        expect(error).toBeInstanceOf(SealError);
        errors.push(error);
      };
      for (const role of ROLES) {
        const unknown = thrown(() => tenantPool('b', role, bad));
        expect(unknown).toBeInstanceOf(UnknownDatabaseError);
        errors.push(unknown);
        expectSeal(await rejection(tenantDbFor(tenantId(), role, bad).read(async () => {})));
        expectSeal(await rejection(tenantDatabaseIds({ env: bad, role })));
      }
      for (const role of APP_ROLES) {
        expectSeal(await rejection(commitChange(tenantDbFor(tenantId(), role, bad), change('no'))));
      }
      expectSeal(await rejection(purgeTenantData(tenantId(), bad)));
      expectSeal(await rejection(purgeOrder('b', bad)));
      // The probe names what it cannot open instead of ending there (T12HS03).
      const report = await probeIsolation({ env: bad, databaseIds: ['b'] });
      expect(report).toMatchObject({
        ok: false,
        databases: [],
        unreached: [{ id: 'b', reason: 'SEAL_FAILED' }],
      });
      for (const error of errors) expectClean(error);
    }
    // Nothing of the refused writes reached b.
    expect(Object.keys(await rowsOf('b')).filter((t) => t.startsWith('tenant.'))).toEqual([]);
  });
});
