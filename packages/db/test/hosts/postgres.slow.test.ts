// The host `postgres` against databases an operator could have made (TS6BS02,
// docs/design/part-30.md 2.10 stage 2). A slow test: collected only with ERP_SLOW_TESTS=1
// (vitest.config.ts). It makes databases `ts6b<hex>…` as the local superuser, no role, and drops
// them.
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';
import { HostError, hostFor, type ProviderRef } from '../../src/hosts/index.ts';
import { LOCAL_SUPERUSER, unsafeDbEnv } from '../../src/testing.ts';

const PREFIX = `ts6b${randomBytes(4).toString('hex')}`;
const CASE_MS = 60_000;

/** The owner URL of a database on the local server. */
function urlOf(database: string, edit: (url: URL) => void = () => {}): string {
  const url = new URL(unsafeDbEnv('superuser').CLIENT_PLATFORM_DATABASE_URL ?? '');
  url.pathname = `/${database}`;
  edit(url);
  return url.href;
}
const superuser = postgres(urlOf('postgres'), { max: 1, onnotice: () => {} });

afterAll(async () => {
  const rows = await superuser`select datname::text as name from pg_database`;
  for (const { name } of rows) {
    if (String(name).startsWith(PREFIX)) {
      await superuser.unsafe(`drop database if exists "${name}" with (force)`);
    }
  }
  await superuser.end({ timeout: 5 });
}, CASE_MS);

let made = 0;
/** A new database, with `sql` run in it. */
async function newDatabase(sql = ''): Promise<string> {
  const name = `${PREFIX}_${++made}`;
  await superuser.unsafe(`create database "${name}" template template0`);
  if (sql) await run(name, sql);
  return name;
}
async function run(database: string, sql: string): Promise<void> {
  const db = postgres(urlOf(database), { max: 1, onnotice: () => {} });
  try {
    await db.unsafe(sql);
  } finally {
    await db.end({ timeout: 5 });
  }
}

async function create(ownerUrl: string, providerRef: ProviderRef = {}) {
  const saved: ProviderRef[] = [];
  const outcome = await hostFor('postgres', { ownerUrl })
    .create({
      id: PREFIX,
      kind: 'dedicated',
      region: 'ca',
      providerRef,
      saveRef: async (ref) => {
        saved.push(ref);
      },
    })
    .catch((e: unknown) => e);
  if (outcome instanceof HostError) {
    // Refused: nothing is saved, and the error tells nothing of the URL.
    expect(saved).toEqual([]);
    for (const text of [String(outcome.stack), JSON.stringify(outcome), inspect(outcome)]) {
      expect(text).not.toContain(LOCAL_SUPERUSER.password);
      expect(text).not.toContain(ownerUrl);
      expect(text).not.toContain(LOCAL_SUPERUSER.name);
    }
    expect(outcome.cause).toBeUndefined();
    return { code: outcome.code, sqlstate: outcome.sqlstate, message: outcome.message };
  }
  if (outcome instanceof Error) throw outcome;
  return { result: outcome as Awaited<ReturnType<ReturnType<typeof hostFor>['create']>>, saved };
}

describe('the host "postgres"', () => {
  it(
    'accepts an empty database, saves where it is, and answers a URL that opens it',
    async () => {
      const database = await newDatabase();
      const { result, saved } = await create(urlOf(database));
      const ref = {
        host: new URL(urlOf(database)).hostname,
        port: new URL(urlOf(database)).port || '5432',
        database,
      };
      expect(saved).toEqual([ref]);
      expect(result).toMatchObject({ poolerHost: null, providerRef: ref });
      const db = postgres(result?.ownerUrl ?? '', { max: 1 });
      try {
        const [row] = await db`select current_database()::text as name`;
        expect(row?.name).toBe(database);
      } finally {
        await db.end({ timeout: 5 });
      }
    },
    CASE_MS,
  );

  it(
    'refuses a database that holds one table, view, sequence, function or schema',
    async () => {
      for (const sql of [
        'create table public.t (a int)',
        'create view public.v as select 1 as a',
        'create sequence public.s',
        'create function public.f() returns int language sql as $$ select 1 $$',
        'create schema app',
      ]) {
        const refused = await create(urlOf(await newDatabase(sql)));
        expect(refused.code, sql).toBe('not_empty');
      }
    },
    CASE_MS,
  );

  it(
    'takes a database with an extension for empty, but not a table beside it',
    async () => {
      const database = await newDatabase(
        'create extension pg_stat_statements; create schema x; create extension pgcrypto schema x',
      );
      expect((await create(urlOf(database))).code).toBe('not_empty');
      await run(database, 'drop schema x cascade');
      expect((await create(urlOf(database))).code).toBeUndefined();
      await run(database, 'create table public.t (a int)');
      expect((await create(urlOf(database))).code).toBe('not_empty');
    },
    CASE_MS,
  );

  it(
    'accepts the same database again when it is filled, and no other one under the same id',
    async () => {
      const database = await newDatabase();
      const ref = (await create(urlOf(database))).result?.providerRef ?? {};
      await run(database, 'create schema tenant; create table tenant.t (a int)');
      const again = await create(urlOf(database), ref);
      expect(again.saved).toEqual([ref]);
      expect(again.result?.providerRef).toEqual(ref);

      const other = await newDatabase();
      const refused = await create(urlOf(other), ref);
      expect(refused.code).toBe('mismatch');
      expect(refused.message).toContain('another database');
    },
    CASE_MS,
  );

  it(
    'refuses a URL that breaks a rule, though the database behind it is empty',
    async () => {
      const database = await newDatabase();
      const good = urlOf(database);
      const { host } = new URL(good);
      const broken: Record<string, string> = {
        protocol: good.replace(/^postgres(ql)?:/, 'http:'),
        user: good.replace(`${LOCAL_SUPERUSER.name}:`, ':'),
        host: good.replace(host, `${host},${host}`),
        database: urlOf(''),
        pooler: urlOf(database, (u) => u.searchParams.set('pgbouncer', 'true')),
        parameter: urlOf(database, (u) => u.searchParams.set('host', 'localhost')),
        sslmode: good.replace(host, 'db.example.com'),
        'sslmode require': `${good.replace(host, 'db.example.com')}?sslmode=require`,
      };
      for (const [rule, url] of Object.entries(broken)) {
        expect((await create(url)).code, rule).toBe('owner_url');
      }
      expect((await create(good)).code).toBeUndefined();
    },
    CASE_MS,
  );

  it(
    'turns the errors of the server and of the connection into "failed"',
    async () => {
      expect(await create(urlOf(`${PREFIX}_missing`))).toMatchObject({
        code: 'failed',
        sqlstate: '3D000',
      });
      // The certificate of a local server names `localhost` at most, never its address (and a
      // machine may trust it for `localhost`); a server without TLS is refused as well.
      const database = await newDatabase();
      const strict = urlOf(database, (u) => {
        u.hostname = '127.0.0.1';
        u.searchParams.set('sslmode', 'verify-full');
      });
      expect(await create(strict)).toMatchObject({ code: 'failed', sqlstate: undefined });
      expect(await create(urlOf(database, (u) => (u.port = '1')))).toMatchObject({
        code: 'failed',
        sqlstate: undefined,
      });
    },
    CASE_MS,
  );

  it(
    'never removes a database',
    async () => {
      const database = await newDatabase();
      const ownerUrl = urlOf(database);
      const ref = (await create(ownerUrl)).result?.providerRef ?? {};
      await expect(
        hostFor('postgres', { ownerUrl }).remove({ id: PREFIX, providerRef: ref }),
      ).rejects.toMatchObject({ name: 'HostError', code: 'not_removable' });
      expect((await create(ownerUrl, ref)).code).toBeUndefined();
    },
    CASE_MS,
  );
});
