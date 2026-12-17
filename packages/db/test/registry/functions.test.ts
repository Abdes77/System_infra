// The registry of tenant databases (TS6AS01, docs/design/part-30.md 3.1 and 5.1 case 7): the
// columns of `platform.databases` with their defaults and checks, `platform.database_credentials`,
// and the two functions every app role reads them through. Rows that `databases_list` must see
// are written in a database copied from the run's scratch template, never in the shared test
// platform database (other files place tenants on `main` at the same time); `main` is only read.
// Every id written is unique to the run.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { is } from 'drizzle-orm';
import { getTableConfig, PgTable } from 'drizzle-orm/pg-core';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbRole, Row } from '../../src/contract.ts';
import { commandEnv, type Env, loadDbEnv, localDbEnv } from '../../src/env.ts';
import { migrate } from '../../src/migrate.ts';
import { platformApi } from '../../src/platform-api.ts';
import { databaseCredentials, databases } from '../../src/schema/platform.ts';
import { createFromScratchTemplate, LOCAL_SUPERUSER, withConn } from '../../src/testing.ts';

const SCRATCH_PREFIX = 'erp_ts6a_reg_';
const SCRATCH_TIMEOUT_MS = 120_000;
/** A run's unique part of every id this file writes: lower-case letters and digits only. */
const run = `r${randomBytes(4).toString('hex')}`;

type Sql = ReturnType<typeof postgres>;

/** A URL of the run's platform database with another database name, user or password. */
function platformUrlFor(role: DbRole, db?: string, as?: { name: string; password: string }) {
  const url = new URL(loadDbEnv(role, commandEnv(undefined)).platformUrl);
  if (db !== undefined) url.pathname = `/${db}`;
  if (as) {
    url.username = as.name;
    url.password = as.password;
  }
  return url;
}

/** One statement as the local superuser in the database `postgres` (psql, as the helpers do). */
function superuserSql(text: string): string {
  // The password travels in the environment of psql, not in its arguments.
  const url = platformUrlFor('migrator', 'postgres', { name: LOCAL_SUPERUSER.name, password: '' });
  const r = spawnSync(
    'psql',
    ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '-At', '-d', url.toString(), '-c', text],
    { encoding: 'utf8', env: { ...process.env, PGPASSWORD: LOCAL_SUPERUSER.password } },
  );
  if (r.error || r.status !== 0) {
    throw new Error(`psql failed: ${r.error ? r.error.message : r.stderr.trim()}`);
  }
  return r.stdout.trim();
}

/**
 * Creates the scratch database: a copy of the scratch template or, without one, a database
 * migrated here as the global setup migrates the template. Scratch databases of this file older
 * than 15 minutes (a killed run) are dropped first.
 */
async function createScratch(): Promise<string> {
  const stale = superuserSql(
    `select datname from pg_database
      where datname ~ '^${SCRATCH_PREFIX}[0-9]+_[0-9a-f]+$'
        and split_part(datname, '_', 4)::bigint < extract(epoch from now()) - 900`,
  )
    .split('\n')
    .filter(Boolean);
  for (const name of stale) superuserSql(`drop database if exists "${name}" with (force)`);
  const name = `${SCRATCH_PREFIX}${Math.floor(Date.now() / 1000)}_${randomBytes(4).toString('hex')}`;
  if (!createFromScratchTemplate(name, superuserSql)) {
    superuserSql(`create database "${name}" owner erp_migrator`);
    const env: Env = {};
    for (const [key, value] of Object.entries(localDbEnv('test'))) {
      if (!value) continue;
      const url = new URL(value);
      url.pathname = `/${name}`;
      env[key] = url.toString();
    }
    await migrate({ env, log: () => {}, retryPauseMs: 50 });
  }
  return name;
}

/** The process environment with every database URL pointed at `db` (for `platformApi`). */
function envFor(db: string): Env {
  const env: Env = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value === undefined) continue;
    if (key.endsWith('URL') && /^postgres(ql)?:\/\//.test(value)) {
      const url = new URL(value);
      url.pathname = `/${db}`;
      env[key] = url.toString();
    } else {
      env[key] = value;
    }
  }
  return env;
}

class Rollback extends Error {}

/** The SQLSTATE a statement is refused with, or 'accepted'; nothing it does is kept. */
async function codeOf(sql: Sql, text: string, params: unknown[] = []): Promise<string> {
  try {
    await sql.begin(async (tx) => {
      await tx.unsafe(text, params as never[]);
      throw new Rollback();
    });
    return 'accepted';
  } catch (error) {
    if (error instanceof Rollback) return 'accepted';
    return String((error as { code?: unknown }).code ?? error);
  }
}

let scratch = '';
const conns: Record<string, Sql> = {};
/** A connection to the scratch database as one of the roles (or the local superuser). */
const on = (who: 'client' | 'admin' | 'migrator' | 'superuser'): Sql => {
  const found = conns[who];
  if (found) return found;
  const url =
    who === 'superuser'
      ? platformUrlFor('migrator', scratch, LOCAL_SUPERUSER)
      : platformUrlFor(who, scratch);
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  conns[who] = sql;
  return sql;
};

const id = (suffix: string): string => `${run}${suffix}`;

beforeAll(async () => {
  scratch = await createScratch();
  const m = on('migrator');
  await m.unsafe(
    `insert into platform.databases (id, region, kind, host, state, accepts_new, touched_at)
     values ($1, 'eu', 'dedicated', 'neon', 'preparing', false, null),
            ($2, 'ca', 'restore', 'local', 'draining', true, '2026-12-01T10:00:00Z'),
            ($3, 'eu', 'shared', 'postgres', 'retired', false, null)`,
    [id('b'), id('a'), id('c')],
  );
  await m.unsafe(
    `insert into platform.database_credentials (database_id, role, sealed, key_id)
     values ($1, 'client', $2, 'k1'), ($1, 'admin', $3, 'k1'), ($1, 'superuser', $4, 'k1'),
            ($5, 'admin', $6, 'k1')`,
    [
      id('a'),
      `sealed-client-${run}`,
      `sealed-admin-${run}`,
      `sealed-superuser-${run}`,
      id('b'),
      `sealed-admin-b-${run}`,
    ],
  );
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await Promise.all(Object.values(conns).map((c) => c.end({ timeout: 5 })));
  if (scratch) superuserSql(`drop database if exists "${scratch}" with (force)`);
}, SCRATCH_TIMEOUT_MS);

describe('platform.databases (migration 3000)', () => {
  it('main reads shared, postgres, active and accepting, with the other defaults', async () => {
    const [main] = await withConn('migrator', 'platform', (c) =>
      c.query(
        `select kind, host, state, accepts_new, max_tenants, max_bytes::text as max_bytes,
                provider_ref, size_bytes, size_measured_at, touched_at,
                created_at is not null as created, updated_at is not null as updated
           from platform.databases where id = 'main'`,
      ),
    );
    expect(main).toEqual({
      kind: 'shared',
      host: 'postgres',
      state: 'active',
      accepts_new: true,
      max_tenants: 2000,
      max_bytes: '1099511627776',
      provider_ref: {},
      size_bytes: null,
      size_measured_at: null,
      touched_at: null,
      created: true,
      updated: true,
    });
  });

  it('each check refuses a value outside its list (23514), and takes every value of it', async () => {
    const m = on('migrator');
    const insert = (column: string, value: string) =>
      codeOf(
        m,
        `insert into platform.databases (id, region, state, ${column})
         values ($1, 'eu', 'retired', $2::${column === 'provider_ref' ? 'jsonb' : 'text'}${
           column.startsWith('max_') ? '::bigint' : ''
         })`,
        [id(`x${column.replaceAll('_', '')}`), value],
      );
    const refused = {
      kind: await insert('kind', 'other'),
      host: await insert('host', 'aws'),
      max_tenants: await insert('max_tenants', '0'),
      max_bytes: await insert('max_bytes', '0'),
      provider_ref: await insert('provider_ref', '[]'),
      state: await codeOf(
        m,
        `insert into platform.databases (id, region, state) values ($1, 'eu', 'gone')`,
        [id('xstate')],
      ),
      role: await codeOf(
        m,
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ('main', 'Client', 'x', 'k1')`,
      ),
    };
    expect(refused).toEqual({
      kind: '23514',
      host: '23514',
      max_tenants: '23514',
      max_bytes: '23514',
      provider_ref: '23514',
      state: '23514',
      role: '23514',
    });
    const allowed: [string, string[]][] = [
      ['kind', ['shared', 'dedicated', 'restore']],
      ['host', ['neon', 'postgres', 'local']],
    ];
    for (const [column, values] of allowed) {
      for (const value of values) {
        expect(await insert(column, value), `${column} ${value}`).toBe('accepted');
      }
    }
    for (const state of ['preparing', 'active', 'draining', 'disabled', 'retired']) {
      expect(
        await codeOf(
          m,
          `insert into platform.databases (id, region, state) values ($1, 'eu', $2)`,
          [id(`s${state}`), state],
        ),
        state,
      ).toBe('accepted');
    }
  });

  it('the Drizzle description of both tables equals the catalog', async () => {
    const CATALOG = `
      select c.relname::text as name,
             (select json_agg(json_build_array(a.attname, format_type(a.atttypid, a.atttypmod),
                                               a.attnotnull, a.atthasdef) order by a.attname)
                from pg_attribute a
               where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped)::text as columns,
             (select string_agg(a.attname::text, ',' order by k.pos)
                from pg_index i, unnest(i.indkey::int2[]) with ordinality k(attnum, pos)
                join pg_attribute a on a.attrelid = c.oid and a.attnum = k.attnum
               where i.indrelid = c.oid and i.indisprimary) as key,
             coalesce((select string_agg(o.conname::text, ',' order by o.conname)
                         from pg_constraint o
                        where o.conrelid = c.oid and o.contype = 'c'), '') as checks
        from pg_class c join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'platform' and c.relname in ('databases', 'database_credentials')`;
    const rows = await withConn('migrator', 'platform', (c) =>
      c.query<{ name: string; columns: string; key: string; checks: string }>(CATALOG),
    );
    const byName = (x: unknown[], y: unknown[]) => String(x[0]).localeCompare(String(y[0]));
    for (const table of [databases, databaseCredentials]) {
      expect(is(table, PgTable)).toBe(true);
      const t = getTableConfig(table);
      expect(t.schema).toBe('platform');
      const real = rows.find((r) => r.name === t.name);
      expect(real, `platform.${t.name} does not exist`).toBeDefined();
      const composite = t.primaryKeys.map((k) => k.columns.map((c) => c.name).join(','));
      const single = t.columns.filter((c) => c.primary).map((c) => c.name);
      const described = {
        columns: t.columns
          .map((c) => [c.name, c.getSQLType(), c.notNull, c.default !== undefined])
          .sort(byName),
        key: [...composite, ...single].join(';'),
        checks: t.checks
          .map((c) => c.name)
          .sort()
          .join(','),
      };
      const found = {
        columns: (JSON.parse(real?.columns ?? '[]') as unknown[][]).sort(byName),
        key: real?.key,
        checks: real?.checks,
      };
      expect(described, `platform.${t.name}`).toEqual(found);
    }
  });
});

describe('platform_api.databases_list', () => {
  it('lists every database that is not retired, ordered by id, as erp_client and erp_admin', async () => {
    const expected = [
      { id: 'main', kind: 'shared', host: 'postgres', region: 'eu', state: 'active' },
      { id: id('a'), kind: 'restore', host: 'local', region: 'ca', state: 'draining' },
      { id: id('b'), kind: 'dedicated', host: 'neon', region: 'eu', state: 'preparing' },
    ];
    for (const who of ['client', 'admin'] as const) {
      const rows = await on(who).unsafe('select * from platform_api.databases_list()');
      const listed = rows.map((r: Row) => ({
        id: r.id,
        kind: r.kind,
        host: r.host,
        region: r.region,
        state: r.state,
      }));
      // The scratch copy holds `main` and this file's rows only; the retired one is missing.
      expect(listed, who).toEqual(expected);
      expect(Object.keys(rows[0] ?? {}).sort(), who).toEqual(
        ['accepts_new', 'host', 'id', 'kind', 'region', 'state', 'touched_at'].sort(),
      );
    }
  });

  it('platformApi().databases_list() answers the camelCase entries', async () => {
    const list = await platformApi('client', envFor(scratch)).databases_list();
    expect(list.map((d) => d.id)).toEqual(['main', id('a'), id('b')]);
    expect(list.find((d) => d.id === id('a'))).toEqual({
      id: id('a'),
      kind: 'restore',
      host: 'local',
      region: 'ca',
      state: 'draining',
      acceptsNew: true,
      touchedAt: new Date('2026-12-01T10:00:00Z'),
    });
    expect(list.find((d) => d.id === id('b'))).toMatchObject({
      acceptsNew: false,
      touchedAt: null,
    });
    expect(list.some((d) => d.id === id('c'))).toBe(false);
  });
});

describe('platform_api.database_endpoint', () => {
  const endpoint = async (who: 'client' | 'admin' | 'migrator' | 'superuser', db: string) => {
    const [row] = await on(who).unsafe(
      'select platform_api.database_endpoint($1::pg_catalog.text) as sealed',
      [db],
    );
    return (row as Row | undefined)?.sealed ?? null;
  };

  it('hosting: 7. as erp_client returns the client row only, as erp_admin the admin row only, null without a row', async () => {
    expect(await endpoint('client', id('a'))).toBe(`sealed-client-${run}`);
    expect(await endpoint('admin', id('a'))).toBe(`sealed-admin-${run}`);
    // `b` holds an admin row only: the client gets nothing of it.
    expect(await endpoint('client', id('b'))).toBeNull();
    expect(await endpoint('admin', id('b'))).toBe(`sealed-admin-b-${run}`);
    // No row: an unknown database, a retired one without credentials, `main` here.
    expect(await endpoint('client', id('c'))).toBeNull();
    expect(await endpoint('admin', id('zz'))).toBeNull();
    expect(await endpoint('client', 'main')).toBeNull();
    // A login name without the `erp_` prefix maps to no role, whatever rows exist.
    expect(await endpoint('superuser', id('a'))).toBeNull();
    // Through platformApi.
    const env = envFor(scratch);
    expect(await platformApi('client', env).database_endpoint(id('a'))).toBe(
      `sealed-client-${run}`,
    );
    expect(await platformApi('admin', env).database_endpoint(id('a'))).toBe(`sealed-admin-${run}`);
    expect(await platformApi('client', env).database_endpoint(id('zz'))).toBeNull();
  });

  it('hosting: 7. erp_client and erp_admin get 42501 on select, insert, update and delete of platform.database_credentials', async () => {
    const statements = [
      'select * from platform.database_credentials',
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ('main', 'client', 'x', 'k1')`,
      `update platform.database_credentials set sealed = 'x'`,
      'delete from platform.database_credentials',
    ];
    for (const who of ['client', 'admin'] as const) {
      // In the shared platform database (every statement is refused; each runs in a rolled-back
      // transaction all the same) and in the scratch copy, which holds rows.
      for (const text of statements) {
        const shared = await withConn(who, 'platform', async (c) => {
          await c.query('begin');
          try {
            await c.query(text);
            return 'accepted';
          } catch (error) {
            return String((error as { code?: unknown }).code ?? error);
          } finally {
            await c.query('rollback');
          }
        });
        expect(shared, `${who}: ${text}`).toBe('42501');
        expect(await codeOf(on(who), text), `${who} (scratch): ${text}`).toBe('42501');
      }
    }
  });
});
