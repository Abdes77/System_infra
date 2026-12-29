// Target `multi` (docs/design/part-30.md 2.8; TS6AS05a): migrated once per run by the global
// setup, each tenant database holding its own id, and the helpers of ../multi.ts. The file only
// reads `multi` and makes tenants of its own there; it never migrates it.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { logsTestFlag } from '../../../../tools/db/global-setup.mjs';
import { type Env, loadDbEnv } from '../../src/env.ts';
import { readDatabaseIdentity } from '../../src/migrate.ts';
import { createMultiTenant, type MultiTenant, multiEnv } from '../multi.ts';

let env: Env = {};
const conns = new Map<string, ReturnType<typeof postgres>>();

/** The migrator's connection to the database `id` of `multi` (`platform`, `main` or `b`). */
function on(id: string): ReturnType<typeof postgres> {
  const { platformUrl, tenantUrls } = loadDbEnv('migrator', env);
  const url = id === 'platform' ? platformUrl : (tenantUrls[id] ?? '');
  let sql = conns.get(url);
  if (!sql) {
    sql = postgres(url, { max: 1, onnotice: () => {} });
    conns.set(url, sql);
  }
  return sql;
}

/** The tenant's rows: its platform row, and its hosting and records-state rows in each database. */
async function rowsOf(tenantId: string): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  const [platform] = await on('platform').unsafe(
    'select count(*)::int as n from platform.tenants where id = $1::uuid',
    [tenantId],
  );
  if (platform?.n) out.platform = Number(platform.n);
  for (const id of ['main', 'b']) {
    const [row] = await on(id).begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      return tx.unsafe(
        `select (select count(*) from hosting.tenants where tenant_id = $1::uuid)::int
              + (select count(*) from tenant.storage_state where tenant_id = $1::uuid)::int as n`,
        [tenantId],
      );
    });
    if (row?.n) out[id] = Number(row.n);
  }
  return out;
}

beforeAll(async () => {
  env = await multiEnv();
});

afterAll(async () => {
  await Promise.all([...conns.values()].map((sql) => sql.end({ timeout: 5 })));
});

describe('target multi', () => {
  it('is migrated by the global setup: each tenant database knows its id and lacks no file', async () => {
    expect(await readDatabaseIdentity(on('main'))).toEqual({
      databaseId: 'main',
      pendingTenantMigrations: [],
    });
    expect(await readDatabaseIdentity(on('b'))).toEqual({
      databaseId: 'b',
      pendingTenantMigrations: [],
    });
  });

  it('is prepared by the global setup: b is an active database, both hold the flag of the run', async () => {
    const [b] = await on('platform').unsafe(
      `select state, accepts_new from platform.databases where id = 'b'`,
    );
    expect(b).toMatchObject({ state: 'active', accepts_new: true });
    for (const id of ['main', 'b']) {
      const [flag] = await on(id).unsafe(`select value from lifecycle.settings where key = 'logs'`);
      expect([id, flag?.value]).toEqual([id, logsTestFlag()]);
    }
  });

  it('createMultiTenant places a tenant in the database asked for; its cleanup leaves nothing', async () => {
    const made: MultiTenant[] = [];
    for (const id of ['main', 'b']) made.push(await createMultiTenant(env, id));
    const [platform] = await on('platform').unsafe(
      `select array_agg(database_id order by database_id) as ids from platform.tenants
        where id = any($1::uuid[])`,
      [made.map((t) => t.tenantId)],
    );
    expect(platform?.ids).toEqual(['b', 'main']);
    // Rows the tests of the track make: an active hosting row and a records state row.
    for (const tenant of made) {
      await on(tenant.databaseId).begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
        await tx.unsafe(`select hosting.set_state($1::uuid, 'active', null)`, [tenant.tenantId]);
        await tx.unsafe(
          `insert into tenant.storage_state (tenant_id, key, value, updated_at)
           values ($1::uuid, 'records', 'split', now())`,
          [tenant.tenantId],
        );
      });
      expect(await rowsOf(tenant.tenantId)).toEqual({ platform: 1, [tenant.databaseId]: 2 });
    }
    for (const tenant of made) {
      await tenant.remove();
      await tenant.remove();
      expect(await rowsOf(tenant.tenantId)).toEqual({});
    }
  });

  it('createMultiTenant refuses a database id the target does not have', async () => {
    await expect(createMultiTenant(env, 'c')).rejects.toThrow(/no tenant database "c"/);
  });
});
