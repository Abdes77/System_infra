// KDB10 for the commands of track TS6B (docs/design/part-30.md 9; TS6BS12): `pnpm db:create`,
// `pnpm db:migrate --all` and `pnpm db:versions` let no credential out. The rule and the way are
// those of no-leak.test.ts (TS6A), which stays as it is; the capture and the markers here are this
// file's own. Each case runs the command, and then the function behind it for the error itself:
// everything written to standard output, standard error or `console`, and the message, the stack
// and the properties of everything thrown, is collected, and must hold no password, URL, key or
// sealed value in any of its forms. A slow test: ERP_SLOW_TESTS=1.
//
// Nothing here reaches a real host: `neon` is the stand-in or the server of `echoing`.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { inspect } from 'node:util';
import type postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { main as createCommand, parseCreateArgs } from '../../../../tools/db/create.mjs';
import { main as versionsCommand } from '../../../../tools/db/versions.mjs';
import { createDatabase, removeDatabase } from '../../src/create.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import { hostFor } from '../../src/hosts/index.ts';
import { DATABASE_ROLES } from '../../src/hosts/roles.ts';
import { connect, extraFilesFromArgs, migrate } from '../../src/migrate.ts';
import { registryEnv } from '../../src/migrate-targets.ts';
import { LOCAL_SUPERUSER } from '../../src/testing.ts';
import { databaseVersions } from '../../src/versions.ts';
import { hostAnswering, on, openScene, type Scene, superuserUrl } from '../hosts/support.ts';
import {
  createEmpty,
  dropAll,
  migratorEnv,
  migratorUrlOf,
  newRing,
  register,
} from '../migrate/databases.ts';
import { createScratch, dropScratch, superuserSql } from './scratch.ts';

const HOOK_MS = 180_000;
const CASE_MS = 120_000;
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

// ---------- what may never appear ----------

const forbidden = new Set<string>();

/** A secret text in every form it could be written in. */
function forbid(secret: string): void {
  const bytes = Buffer.from(secret);
  for (const form of [
    secret,
    encodeURIComponent(secret),
    bytes.toString('base64').replace(/=+$/, ''),
    bytes.toString('base64url'),
    bytes.toString('hex'),
  ]) {
    if (form.length > 0) forbidden.add(form);
  }
}
/** A database URL: the whole text and its password. */
function forbidUrl(url: string): string {
  forbid(url);
  const { password } = new URL(url);
  forbid(password);
  forbid(decodeURIComponent(password));
  return url;
}
/** A key ring as its variable holds it: each entry, and each key as base64 and as hex. */
function forbidRing(ring: string): string {
  for (const entry of ring.split(',')) {
    const key = Buffer.from(entry.slice(entry.indexOf(':') + 1), 'base64');
    for (const form of ['base64', 'base64url', 'hex'] as const) {
      forbidden.add(key.toString(form).replace(/=+$/, ''));
    }
    forbidden.add(entry);
  }
  return ring;
}

/** A password no server knows; it stands in every credential that is to fail. */
const marker = `marker${randomBytes(9).toString('hex')}`;
forbid(marker);
/** A Neon key the stand-in refuses. */
const WRONG_NEON_KEY = `napi_wrong${randomBytes(12).toString('hex')}`;
forbid(WRONG_NEON_KEY);
/** Another ring with the id of the right one: no stored credential opens with it. */
const OTHER_RING = forbidRing(newRing().text);

const URL_WITH_USER = /postgres(?:ql)?:\/\/[^\s/@]*@/i;
const SEALED = /\bv1\.[a-z0-9]{1,16}\.[A-Za-z0-9_-]{12,}/;

/** The leaks in `text` as short labels, never the leaked text itself. */
function leaksIn(text: string): string[] {
  const found = [...forbidden].flatMap((bad, n) =>
    text.includes(bad) ? [`forbidden text #${n + 1}`] : [],
  );
  if (URL_WITH_USER.test(text)) found.push('a database URL with a user');
  if (SEALED.test(text)) found.push('a sealed value');
  return found;
}

// ---------- the capture ----------

/** Everything written and thrown since the last look. */
let seen: string[] = [];

/** An error as a log line or an error report could print it: also its fields and hidden ones. */
function errorText(error: unknown): string {
  if (!(error instanceof Error)) return inspect(error, { depth: 8 });
  return [
    `${error.name}: ${error.message}`,
    error.stack ?? '',
    inspect(error, { depth: 8, showHidden: true }),
    JSON.stringify(error),
    JSON.stringify(Object.fromEntries(Object.entries(error))),
    ...(error.cause === undefined ? [] : [errorText(error.cause)]),
  ].join('\n');
}

/** The error `work` ends with, recorded; fails when it does not. */
async function thrown(work: () => Promise<unknown>): Promise<Error> {
  try {
    await work();
  } catch (error) {
    seen.push(errorText(error));
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).cause).toBeUndefined();
    return error as Error;
  }
  throw new Error('the function answered where the command had refused');
}

interface Ran {
  code: number | null;
  out: string[];
  err: string[];
}
type Command = typeof createCommand;

const lines = (texts: string[]): string[] => texts.join('').split('\n').filter(Boolean);

/** A command in this process. */
async function run(command: Command, argv: string[], env: Env, stdin = ''): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const io = {
    stdin: Readable.from([stdin]),
    stdout: { write: (text: string) => void out.push(text) },
    stderr: { write: (text: string) => void err.push(text) },
  };
  const code = await command(argv, io, env);
  seen.push(...out, ...err);
  return { code, out: lines(out), err: lines(err) };
}

/** The process environment without this machine's databases, keys and hosts. */
const BARE = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !/DATABASE_URL|^DATABASE_(DISPATCH_)?SECRET_KEYS$|^NEON_|^STANDBY_/.test(name),
  ),
);

/** A command as its script in package.json starts it. */
function child(file: string, argv: string[], env: Env, stdin = ''): Promise<Ran> {
  return new Promise((done, fail) => {
    const started = spawn('node_modules/.bin/tsx', [file, ...argv], {
      cwd: ROOT,
      env: { ...BARE, ...env },
    });
    const out: string[] = [];
    const err: string[] = [];
    started.stdout.on('data', (text) => out.push(String(text)));
    started.stderr.on('data', (text) => err.push(String(text)));
    started.on('error', fail);
    started.on('close', (code) => {
      seen.push(out.join(''), err.join(''));
      done({ code, out: lines(out), err: lines(err) });
    });
    started.stdin.end(stdin);
  });
}

beforeEach(() => {
  seen = [];
  for (const method of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args.map((a) => (typeof a === 'string' ? a : errorText(a))).join(' '));
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    vi.spyOn(stream, 'write').mockImplementation((text) => {
      seen.push(typeof text === 'string' ? text : Buffer.from(text).toString('utf8'));
      return true;
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  const text = seen.join('\n');
  seen = [];
  expect(leaksIn(text)).toEqual([]);
});

// ---------- the databases and the hosts ----------

let s: Scene;
/** The platform database of the cases of `--all` and `db:versions`, with its own registry. */
let registry = '';
let registrySql: postgres.Sql | undefined;
const ring = newRing();
const empties: string[] = [];
const servers: Server[] = [];
/** The names of the scratch roles start with it. */
const ROLES = `ts6b_${Math.floor(Date.now() / 1000)}_${randomBytes(3).toString('hex')}`;

const tenantDatabase = (): string => {
  const name = createEmpty();
  empties.push(name);
  return name;
};

/** A migrator's URL with the marker as its password: refused (28P01), or, at `host`, unreachable. */
function markerUrl(name: string, host?: string): string {
  const url = new URL(migratorUrlOf(name));
  url.password = marker;
  if (host) url.host = host;
  return forbidUrl(url.href);
}
const NOBODY = '127.0.0.1:1';

beforeAll(async () => {
  s = await openScene('erp_ts6a_noleakcmd_');
  forbidRing(String(s.env.DATABASE_SECRET_KEYS));
  forbidRing(String(s.env.DATABASE_DISPATCH_SECRET_KEYS));
  forbid(String(s.env.NEON_API_KEY));
  for (const url of Object.values(localDbEnv('dev'))) forbidUrl(String(url));
  forbid(LOCAL_SUPERUSER.password);
  registry = await createScratch('erp_ts6a_noleakall_');
  registrySql = connect(migratorUrlOf(registry));
  forbidRing(ring.text);
}, HOOK_MS);

afterAll(async () => {
  for (const server of servers) server.close();
  await registrySql?.end({ timeout: 5 });
  dropScratch(registry);
  dropAll(empties);
  await s?.close();
  for (const name of superuserSql(`select rolname from pg_roles where rolname ~ '^${ROLES}_'`)
    .split('\n')
    .filter(Boolean)) {
    superuserSql(`drop role "${name}"`);
  }
}, HOOK_MS);

/** Forbids what the registry holds for `id`: the URLs, their passwords and the sealed values. */
async function forbidCredentials(id: string, roles: number): Promise<void> {
  const urls = Object.values(await s.urls(id));
  expect(urls).toHaveLength(roles);
  for (const url of urls) forbidUrl(url);
  const rows = await s.sql`
    select sealed from platform.database_credentials where database_id = ${id}`;
  for (const row of rows) forbid(String(row.sealed));
}

/** A server that answers every call with `status` and gives back all it was told and more. */
async function echoing(status: number, location?: string): Promise<string> {
  const server = createServer((req, res) => {
    const told = `${req.headers.authorization} ${markerUrl('echo')}`;
    res.writeHead(status, {
      'content-type': 'application/json',
      ...(location ? { location } : {}),
    });
    res.end(
      JSON.stringify({
        message: told,
        code: told,
        projects: told,
        connection_uris: [{ connection_uri: markerUrl('echo') }],
      }),
    );
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v2`;
}

const createArgs = (id: string, host: string): string[] => [
  '--id',
  id,
  '--kind',
  'dedicated',
  '--region',
  'eu',
  '--host',
  host,
];
const removeArgs = (id: string): string[] => ['--remove', id, '--confirm', id];
const env = (more: Env = {}): Env => ({ ...s.env, ...more });

/** `pnpm db:create` that succeeds. */
async function creates(argv: string[], vars = env()): Promise<string[]> {
  const ran = await run(createCommand, argv, vars);
  expect(ran).toMatchObject({ code: 0, err: [] });
  return ran.out;
}

/** `pnpm db:create` that is refused with one line, and the error of the function behind it. */
async function refuses(argv: string[], vars: Env, message: RegExp, stdin = ''): Promise<void> {
  const ran = await run(createCommand, argv, vars, stdin);
  expect(ran.code).toBe(1);
  expect(ran.err).toHaveLength(1);
  expect(ran.err[0]).toMatch(message);
  const args = parseCreateArgs(argv);
  const error = await thrown(() =>
    'remove' in args
      ? removeDatabase({ id: args.remove, confirm: args.confirm, env: vars })
      : createDatabase({ ...args, env: vars, ownerUrl: stdin || undefined }),
  );
  expect(error.message).toMatch(message);
}

class Stop extends Error {}
/** A creation that ends once its credentials are stored. */
const breaksOff = (options: Parameters<Scene['create']>[0]) =>
  expect(
    s.create(options, {
      onStage: (stage) => {
        if (stage === 'credentials') throw new Stop();
      },
    }),
  ).rejects.toBeInstanceOf(Stop);

describe('the detector', () => {
  it('finds a secret in each of its forms, a URL and a sealed value, and nothing else', () => {
    const key = Buffer.from(String(s.env.DATABASE_SECRET_KEYS).split(':')[1] ?? '', 'base64');
    for (const secret of [marker, WRONG_NEON_KEY, String(s.env.NEON_API_KEY), markerUrl('x')]) {
      const bytes = Buffer.from(secret);
      for (const form of [
        secret,
        encodeURIComponent(secret),
        bytes.toString('base64'),
        bytes.toString('hex'),
      ]) {
        expect(leaksIn(`before ${form} after`)).not.toEqual([]);
      }
    }
    for (const form of ['base64', 'base64url', 'hex'] as const) {
      expect(leaksIn(`key ${key.toString(form)}`)).not.toEqual([]);
    }
    for (const url of Object.values(localDbEnv('dev'))) {
      expect(leaksIn(new URL(String(url)).password)).not.toEqual([]);
    }
    expect(leaksIn('postgres://erp_client@host/db')).not.toEqual([]);
    expect(leaksIn('v1.k1.AAAAAAAAAAAAAAAAAAAA.BBBB.CCCC')).not.toEqual([]);
    expect(leaksIn(errorText(Object.assign(new Error('x'), { input: marker })))).not.toEqual([]);
    expect(leaksIn(errorText(new Error('x', { cause: new Error(marker) })))).not.toEqual([]);
    expect(leaksIn('role erp_backup does not exist here; the owner URL is missing')).toEqual([]);
  });
});

describe('pnpm db:create', { timeout: CASE_MS }, () => {
  it.each(['local', 'neon'])(
    '%s: a creation that breaks off, goes on, and is removed',
    async (host) => {
      const id = s.id();
      const argv = createArgs(id, host);
      // What stops it for the command is a migration that fails.
      await breaksOff({ id, host: host as 'local' | 'neon' });
      await forbidCredentials(id, 5);
      const { migrator = '' } = await s.urls(id);
      const name = new URL(migrator).pathname.slice(1);
      // With the usage of it: a database in state A without that is refused before any file (T12HS16a).
      await on(superuserUrl(name), (sql) =>
        sql.unsafe('create schema tenant; grant usage on schema tenant to erp_admin'),
      );
      await refuses(argv, env(), /could not be migrated: migration tenant\/0001_\S+ failed/);
      await on(superuserUrl(name), (sql) => sql.unsafe('drop schema tenant'));

      expect((await creates(argv)).join('\n')).toContain(`${id}: active in `);
      await forbidCredentials(id, 5);
      expect(await creates(argv)).toEqual([`${id} is active already`]);
      await refuses(removeArgs(id), env(), /is active; only a retired database is removed/);
      await s.retire(id);
      await refuses(argv, env(), /is retired; an id is never used for a second database/);
      await refuses(
        removeArgs(id),
        env({ DATABASE_SECRET_KEYS: OTHER_RING }),
        /the migrator credential of \S+ does not open with the keys/,
      );
      if (host === 'neon') {
        const wrong = env({ NEON_API_KEY: WRONG_NEON_KEY });
        await refuses(removeArgs(id), wrong, /Neon get project: .*HTTP status 401/);
      }
      expect((await creates(removeArgs(id))).join('\n')).toContain(
        `${id}: the database at ${host} is removed`,
      );
      expect((await creates(removeArgs(id))).join('\n')).toContain('was removed before');
    },
  );

  it('a missing, a malformed and a wrong key ring', async () => {
    const id = s.id();
    for (const host of ['local', 'neon']) {
      const argv = createArgs(id, host);
      const missing = { ...env(), DATABASE_SECRET_KEYS: undefined };
      await refuses(argv, missing, /DATABASE_SECRET_KEYS is not set/);
      const half = String(s.env.DATABASE_SECRET_KEYS).slice(0, 24);
      forbidden.add(half.slice(3));
      for (const bad of [`k1:${marker}`, marker, half, `${s.env.DATABASE_SECRET_KEYS},k1:x`]) {
        await refuses(argv, env({ DATABASE_SECRET_KEYS: bad }), /DATABASE_SECRET_KEYS entry \d /);
      }
    }
    // The same for the ring of the queue; without it a creation goes on.
    const QUEUE = 'DATABASE_DISPATCH_SECRET_KEYS';
    for (const [bad, message] of [
      [`k1:${marker}`, /DATABASE_DISPATCH_SECRET_KEYS entry 1 /],
      [marker, /DATABASE_DISPATCH_SECRET_KEYS entry 1 /],
      [`${s.env[QUEUE]},k1:x`, /DATABASE_DISPATCH_SECRET_KEYS entry 2 /],
      [String(s.env.DATABASE_SECRET_KEYS), /a key stands in both DATABASE_SECRET_KEYS and /],
    ] as const) {
      await refuses(createArgs(id, 'local'), env({ [QUEUE]: bad }), message);
    }
    const bare = s.id();
    const said = await creates(createArgs(bare, 'local'), env({ [QUEUE]: undefined }));
    expect(said.join('\n')).toContain('no dispatch credential is stored');
    await forbidCredentials(bare, 4);
    // A run that goes on with another ring cannot open what the first one stored.
    const name = s.empty();
    const ownerUrl = superuserUrl(name);
    await breaksOff({ id, host: 'postgres', ownerUrl });
    await forbidCredentials(id, 5);
    await refuses(
      createArgs(id, 'postgres'),
      env({ DATABASE_SECRET_KEYS: OTHER_RING }),
      /the owner URL is missing/,
    );
  });

  it('a wrong Neon key, and a host that gives back what it was told', async () => {
    const at = async (id: string, vars: Env, message: RegExp) =>
      refuses(createArgs(id, 'neon'), env(vars), message);
    await at(s.id(), { NEON_API_KEY: undefined }, /NEON_API_KEY is not set/);
    await at(s.id(), { NEON_API_KEY: WRONG_NEON_KEY }, /Neon list projects: .*HTTP status 401/);
    // A key that is no header value: `fetch` names it in its own error.
    await at(s.id(), { NEON_API_KEY: `${marker}\n${marker}` }, /Neon list projects: no answer/);
    for (const [status, message] of [
      [401, /HTTP status 401/],
      [403, /HTTP status 403/],
      [200, /Neon list projects: no projects/],
    ] as const) {
      await at(s.id(), { NEON_API_URL: await echoing(status) }, message);
    }
    const elsewhere = await echoing(302, `${await echoing(200)}?key=${marker}`);
    await at(s.id(), { NEON_API_URL: elsewhere }, /Neon list projects: no answer/);
    await at(s.id(), { NEON_API_URL: `http://${NOBODY}/api/v2` }, /Neon list projects: no answer/);
    const withLogin = `https://neon:${marker}@console.neon.tech/api/v2`;
    await at(s.id(), { NEON_API_URL: withLogin }, /NEON_API_URL holds credentials/);
    // A 5xx is waited for, for two minutes: only the function takes a shorter limit.
    const vars = env({ NEON_API_URL: await echoing(503) });
    const patient: typeof hostFor = (host, given) => hostFor(host, { ...given, readyTimeoutMs: 0 });
    const error = await thrown(() =>
      s.create({ id: s.id(), host: 'neon', env: vars }, { hostFor: patient }),
    );
    expect(error).toMatchObject({ code: 'failed', status: 503 });
  });

  it('a server that refuses the owner or cannot be reached', async () => {
    // What the hosts answer: an owner URL whose password is wrong, or whose server is gone.
    const urlAt = (host?: string) => {
      const url = new URL(superuserUrl('postgres'));
      url.password = marker;
      if (host) url.host = host;
      return forbidUrl(url.href);
    };
    for (const [ownerUrl, code, why] of [
      [urlAt(), '28P01', /\(.*28P01\)/],
      [urlAt(NOBODY), 'ECONNREFUSED', /the database server could not be reached/],
    ] as const) {
      for (const host of ['local', 'neon'] as const) {
        const id = s.id();
        const deps = { hostFor: hostAnswering(ownerUrl) };
        const { message } = await thrown(() => s.create({ id, host }, deps));
        expect(message).toBe(`the server of database ${id} could not be prepared (${code})`);
      }
      await refuses([...createArgs(s.id(), 'postgres'), '--owner-url-stdin'], env(), why, ownerUrl);
    }
    // Host `local`: the database of that name is another owner's.
    const id = s.id();
    superuserSql(`create database "erp_db_${id}" owner local_superuser`);
    await refuses(createArgs(id, 'local'), env(), /exists and erp_migrator does not own it/);
    await refuses(removeArgs(id), env(), /is preparing; only a retired database is removed/);
    const production = env({ APP_ENV: 'production' });
    await refuses(createArgs(s.id(), 'local'), production, /refused in production/);
  });

  it('an owner URL that is none, or is typed as an argument', async () => {
    const stdin: [string, RegExp][] = [
      [`not a url ${marker}`, /the owner URL is not a valid URL/],
      [`mysql://root:${marker}@localhost/db`, /the owner URL must start with/],
      [`postgres://o:${marker}@127.0.0.1:notaport/db`, /the owner URL is not a valid URL/],
      [`postgres://o:${marker}@ep-a-pooler.example/db`, /the owner URL names a pooler/],
    ];
    const argv = [...createArgs(s.id(), 'postgres'), '--owner-url-stdin'];
    for (const [url, message] of stdin) await refuses(argv, env(), message, url);

    const typed = markerUrl('typed');
    for (const args of [
      [...createArgs(s.id(), 'postgres'), '--owner-url-stdin', typed],
      [...createArgs(s.id(), 'local'), '--note', typed],
      [...createArgs(s.id(), 'local'), '--target', typed],
      [...createArgs(s.id(), 'local'), '--target', `erp_migrator:${marker}@db.example/x`],
      [...createArgs(s.id(), 'local'), '--target', `mysql://root:a/${marker}@db.example/x`],
      createArgs(typed, 'local'),
      [...createArgs(s.id(), 'local'), `--password=${marker}`],
      [...createArgs(s.id(), 'local'), marker],
      createArgs(`A${marker}`, 'local'),
      createArgs(s.id(), marker),
    ]) {
      const ran = await run(createCommand, args, env());
      expect([ran.code, ran.err.length]).toEqual([1, 1]);
      const { name } = await thrown(async () => parseCreateArgs(args));
      expect(name).toBe('CreateArgsError');
    }
  });

  it('a platform database that refuses, is gone, or whose URL is none', async () => {
    const id = s.id();
    for (const [url, message] of [
      [markerUrl(s.platform), /could not be read or written \(28P01\)/],
      [markerUrl(s.platform, NOBODY), /could not be read or written \(ECONNREFUSED\)/],
      [`postgres://erp_migrator:${marker}@127.0.0.1:notaport/x`, /could not be read or written$/],
      [`postgres://erp_migrator:${marker}@a-pooler.example/x`, /could not be read or written$/],
    ] as const) {
      for (const argv of [createArgs(id, 'local'), createArgs(id, 'neon'), removeArgs(id)]) {
        await refuses(argv, env({ MIGRATOR_PLATFORM_DATABASE_URL: url }), message);
      }
    }
  });

  it('the passwords a run makes, on a server that is not this machine', async () => {
    // Scratch roles, as the `erp_*` roles of this server are everybody's.
    const roles = DATABASE_ROLES.filter((r) => ['migrator', 'client'].includes(r.credential)).map(
      (r) => ({ ...r, name: `${ROLES}_${r.credential}` }),
    );
    const id = s.id();
    const deps = {
      roles,
      isLoopback: () => false,
      hostFor: hostAnswering(superuserUrl(s.empty(), '127.0.0.1')),
      log: (line: string) => void seen.push(line),
      onStage: async (stage: string) => {
        if (stage === 'credentials') await forbidCredentials(id, 2);
      },
    };
    const { message } = await thrown(() => s.create({ id }, deps));
    expect(message).toMatch(/ could not be migrated: .* \(42501\)$/);
    for (const url of Object.values(await s.urls(id))) {
      const { password } = new URL(url);
      expect(password).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(leaksIn(password)).not.toEqual([]);
    }
    await s.sql`delete from platform.database_credentials where database_id = ${id}`;
  });

  it('the command in a process of its own', async () => {
    const id = s.id();
    const file = 'tools/db/create.mjs';
    const made = await child(file, createArgs(id, 'neon'), env());
    expect(made).toMatchObject({ code: 0, err: [] });
    await forbidCredentials(id, 5);
    const wrong = await child(
      file,
      createArgs(s.id(), 'neon'),
      env({ NEON_API_KEY: WRONG_NEON_KEY }),
    );
    expect(wrong).toMatchObject({ code: 1, err: [expect.stringMatching(/HTTP status 401/)] });
    const argv = [...createArgs(s.id(), 'postgres'), '--owner-url-stdin'];
    const gone = await child(file, argv, env(), markerUrl('x', NOBODY));
    expect(gone).toMatchObject({ code: 1, err: [expect.stringMatching(/could not be reached/)] });
  });
});

describe('the commands over every database', { timeout: CASE_MS }, () => {
  const all = (more: Env = {}): Env =>
    migratorEnv(registry, { DATABASE_SECRET_KEYS: ring.text, ...more });
  /** Why `db:migrate --all` fails on each database that is not `a_good`. */
  const FAILS: Record<string, RegExp> = {
    b_other_id: /holds the id of another database$/,
    c_password: /could not be opened as the migrator \(28P01\)$/,
    d_gone: /could not be opened as the migrator \(ECONNREFUSED\)$/,
    e_sealed: /its migrator credential does not open with DATABASE_SECRET_KEYS$/,
    f_none: /it has no migrator credential in the registry$/,
  };
  /** Platform URLs that end a run at once. */
  const platforms = (): [string, RegExp][] => [
    [markerUrl(registry), /\(28P01\)$/],
    [markerUrl(registry, NOBODY), /\(ECONNREFUSED\)$/],
    [`postgres://erp_migrator:${marker}@127.0.0.1:notaport/x`, /not (a )?valid/],
  ];

  beforeAll(async () => {
    const sql = registrySql as postgres.Sql;
    const good = migratorUrlOf(tenantDatabase());
    const again = new URL(good);
    again.hostname = '127.0.0.1';
    const other = newRing();
    forbidRing(other.text);
    await register(sql, 'a_good', { url: forbidUrl(good), keys: ring.keys });
    await register(sql, 'b_other_id', { url: forbidUrl(again.href), keys: ring.keys });
    await register(sql, 'c_password', { url: markerUrl(tenantDatabase()), keys: ring.keys });
    await register(sql, 'd_gone', { url: markerUrl('gone', NOBODY), keys: ring.keys });
    await register(sql, 'e_sealed', { url: markerUrl('sealed'), keys: other.keys });
    await register(sql, 'f_none');
    for (const row of await sql`select sealed from platform.database_credentials`) {
      forbid(String(row.sealed));
    }
  }, HOOK_MS);

  it('pnpm db:migrate --all, on databases that fail in every way', async () => {
    const file = 'packages/db/src/migrate.ts';
    const ran = await child(file, ['--all', '--parallel', '1'], all());
    expect(ran.code).toBe(1);
    expect(ran.out.join('\n')).toMatch(/migrate: applied tenant\/\S+ to a_good/);
    const failed = Object.entries(FAILS);
    expect(ran.err).toHaveLength(failed.length);
    for (const [i, [id, why]] of failed.entries()) {
      expect(ran.err[i]).toMatch(new RegExp(`^migrate: database ${id} failed: `));
      expect(ran.err[i]).toMatch(why);
    }
    const result = await migrate({ all: true, env: all(), log: (line) => void seen.push(line) });
    seen.push(inspect(result, { depth: 8 }), JSON.stringify(result));
    expect(result.failed.map((f) => f.databaseId)).toEqual(Object.keys(FAILS));
  });

  it('pnpm db:migrate --all, without the registry and with a URL for an option', async () => {
    const file = 'packages/db/src/migrate.ts';
    for (const [url, why] of platforms()) {
      const vars = all({ MIGRATOR_PLATFORM_DATABASE_URL: url });
      const ran = await child(file, ['--all'], vars);
      expect([ran.code, ran.err.length]).toEqual([1, 1]);
      expect(ran.err[0]).toMatch(why);
      const error = await thrown(() => migrate({ all: true, env: vars, log: () => {} }));
      expect(error.message).toMatch(why);
    }
    const typed = markerUrl('typed');
    for (const argv of [
      ['--all', '--target', typed],
      ['--all', `--target=${typed}`],
      ['--database', typed],
      ['--all', '--parallel', typed],
      [`--all=${typed}`],
      ['--all', '--extra', typed],
      ['--all', `--extra=tenant=${typed}`],
      // What the scrubbing of the last line alone let through: a name taken from the URL, a path
      // with one slash less, a quote in the password, another scheme, and no scheme.
      ['--all', '--extra', `tenant=postgres://erp_migrator:${marker}@db.example`],
      ['--all', '--extra', `tenant=postgres://erp_migrator:${marker}@db.example/0001_x.sql`],
      ['--all', '--target', `postgres://erp_migrator:a"${marker}@db.example/x`],
      ['--all', '--target', `mysql://erp_migrator:${marker}@db.example/x`],
      ['--all', '--target', `erp_migrator:${marker}@db.example/x`],
    ]) {
      const ran = await child(file, argv, all());
      expect([ran.code, ran.err.length]).toEqual([1, 1]);
      expect(ran.err[0]).toMatch(/^migrate: a database URL was given as an argument; /);
    }
    // `pnpm standby:migrate` reads its `--extra` with the same function.
    for (const path of ['', '/0001_x.sql']) {
      const value = `tenant=postgres://erp_migrator:${marker}@db.example${path}`;
      const { message } = await thrown(async () => extraFilesFromArgs(['--extra', value]));
      expect(message).toMatch(/^a database URL was given as an argument; /);
    }
  });

  it('pnpm db:versions, on the same databases, as lines and as --json', async () => {
    const expected = {
      platform: 'ok',
      main: 'ok',
      a_good: 'ok',
      // It holds the id of `a_good`: whatever it has, it is not this database (C1).
      b_other_id: 'unreachable',
      c_password: 'unreachable',
      d_gone: 'unreachable',
      e_sealed: 'unreachable',
      f_none: 'unreachable',
    };
    const plain = await run(versionsCommand, ['--gate'], all());
    expect(plain.code).toBe(1);
    expect(
      Object.fromEntries(plain.out.map((l) => [l.split(' ')[0], /status=(\w+)/.exec(l)?.[1]])),
    ).toEqual(expected);
    expect(plain.err).toHaveLength(1);
    const json = await child('tools/db/versions.mjs', ['--json'], all());
    expect(json).toMatchObject({ code: 0, err: [] });
    const versions = JSON.parse(json.out.join('\n')) as { id: string; status: string }[];
    expect(Object.fromEntries(versions.map((v) => [v.id, v.status]))).toEqual(expected);
    seen.push(inspect(await databaseVersions(registryEnv(undefined, all())), { depth: 8 }));

    for (const [url, why] of platforms()) {
      const vars = all({ MIGRATOR_PLATFORM_DATABASE_URL: url });
      for (const argv of [[], ['--json'], ['--gate']]) {
        const ran = await run(versionsCommand, argv, vars);
        expect([ran.code, ran.out, ran.err.length]).toEqual([1, [], 1]);
        expect(ran.err[0]).toMatch(why);
      }
      const error = await thrown(() => databaseVersions(registryEnv(undefined, vars)));
      expect(error.message).toMatch(why);
    }
    const typed = markerUrl('typed');
    for (const argv of [['--target', typed], [`--json=${typed}`], [typed], [`--${marker}`]]) {
      const ran = await run(versionsCommand, argv, all());
      expect([ran.code, ran.out, ran.err.length]).toEqual([1, [], 1]);
    }
  });

  // These print the message of an error as it is.
  it('pnpm db:storage and pnpm db:typemoves, with a URL for the target', async () => {
    for (const typed of [
      markerUrl('typed'),
      `mysql://erp_migrator:${marker}@db.example/x`,
      `erp_migrator:${marker}@db.example/x`,
      `postgres://erp_migrator:a"${marker}@db.example/x`,
    ]) {
      for (const name of ['storage', 'typemoves']) {
        const ran = await child(`tools/db/${name}.mjs`, ['status', '--target', typed], {});
        expect([ran.code, ran.out, ran.err.length]).toEqual([1, [], 1]);
        expect(ran.err[0]).toMatch(new RegExp(`^db:${name}: `));
      }
    }
  });

  it('the other commands of tools/db and pnpm db:online, with a URL for a word, an option or the target', async () => {
    const typed = `erp_migrator:${marker}@db.example/x`;
    const URL_LIKE = /an argument holds ":" or "@"/;
    const cases: [string, string[], RegExp][] = [
      ...['storage', 'logs', 'reporting'].flatMap((name): [string, string[], RegExp][] => [
        [`tools/db/${name}.mjs`, [typed], URL_LIKE],
        [`tools/db/${name}.mjs`, ['status', typed], URL_LIKE],
      ]),
      ['tools/db/storage.mjs', ['revert', '--tenant', typed], URL_LIKE],
      ['tools/db/logs.mjs', ['status', '--tenant', typed], URL_LIKE],
      ['tools/db/parts.mjs', [typed], URL_LIKE],
      ['tools/db/parts.mjs', ['--from', typed], URL_LIKE],
      ['tools/db/parts.mjs', ['--retry-archive', typed], URL_LIKE],
      ['tools/db/parts.mjs', [`--${typed}`], URL_LIKE],
      ['tools/db/feed-reset.mjs', ['--all', typed], URL_LIKE],
      ['tools/db/feed-reset.mjs', ['--tenant', typed], URL_LIKE],
      ['tools/db/replica.mjs', [typed], /^unknown command; /],
      // Only `commandEnv` stands between this one and the target.
      ['packages/db/src/online.ts', ['--target', typed], /--target is not the name of a target/],
    ];
    for (const [file, argv, why] of cases) {
      const ran = await child(file, argv, {});
      expect([ran.code, ran.out, ran.err.length], file).toEqual([1, [], 1]);
      expect(ran.err[0], file).toMatch(why);
    }
  });
});
