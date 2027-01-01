// The host `local` on the local server (TS6BS02, docs/design/part-30.md 2.10 stage 2). A slow
// test: collected only with ERP_SLOW_TESTS=1 (vitest.config.ts). It makes databases
// `erp_db_ts6b<hex>…` only, no role, and drops them.
import { randomBytes } from 'node:crypto';
import net from 'node:net';
import postgres, { type Sql } from 'postgres';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { hostFor, type ProviderRef } from '../../src/hosts/index.ts';
import { unsafeDbEnv } from '../../src/testing.ts';

const PREFIX = `ts6b${randomBytes(4).toString('hex')}`;
const CASE_MS = 60_000;
let made = 0;
const newId = (): string => `${PREFIX}_${++made}`;

const serverUrl = new URL(unsafeDbEnv('superuser').CLIENT_PLATFORM_DATABASE_URL ?? '');
serverUrl.pathname = '/postgres';
const superuser = postgres(serverUrl.href, { max: 1, onnotice: () => {} });

afterAll(async () => {
  const rows = await superuser`select datname::text as name from pg_database`;
  for (const { name } of rows) {
    if (String(name).startsWith(`erp_db_${PREFIX}`)) {
      await superuser.unsafe(`drop database if exists "${name}" with (force)`);
    }
  }
  await superuser.end({ timeout: 5 });
}, CASE_MS);

const host = hostFor('local');
const ownerOf = async (database: string): Promise<string | null> => {
  const [row] = await superuser`
    select pg_get_userbyid(datdba)::text as owner from pg_database where datname = ${database}`;
  return row ? String(row.owner) : null;
};

/** One run of `create`, as `pnpm db:create` does it: the reference is kept as it is saved. */
async function create(id: string, providerRef: ProviderRef = {}) {
  const events: string[] = [];
  const saved: ProviderRef[] = [];
  const result = await host.create({
    id,
    kind: 'dedicated',
    region: 'eu',
    providerRef,
    saveRef: async (ref) => {
      events.push(`saved, owner ${await ownerOf(`erp_db_${id}`)}`);
      saved.push(ref);
    },
  });
  events.push('created');
  return { result, saved, events };
}

async function on<T>(url: string, fn: (sql: Sql) => Promise<T>): Promise<T> {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    return await fn(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

describe('the host "local"', () => {
  it(
    'makes erp_db_<id>, owned by erp_migrator, and saves the reference once before it answers',
    async () => {
      const id = newId();
      const database = `erp_db_${id}`;
      const { result, saved, events } = await create(id);
      expect(events).toEqual(['saved, owner erp_migrator', 'created']);
      expect(saved).toEqual([{ database }]);
      expect(result).toMatchObject({ poolerHost: null, providerRef: { database } });
      const [row] = await on(
        result.ownerUrl,
        (sql) => sql`
          select current_database()::text as db, rolsuper from pg_roles where rolname = current_user`,
      );
      expect(row).toMatchObject({ db: database, rolsuper: true });
    },
    CASE_MS,
  );

  it(
    'uses the database that exists and loses nothing, with and without the stored reference',
    async () => {
      const id = newId();
      const first = await create(id);
      await on(
        first.result.ownerUrl,
        (sql) => sql`create table public.kept as select 42 as answer`,
      );
      for (const ref of [{}, first.result.providerRef]) {
        const again = await create(id, ref);
        expect(again.result).toEqual(first.result);
        expect(again.events).toEqual(['saved, owner erp_migrator', 'created']);
        const rows = await on(again.result.ownerUrl, (sql) => sql`select answer from public.kept`);
        expect(rows[0]?.answer).toBe(42);
      }
    },
    CASE_MS,
  );

  it(
    'makes one database when two runs start at once',
    async () => {
      const id = newId();
      const [a, b] = await Promise.all([create(id), create(id)]);
      expect(a.result).toEqual(b.result);
      expect(await ownerOf(`erp_db_${id}`)).toBe('erp_migrator');
    },
    CASE_MS,
  );

  it(
    'removes it while somebody is connected, and a second time without an error',
    async () => {
      const id = newId();
      const { result } = await create(id);
      const other = postgres(result.ownerUrl, { max: 1, onnotice: () => {} });
      try {
        await other`select 1`;
        const input = { id, providerRef: result.providerRef };
        await host.remove(input);
        expect(await ownerOf(`erp_db_${id}`)).toBeNull();
        await host.remove(input);
      } finally {
        await other.end({ timeout: 5 });
      }
    },
    CASE_MS,
  );

  it(
    'finds the database without making one, and never one of another owner',
    async () => {
      const id = newId();
      const database = `erp_db_${id}`;
      expect(await host.find?.({ id, providerRef: {} })).toBeNull();
      expect(await ownerOf(database)).toBeNull();
      const { ownerUrl } = (await create(id)).result;
      for (const providerRef of [{}, { database }]) {
        const found = await host.find?.({ id, providerRef });
        expect(found).toEqual({ ownerUrl, providerRef: { database } });
      }
      await superuser.unsafe(`alter database "${database}" owner to local_superuser`);
      await expect(host.find?.({ id, providerRef: {} })).rejects.toMatchObject({
        code: 'mismatch',
      });
    },
    CASE_MS,
  );

  it(
    'refuses a database of that name with another owner, and leaves it as it is',
    async () => {
      const id = newId();
      const database = `erp_db_${id}`;
      await superuser.unsafe(`create database "${database}" template template0`);
      const owner = await ownerOf(database);
      expect(owner).not.toBe('erp_migrator');
      await expect(create(id)).rejects.toMatchObject({ name: 'HostError', code: 'mismatch' });
      expect(await ownerOf(database)).toBe(owner);
    },
    CASE_MS,
  );

  it(
    'tries no connection for a bad id, in production, or with a hosted migrator URL',
    async () => {
      const id = newId();
      const hosted = 'postgres://erp_migrator:never-print-this@db.example.com/erp';
      const connect = vi.spyOn(net.Socket.prototype, 'connect');
      const tries = async (env: Record<string, string | undefined>, name = id) => {
        connect.mockClear();
        const local = hostFor('local', { env });
        const saveRef = vi.fn(async () => {});
        const error = await local
          .create({ id: name, kind: 'shared', region: 'eu', providerRef: {}, saveRef })
          .then(
            () => null,
            (e: unknown) => e,
          );
        expect(saveRef).toHaveBeenCalledTimes(error ? 0 : 1);
        return {
          code: (error as { code?: string } | null)?.code,
          connects: connect.mock.calls.length,
        };
      };
      try {
        expect(await tries(process.env, 'Bad-Id')).toEqual({ code: 'name', connects: 0 });
        expect(await tries({ ...process.env, APP_ENV: 'production' })).toEqual({
          code: 'config',
          connects: 0,
        });
        const away = { ...process.env, MIGRATOR_PLATFORM_DATABASE_URL: hosted };
        expect(await tries(away)).toEqual({ code: 'config', connects: 0 });
        expect(await ownerOf(`erp_db_${id}`)).toBeNull();
        // The same count sees the connection of a run that is accepted.
        const accepted = await tries(process.env);
        expect(accepted.code).toBeUndefined();
        expect(accepted.connects).toBeGreaterThan(0);
      } finally {
        connect.mockRestore();
      }
    },
    CASE_MS,
  );

  it(
    'turns an SQL error into "failed" with its SQLSTATE and no cause',
    async () => {
      const id = newId();
      const database = `erp_db_${id}`;
      const { result } = await create(id);
      // The server refuses to drop a template.
      await superuser.unsafe(`alter database "${database}" is_template true`);
      try {
        const error = await host.remove({ id, providerRef: result.providerRef }).then(
          () => null,
          (e: Error) => e,
        );
        expect(error).toMatchObject({ name: 'HostError', code: 'failed', sqlstate: '42809' });
        expect(error?.cause).toBeUndefined();
        expect(`${error?.stack}${JSON.stringify(error)}`).not.toContain(database);
        expect(await ownerOf(database)).toBe('erp_migrator');
      } finally {
        await superuser.unsafe(`alter database "${database}" is_template false`);
      }
    },
    CASE_MS,
  );

  it(
    'turns a connection that fails into "failed" without the address or the password',
    async () => {
      const id = newId();
      // A server that is local but not there.
      const url = 'postgres://erp_migrator:never-print-this@127.0.0.1:1/erp';
      const nowhere = hostFor('local', {
        env: { MIGRATOR_PLATFORM_DATABASE_URL: url, MIGRATOR_TENANT_DATABASE_URL: url },
      });
      const error = await nowhere.remove({ id, providerRef: {} }).then(
        () => null,
        (e: Error) => e,
      );
      expect(error).toMatchObject({ name: 'HostError', code: 'failed' });
      expect(`${error?.stack}${JSON.stringify(error)}`).not.toMatch(/127\.0\.0\.1|never-print/);
    },
    CASE_MS,
  );
});
