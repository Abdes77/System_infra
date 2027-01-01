// `databaseVersions` and `pnpm db:versions` (TS6BS08; docs/design/part-30.md 2.9): what each
// database of a release has, read from the database itself, and the gate a release waits for. A
// slow test (ERP_SLOW_TESTS=1): the platform database and every tenant database are the file's
// own. A tenant database here holds the bookkeeping table only, which is all that is read;
// all.slow.test.ts looks at databases that were really migrated.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type AddressInfo, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { main as databases } from '../../../../tools/db/databases.mjs';
import { main } from '../../../../tools/db/versions.mjs';
import type { DatabaseState } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import { defaultMigrationsDir, ensureMetaTables, readMigrationFiles } from '../../src/migrate.ts';
import { DatabasesError, setCredential } from '../../src/registry-write.ts';
import { type DatabaseVersion, databaseVersions } from '../../src/versions.ts';
import { createScratch, dropScratch, SCRATCH_TIMEOUT_MS } from '../registry/scratch.ts';
import {
  createEmpty,
  dropAll,
  dropStale,
  expectClean,
  holdMulti,
  type MultiHold,
  migratorEnv,
  migratorUrlOf,
  newRing,
  register,
  wrongUrlOf,
} from './databases.ts';

const RUN_MS = 60_000;
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const RING = newRing();
const OTHER = newRing('k2');
const TENANT = readMigrationFiles(defaultMigrationsDir, 'tenant').map((f) => f.name);
const PLATFORM = readMigrationFiles(defaultMigrationsDir, 'platform').map((f) => f.name);
const FIRST = TENANT[0] as string;
const LAST = TENANT.at(-1) as string;
const NEWER = '9998_ts6b_newer.sql';
const NEWEST = '9999_ts6b_newest.sql';

let scratch = '';
let owner: postgres.Sql | undefined;
let multi: MultiHold | undefined;
const created: string[] = [];
let warned: string[] = [];

const sql = (): postgres.Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};
const env = (more: Env = {}): Env =>
  migratorEnv(scratch, { DATABASE_SECRET_KEYS: RING.text, ...more });

/** Runs one statement, mostly on `meta.schema_migrations`, in the database `name`. */
async function change(name: string, statement: string, params: string[] = []): Promise<void> {
  const db = postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} });
  try {
    await db.unsafe(statement, params);
  } finally {
    await db.end({ timeout: 5 });
  }
}

const REMOVE = `delete from meta.schema_migrations where kind = $1 and name = $2`;
const ADD = `insert into meta.schema_migrations (kind, name, checksum) values ($1, $2, 'x')`;
const ALTER = `update meta.schema_migrations set checksum = 'other' where kind = $1 and name = $2`;

/** A database that records every tenant file of the build; answers its name. */
async function complete(): Promise<string> {
  const name = createEmpty();
  created.push(name);
  const db = postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} });
  try {
    await ensureMetaTables(db, 'meta');
    const files = readMigrationFiles(defaultMigrationsDir, 'tenant');
    await db.unsafe(
      `insert into meta.schema_migrations (kind, name, checksum)
       select 'tenant', f.name, f.checksum
         from unnest($1::text[], $2::text[]) as f (name, checksum)`,
      [files.map((f) => f.name), files.map((f) => f.checksum)],
    );
  } finally {
    await db.end({ timeout: 5 });
  }
  return name;
}

/** Registers `id` with a complete database and a credential that opens; answers its name. */
async function add(id: string, state: DatabaseState = 'active'): Promise<string> {
  const name = await complete();
  await register(sql(), id, { state, url: migratorUrlOf(name), keys: RING.keys });
  return name;
}

/** Puts a tenant into the database `id`. */
async function serve(id: string): Promise<void> {
  await sql().unsafe(
    `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict do nothing`,
  );
  await sql().unsafe('update platform.databases set accepts_new = true where id = $1', [id]);
  await sql().unsafe(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     select gen_random_uuid(), 'Served', 'versions-served', 'active', region, id, 'testing'
       from platform.databases where id = $1`,
    [id],
  );
  await sql().unsafe('update platform.databases set accepts_new = false where id = $1', [id]);
}

/** The row a run of `pnpm db:migrate --all` leaves for a database it migrated. */
const recorded = (id: string) =>
  sql().unsafe(
    `insert into platform.database_versions (database_id, applied, latest, files_sha256)
     values ($1, 1, $2, 'x')`,
    [id, LAST],
  );

/** Gives the database `name` the own id `id`, where a migration writes it. */
async function holds(name: string, id: string): Promise<void> {
  await change(name, 'create schema hosting');
  await change(name, 'create table hosting.settings (key text primary key, value text not null)');
  await change(name, `insert into hosting.settings values ('database_id', $1)`, [id]);
}

/** The answers by id; none holds a secret. */
async function look(vars: Env = env()): Promise<Record<string, DatabaseVersion>> {
  const versions = await databaseVersions(vars);
  expectClean([RING.text, OTHER.text], versions);
  return Object.fromEntries(versions.map((v) => [v.id, v]));
}

/** The command in this process with captured output; no line holds a secret. */
async function command(
  argv: string[],
  vars: Env = env(),
): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(
    argv,
    { stdout: { write: (t: string) => (out += t) }, stderr: { write: (t: string) => (err += t) } },
    vars,
  );
  expectClean([RING.text, OTHER.text], out, err, warned);
  return { code, out, err };
}

/** A server that takes connections and never answers; `arrivals` holds when each one came. */
async function silentServer(closeAfterMs?: number) {
  const sockets = new Set<Socket>();
  const arrivals: number[] = [];
  const server: Server = createServer((socket) => {
    sockets.add(socket);
    arrivals.push(Date.now());
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    if (closeAfterMs !== undefined) setTimeout(() => socket.destroy(), closeAfterMs);
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const url = new URL(migratorUrlOf('erp_ts6b_none'));
  url.hostname = '127.0.0.1';
  url.port = String((server.address() as AddressInfo).port);
  const close = async (): Promise<void> => {
    for (const socket of sockets) socket.destroy();
    await new Promise((done) => server.close(done));
  };
  return { url: url.toString(), arrivals, close };
}

beforeAll(async () => {
  dropStale();
  scratch = await createScratch('erp_ts6a_versions_');
  owner = postgres(migratorUrlOf(scratch), { max: 1, onnotice: () => {} });
}, SCRATCH_TIMEOUT_MS);

beforeAll(async () => {
  multi = await holdMulti();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await multi?.release();
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
  dropAll(created);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await sql().unsafe('delete from platform.database_credentials');
  await sql().unsafe('delete from platform.database_versions');
  await sql().unsafe('delete from platform.tenants');
  await sql().unsafe(`delete from platform.databases where id <> 'main'`);
  warned = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warned.push(args.join(' ')));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('databaseVersions', () => {
  it(
    'answers ok for the platform, the environment and the registry in their order, and writes nothing',
    async () => {
      await add('r_b', 'draining');
      const first = await add('r_a');
      const seen = async () => ({
        versions: await sql().unsafe('select * from platform.database_versions'),
        platform: await sql().unsafe('select * from meta.schema_migrations order by kind, name'),
      });
      const before = await seen();
      const vars = env({ MIGRATOR_TENANT_DATABASE_URL_FREE: migratorUrlOf(first) });
      const versions = await databaseVersions(vars);
      const ok = { status: 'ok', missing: [], unknown: [] };
      expect(versions).toEqual([
        { id: 'platform', kind: 'platform', state: null, ...ok },
        { id: 'main', kind: 'shared', state: 'active', ...ok },
        { id: 'free', kind: 'shared', state: null, ...ok },
        { id: 'r_a', kind: 'shared', state: 'active', ...ok },
        { id: 'r_b', kind: 'shared', state: 'draining', ...ok },
      ]);
      expect(await seen()).toEqual(before);
      expect(before.versions).toHaveLength(0);
    },
    RUN_MS,
  );

  it(
    'behind: a file of the build is missing, and every file of a database never migrated',
    async () => {
      const one = await add('one');
      await change(one, REMOVE, ['tenant', LAST]);
      // A platform file of that name is another file.
      await change(one, ADD, ['platform', LAST]);
      const empty = createEmpty();
      created.push(empty);
      await register(sql(), 'empty', { url: migratorUrlOf(empty), keys: RING.keys });
      const seen = await look();
      expect(seen.one).toMatchObject({ status: 'behind', missing: [LAST], unknown: [] });
      expect(seen.empty).toMatchObject({ status: 'behind', missing: TENANT, unknown: [] });
      expect(seen.main?.status).toBe('ok');
    },
    RUN_MS,
  );

  it(
    'changed: goes before behind and names the changed files; the unknown ones are filled too',
    async () => {
      const name = await add('one');
      await change(name, ALTER, ['tenant', FIRST]);
      await change(name, REMOVE, ['tenant', LAST]);
      await change(name, ADD, ['tenant', NEWER]);
      expect((await look()).one).toMatchObject({
        status: 'changed',
        missing: [FIRST],
        unknown: [NEWER],
      });
    },
    RUN_MS,
  );

  it(
    'ahead: only files the build does not know; together with a missing file it is behind',
    async () => {
      const ahead = await add('ahead');
      const both = await add('both');
      for (const name of [ahead, both]) {
        await change(name, ADD, ['tenant', NEWEST]);
        await change(name, ADD, ['tenant', NEWER]);
      }
      await change(both, REMOVE, ['tenant', FIRST]);
      const seen = await look();
      const unknown = [NEWER, NEWEST];
      expect(seen.ahead).toMatchObject({ status: 'ahead', missing: [], unknown });
      expect(seen.both).toMatchObject({ status: 'behind', missing: [FIRST], unknown });
    },
    RUN_MS,
  );

  it(
    'compares the platform database with the platform files and `main` with the tenant files',
    async () => {
      const last = PLATFORM.at(-1) as string;
      const [kept] = await sql().unsafe(
        'delete from meta.schema_migrations where kind = $1 and name = $2 returning checksum',
        ['platform', last],
      );
      try {
        const seen = await look();
        expect(seen.platform).toMatchObject({ status: 'behind', missing: [last], unknown: [] });
        expect(seen.main?.status).toBe('ok');
        const { code, err } = await command(['--gate']);
        expect(code).toBe(1);
        expect(err).toBe('db:versions: without the migrations of this build: platform (behind)\n');
      } finally {
        await sql().unsafe(
          'insert into meta.schema_migrations (kind, name, checksum) values ($1, $2, $3)',
          ['platform', last, String(kept?.checksum)],
        );
      }
    },
    RUN_MS,
  );

  it(
    'compares with the files of `migrationsDir` when it is given',
    async () => {
      const dir = mkdtempSync(join(tmpdir(), 'erp-versions-'));
      try {
        for (const kind of ['platform', 'tenant']) mkdirSync(join(dir, kind));
        writeFileSync(join(dir, 'tenant', NEWER), 'select 1;');
        const [platform, tenant] = await databaseVersions(env(), { migrationsDir: dir });
        expect(platform).toMatchObject({ status: 'ahead', unknown: [...PLATFORM].sort() });
        expect(tenant).toMatchObject({ status: 'behind', missing: [NEWER] });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    RUN_MS,
  );

  it(
    'unreachable: whatever the reason, without stopping the look at the others',
    async () => {
      const pooled = new URL(migratorUrlOf('erp_x'));
      pooled.hostname = 'db-pooler.example.invalid';
      const urls = {
        password: wrongUrlOf(scratch),
        nothing_there: migratorUrlOf('erp_ts6b_none'),
        pooled: pooled.toString(),
      };
      for (const [id, url] of Object.entries(urls)) {
        await register(sql(), id, { url, keys: RING.keys });
      }
      await register(sql(), 'sealed', { url: migratorUrlOf(scratch), keys: OTHER.keys });
      await add('zz_last');
      const seen = await look(
        env({
          MIGRATOR_TENANT_DATABASE_URL_MALFORMED: 'not a url',
          MIGRATOR_TENANT_DATABASE_URL_ESCAPE: 'postgres://erp_migrator:%zz@localhost/x',
        }),
      );
      const unreachable = { status: 'unreachable', missing: [], unknown: [] };
      for (const id of ['malformed', 'escape', 'sealed', ...Object.keys(urls)]) {
        expect(seen[id], id).toMatchObject(unreachable);
      }
      expect(seen.main?.status).toBe('ok');
      expect(seen.zz_last?.status).toBe('ok');
    },
    RUN_MS,
  );

  it(
    'unreachable: a database of the registry that was migrated before and holds no id of its own now (C1)',
    async () => {
      // `x` was migrated; its migrator credential now names a complete database without an id.
      await add('x');
      await add('draining');
      await serve('draining');
      await sql().unsafe(`update platform.databases set state = 'draining' where id = 'draining'`);
      await add('coming', 'preparing');
      // Complete, without an id and never migrated by a run that recorded it: as before.
      await add('first_time');
      for (const id of ['x', 'draining', 'coming']) await recorded(id);
      const vars = env({ MIGRATOR_TENANT_DATABASE_URL_NAMED: migratorUrlOf(await complete()) });
      await register(sql(), 'named');
      await recorded('named');
      const seen = await look(vars);
      const unreachable = { status: 'unreachable', missing: [], unknown: [] };
      expect(seen.x).toMatchObject(unreachable);
      expect(seen.draining).toMatchObject(unreachable);
      for (const id of ['main', 'coming', 'first_time', 'named']) {
        expect(seen[id]?.status, id).toBe('ok');
      }
      const { code, err } = await command(['--gate'], vars);
      expect(code).toBe(1);
      expect(err).toBe(
        'db:versions: without the migrations of this build: draining (unreachable), x (unreachable)\n',
      );
    },
    RUN_MS,
  );

  it(
    'unreachable: a database of the registry whose credential reaches one that holds another id',
    async () => {
      const right = await add('right');
      await holds(right, 'right');
      // Never migrated by a run, so without a versions row; the other name of the same host.
      const url = new URL(migratorUrlOf(right));
      url.hostname = url.hostname === 'localhost' ? '127.0.0.1' : 'localhost';
      await register(sql(), 'wrong', { url: url.toString(), keys: RING.keys });
      expect(await look()).toMatchObject({
        right: { status: 'ok' },
        wrong: { status: 'unreachable', missing: [], unknown: [] },
      });
      const { code, out, err } = await command(['--gate']);
      expect(code).toBe(1);
      expect(out).toContain('wrong kind=shared state=active status=unreachable\n');
      expect(err).toBe('db:versions: without the migrations of this build: wrong (unreachable)\n');

      // Migrated before, as itself, and now with the credential of `right`.
      await add('moved');
      await recorded('moved');
      await setCredential(sql(), { id: 'moved', role: 'migrator' }, url.toString(), RING.keys);
      expect((await look()).moved?.status).toBe('unreachable');
    },
    RUN_MS,
  );

  it(
    'gives a server that never answers, or hangs up each time, 10 seconds in all, four at a time',
    async () => {
      const silent = await silentServer();
      const brief = await silentServer(300);
      const timed = async (vars: Env) => {
        const started = Date.now();
        const seen = await look(env(vars));
        return { seen, ms: Date.now() - started };
      };
      try {
        const five = Object.fromEntries(
          Array.from({ length: 5 }, (_, i) => [`MIGRATOR_TENANT_DATABASE_URL_S${i}`, silent.url]),
        );
        const [hangs, closes] = await Promise.all([
          timed(five),
          timed({ MIGRATOR_TENANT_DATABASE_URL_CLOSES: brief.url }),
        ]);
        for (const id of ['s0', 's1', 's2', 's3', 's4']) {
          expect(hangs.seen[id]?.status, id).toBe('unreachable');
        }
        expect(hangs.seen.main?.status).toBe('ok');
        // Four wait at once; the fifth is tried when one of them was given up.
        const [first = 0, ...later] = silent.arrivals;
        expect(later).toHaveLength(4);
        expect(later.filter((at) => at - first < 5_000)).toHaveLength(3);
        expect(hangs.ms).toBeGreaterThan(19_000);
        expect(closes.seen.closes?.status).toBe('unreachable');
        expect(closes.ms).toBeGreaterThan(9_000);
        expect(closes.ms).toBeLessThan(15_000);
      } finally {
        await silent.close();
        await brief.close();
      }
    },
    RUN_MS,
  );

  it(
    'rejects with one sentence when the platform database, which holds the list, cannot be read',
    async () => {
      const pooled = new URL(migratorUrlOf(scratch));
      pooled.hostname = 'db-pooler.example.invalid';
      const refused = 'the migrator URL of the platform database is not valid or names a pooler';
      for (const [url, sentence] of [
        [
          wrongUrlOf(scratch),
          'the registry of the platform database cannot be read as the migrator (28P01)',
        ],
        [pooled.toString(), refused],
        ['not a url', refused],
      ] as const) {
        const vars = env({ MIGRATOR_PLATFORM_DATABASE_URL: url });
        const error = await databaseVersions(vars).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(DatabasesError);
        expect((error as Error).message).toBe(sentence);
        expect((error as Error).cause).toBeUndefined();
        expectClean([RING.text], error, (error as Error).stack);
        expect(await command([], vars)).toEqual({
          code: 1,
          out: '',
          err: `db:versions: ${sentence}\n`,
        });
      }
    },
    RUN_MS,
  );
});

describe('pnpm db:versions', () => {
  it(
    'TS6A-F2: an active database the job cannot reach holds the gate; one still being made does not',
    async () => {
      await register(sql(), 'second', { state: 'active' });
      await register(sql(), 'making', { state: 'preparing' });
      const { code, out, err } = await command(['--gate']);
      expect(code).toBe(1);
      expect(err).toBe('db:versions: without the migrations of this build: second (unreachable)\n');
      expect(out).toBe(
        [
          'platform kind=platform state=- status=ok',
          'main kind=shared state=active status=ok',
          'second kind=shared state=active status=unreachable',
          '',
        ].join('\n'),
      );
      expect(warned).toEqual(['db.migrate_skipped {"ids":["making"]}']);
      // Without the gate the same answer is only told.
      expect(await command([])).toEqual({ code: 0, out, err: '' });
    },
    RUN_MS,
  );

  it(
    'a database that serves tenants is not set to preparing, and one that is there all the same holds the gate',
    async () => {
      await register(sql(), 'second', { state: 'active' });
      await serve('second');
      const said: string[] = [];
      const to = { write: (t: string) => void said.push(t) };
      const park = ['set', '--id', 'second', '--state', 'preparing'];
      expect(await databases(park, { stdout: to, stderr: to }, env())).toBe(1);
      expect(said.join('')).toMatch(/^db:databases: database second still serves tenants, so it /);
      const refused = 'db:versions: without the migrations of this build: second (unreachable)\n';
      expect(await command(['--gate'])).toMatchObject({ code: 1, err: refused });

      // Set before the guard knew the state: the row stays in the list as long as a tenant names it.
      await sql().begin(async (tx) => {
        await tx.unsafe('alter table platform.databases disable trigger databases_state_guard');
        await tx.unsafe(`update platform.databases set state = 'preparing' where id = 'second'`);
        await tx.unsafe('alter table platform.databases enable trigger databases_state_guard');
      });
      expect(await command(['--gate'])).toMatchObject({ code: 1, err: refused });
      expect(warned).toEqual([]);
    },
    RUN_MS,
  );

  it(
    'prints at most ten names and the count; the gate names each database it waits for',
    async () => {
      const empty = createEmpty();
      created.push(empty);
      await register(sql(), 'empty', { url: migratorUrlOf(empty), keys: RING.keys });
      const altered = await add('altered');
      await change(altered, ALTER, ['tenant', FIRST]);
      await change(altered, ADD, ['tenant', NEWER]);
      const { code, out, err } = await command(['--gate']);
      expect(code).toBe(1);
      const lines = out.split('\n');
      expect(lines).toContain(
        `altered kind=shared state=active status=changed missing=1 (${FIRST}) unknown=1 (${NEWER})`,
      );
      expect(lines).toContain(
        `empty kind=shared state=active status=behind missing=${TENANT.length} (${TENANT.slice(0, 10).join(', ')}, and ${TENANT.length - 10} more)`,
      );
      expect(err).toBe(
        'db:versions: without the migrations of this build: altered (changed), empty (behind)\n',
      );
    },
    RUN_MS,
  );

  it(
    'lets a build older than its databases pass the gate with a warning',
    async () => {
      await change(await add('ahead'), ADD, ['tenant', NEWER]);
      const { code, out, err } = await command(['--gate']);
      expect(code).toBe(0);
      expect(out).toContain(`ahead kind=shared state=active status=ahead unknown=1 (${NEWER})\n`);
      expect(err).toBe('db:versions: warning: ahead of this build: ahead\n');
    },
    RUN_MS,
  );

  it(
    '--json prints the array alone, with the exit code of the gate, also as the real command',
    async () => {
      await register(sql(), 'second', { state: 'active' });
      await register(sql(), 'making', { state: 'preparing' });
      const expected = await databaseVersions(env());
      expect(expected.map((v) => v.id)).toEqual(['platform', 'main', 'second']);
      const plain = await command(['--json']);
      expect(plain.code).toBe(0);
      expect(JSON.parse(plain.out)).toEqual(expected);

      // The process environment without the run's own database URLs, keys and hosts.
      const inherited = Object.fromEntries(
        Object.entries(process.env).filter(
          ([name]) => !/DATABASE_URL|^DATABASE_SECRET_KEYS$|^NEON_/.test(name),
        ),
      );
      const child = spawn('pnpm', ['--silent', 'db:versions', '--gate', '--json'], {
        cwd: ROOT,
        env: { ...inherited, ...env() },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let out = '';
      let err = '';
      child.stdout.on('data', (c) => (out += c));
      child.stderr.on('data', (c) => (err += c));
      const code = await new Promise((done, fail) => {
        child.on('error', fail);
        child.on('close', done);
      });
      expectClean([RING.text], out, err);
      expect(code).toBe(1);
      expect(JSON.parse(out)).toEqual(expected);
      expect(err).toContain('db.migrate_skipped {"ids":["making"]}');
      expect(err).toContain('without the migrations of this build: second (unreachable)');
    },
    RUN_MS,
  );

  it('refuses a bad option with one line that does not repeat it', async () => {
    const usage =
      'db:versions: the command line is not valid; usage: pnpm db:versions [--gate] [--json] [--target <t>]\n';
    const url = migratorUrlOf('erp_x');
    for (const argv of [['--gates'], ['--gate=yes'], ['--target'], [url], ['--database', 'b']]) {
      expect(await command(argv)).toEqual({ code: 1, out: '', err: usage });
    }
    for (const target of ['nowhere', '', url]) {
      const { code, out, err } = await command([`--target=${target}`]);
      expect([code, out]).toEqual([1, '']);
      expect(err).toMatch(/^db:versions: --target must be one of dev, test, [a-z0-9, ]+\n$/);
    }
  });

  it(
    '--target multi opens a sealed row with the key of the caller’s environment only',
    async () => {
      if (!multi) throw new Error('target multi is not held');
      const { id } = multi;
      const url = migratorUrlOf(await complete());
      await register(multi.sql, id, { state: 'preparing', url, keys: RING.keys });
      const statuses = async (vars: Env) => {
        const { code, out } = await command(['--target', 'multi', '--json'], vars);
        expect(code).toBe(0);
        const all = JSON.parse(out) as DatabaseVersion[];
        return ['platform', 'main', 'b', id].map((x) => all.find((v) => v.id === x)?.status);
      };
      // The URLs of the caller are not those of the target.
      expect(await statuses(env())).toEqual(['ok', 'ok', 'ok', 'ok']);
      expect(await statuses({})).toEqual(['ok', 'ok', 'ok', 'unreachable']);
    },
    RUN_MS,
  );
});
