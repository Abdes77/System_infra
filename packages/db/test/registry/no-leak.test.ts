// KDB10 (docs/design/part-30.md 9, TS6AS08): no credential in the logs, errors and answers of the
// registry commands and functions. A credential whose password is a marker made at run time goes
// through every command of `pnpm db:databases` (in-process, with stdout, stderr and `console`
// captured; one child process for the whole file) and through `databaseUrl`, `openTenantPool`,
// `listDatabases`, `loadSecretKeys` and `openSecret`, in successful and failing cases (a wrong
// key, a removed key, a bad URL on standard input, an unreachable host, a wrong password giving
// 28P01). Everything those write to stdout, stderr or `console`, and the message and stack of
// everything they throw, is collected and must hold none of: the marker, any URL used, any key
// (base64, hex or as written in the ring), any sealed value, or any `postgres://user:...` text.
// Registry rows live in a platform database of this file's own (a copy of the scratch template).
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { inspect } from 'node:util';
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { main } from '../../../../tools/db/databases.mjs';
import { DbEnvError, type Env } from '../../src/env.ts';
import {
  databaseUrl,
  listDatabases,
  resetRegistryCaches,
  tenantDatabaseIds,
} from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, openSecret, sealSecret } from '../../src/seal.ts';
import { endTenantPools, openTenantPool } from '../../src/tenant-db.ts';
import { closeConnections } from '../../src/testing.ts';
import { passwordsOf, scrubUrlText } from '../../src/url-scrub.ts';
import {
  createScratch,
  dropScratch,
  envFor,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
} from './scratch.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  await closeConnections();
  vi.resetModules();
});

const SCRATCH_PREFIX = 'erp_ts6a_noleak_';
const run = `n${randomBytes(4).toString('hex')}`;
const id = (suffix: string): string => `${run}${suffix}`;
const marker = `marker${randomBytes(9).toString('hex')}`;

const keyBytes = (): Buffer => randomBytes(32);
const ringOf = (...parts: [string, Buffer][]): string =>
  parts.map(([kid, key]) => `${kid}:${key.toString('base64')}`).join(',');
const KEY1 = keyBytes();
const KEY2 = keyBytes();
const OTHER1 = keyBytes();
const RING1 = ringOf(['k1', KEY1]);
const RING12 = ringOf(['k2', KEY2], ['k1', KEY1]);
const RING2 = ringOf(['k2', KEY2]);
/** The same key id with other bytes: a wrong key. */
const WRONG1 = ringOf(['k1', OTHER1]);

/** What may never appear: filled as URLs and sealed values are made. */
const forbidden = new Set<string>();
for (const key of [KEY1, KEY2, OTHER1]) {
  forbidden.add(key.toString('base64'));
  forbidden.add(key.toString('hex'));
}
for (const ring of [RING1, RING12, RING2, WRONG1]) {
  for (const entry of ring.split(',')) forbidden.add(entry);
}
forbidden.add(marker);

const URL_WITH_USER = /postgres(?:ql)?:\/\/[^\s/@]*@/i;
const SEALED = /\bv1\.[a-z0-9]{1,16}\.[A-Za-z0-9_-]{12,}/;

/** The leaks in `text`, as short labels (never the leaked text itself). */
function leaksIn(text: string): string[] {
  const found: string[] = [];
  let n = 0;
  for (const bad of forbidden) {
    n += 1;
    if (text.includes(bad)) found.push(`forbidden text #${n}`);
  }
  if (URL_WITH_USER.test(text)) found.push('a database URL with a user');
  if (SEALED.test(text)) found.push('a sealed value');
  return found;
}

let scratch = '';
let env: Env = {};
let owner: ReturnType<typeof postgres> | undefined;
/** Every line of console, stdout and stderr and every error text since the last check. */
let seen: string[] = [];

const spies = ['log', 'info', 'warn', 'error', 'debug'] as const;

/**
 * The text of an error: message, stack and the cause chain, and every field of its own as a log
 * line or an error report would print it (Node's ERR_INVALID_URL carries the text it refused in
 * `input`; review of the TS6A merge of main).
 */
function errorText(error: unknown): string {
  if (error instanceof Error) {
    const cause = error.cause === undefined ? '' : `\n${errorText(error.cause)}`;
    const fields = `${inspect(error, { depth: 4 })}\n${JSON.stringify(error)}`;
    return `${error.name}: ${error.message}\n${error.stack ?? ''}\n${fields}${cause}`;
  }
  return String(error);
}

/** `fn()` with its error recorded: resolves to the value or the error, never rejects. */
async function observe<T>(fn: () => Promise<T> | T): Promise<{ value?: T; error?: Error }> {
  try {
    return { value: await fn() };
  } catch (error) {
    seen.push(errorText(error));
    return { error: error as Error };
  }
}

interface Ran {
  code: number;
  out: string[];
  err: string[];
}

/** One command of `pnpm db:databases`, in-process, everything it writes recorded. */
async function cmd(
  argv: string[],
  opts: { stdin?: string; ring?: string; queue?: string; env?: Env } = {},
): Promise<Ran> {
  const out: string[] = [];
  const err: string[] = [];
  const code = await main(
    argv,
    {
      stdin: Readable.from([opts.stdin ?? '']),
      stdout: { write: (t: string) => void out.push(t) },
      stderr: { write: (t: string) => void err.push(t) },
    },
    {
      ...env,
      ...opts.env,
      DATABASE_SECRET_KEYS: opts.ring ?? RING1,
      DATABASE_DISPATCH_SECRET_KEYS: opts.queue,
    },
  );
  seen.push(...out, ...err);
  return { code, out, err };
}

/** A URL of the scratch database for `role` with the marker as its password. */
function markerUrl(role: 'client' | 'migrator', host?: { name: string; port: string }): string {
  const url = platformUrlFor(role, scratch, { name: `erp_${role}`, password: marker });
  if (host) {
    url.hostname = host.name;
    url.port = host.port;
  }
  url.searchParams.set('connect_timeout', '2');
  forbidden.add(url.toString());
  return url.toString();
}
const unreachable = { name: '127.0.0.1', port: '1' };

beforeAll(async () => {
  scratch = await createScratch(SCRATCH_PREFIX);
  env = envFor(scratch);
  owner = postgres(platformUrlFor('migrator', scratch).toString(), { max: 1, onnotice: () => {} });
  // The URLs of the roles the run really uses are secrets too.
  for (const role of ['client', 'admin', 'migrator'] as const) {
    const url = platformUrlFor(role, scratch);
    forbidden.add(url.toString());
    forbidden.add(url.password);
  }
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  resetRegistryCaches();
  await endTenantPools();
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  seen = [];
  resetRegistryCaches();
  await endTenantPools();
  for (const method of spies) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      seen.push(args.map((a) => (a instanceof Error ? errorText(a) : String(a))).join(' '));
    });
  }
});

afterEach(() => {
  vi.restoreAllMocks();
  const leaks = leaksIn(seen.join('\n'));
  seen = [];
  expect(leaks).toEqual([]);
});

/** Registers `databaseId` and seals `url` as its credential of `role`, through the command. */
async function register(databaseId: string, role: 'client' | 'migrator', url: string) {
  expect(
    (
      await cmd([
        'add',
        '--id',
        databaseId,
        '--kind',
        'shared',
        '--region',
        'eu',
        '--host',
        'local',
      ])
    ).code,
  ).toBe(0);
  expect(
    (await cmd(['set-credential', '--id', databaseId, '--role', role], { stdin: url })).code,
  ).toBe(0);
}

describe('the detector', () => {
  it('finds the marker, a URL, a key and a sealed value, and nothing else', () => {
    expect(leaksIn(`password ${marker} here`)).not.toEqual([]);
    expect(leaksIn('postgres://erp_client@host/db')).not.toEqual([]);
    expect(leaksIn(`k ${KEY1.toString('base64')}`)).not.toEqual([]);
    expect(leaksIn('v1.k1.AAAAAAAAAAAAAAAAAAAA.BBBB.CCCC')).not.toEqual([]);
    expect(leaksIn('standard input does not hold a postgres:// or postgresql:// URL')).toEqual([]);
    expect(leaksIn('database a registered: state preparing')).toEqual([]);
    // The check of afterEach: this text stays out of `seen`.
  });
});

describe('every command', () => {
  it('writes no credential on success', async () => {
    const A = id('a');
    expect(
      (await cmd(['add', '--id', A, '--kind', 'dedicated', '--region', 'eu', '--host', 'local']))
        .code,
    ).toBe(0);
    expect((await cmd(['set', '--id', A, '--max-tenants', '5'])).code).toBe(0);
    const set = await cmd(['set-credential', '--id', A, '--role', 'client'], {
      stdin: `${markerUrl('client')}\n`,
    });
    expect(set.code).toBe(0);
    expect(set.out.join('')).toContain(`credential of ${A} for role client sealed with key k1`);
    const list = await cmd(['list']);
    expect(list.code).toBe(0);
    expect(list.out.join('').includes(`${A} kind=dedicated`)).toBe(true);
    expect(list.out.join('')).toContain('credentials=client');
    // The sealed value is in the table, never in an answer.
    const [stored] =
      (await owner?.unsafe(
        `select sealed from platform.database_credentials where database_id = $1`,
        [A],
      )) ?? [];
    forbidden.add(String(stored?.sealed));
    const reseal = await cmd(['reseal'], { ring: RING12 });
    expect(reseal.code).toBe(0);
    expect(reseal.out.join('\n')).toMatch(/resealed from key k1: [1-9]/);
    const [moved] =
      (await owner?.unsafe(
        `select sealed from platform.database_credentials where database_id = $1`,
        [A],
      )) ?? [];
    forbidden.add(String(moved?.sealed));
    // The URL still opens, with the new first key alone.
    expect(
      openSecret(
        String(moved?.sealed),
        credentialAad(A, 'client'),
        loadSecretKeys({ DATABASE_SECRET_KEYS: RING2 }),
      ),
    ).toBe(markerUrl('client'));
  });

  it('writes no credential when the URL on standard input is refused', async () => {
    const A = id('b');
    expect(
      (await cmd(['add', '--id', A, '--kind', 'shared', '--region', 'eu', '--host', 'local'])).code,
    ).toBe(0);
    const good = markerUrl('client');
    const attempts: string[] = [
      `not a url ${marker}`,
      good.replace('postgres://', 'mysql://'),
      good.replace('erp_client', 'erp_admin'),
      good.replace('erp_client', 'x'),
      `postgres://erp_client:${marker}@/`,
      `${marker}`,
    ];
    for (const stdin of attempts) {
      const r = await cmd(['set-credential', '--id', A, '--role', 'client'], { stdin });
      expect(r.code).toBe(1);
      expect(r.err).toHaveLength(1);
    }
    // A URL of the wrong role for the role asked.
    const wrongRole = await cmd(['set-credential', '--id', A, '--role', 'migrator'], {
      stdin: good,
    });
    expect(wrongRole.err).toEqual(['db:databases: the user of the URL is not erp_migrator\n']);
  });

  it('writes no credential when the URL is given as an argument', async () => {
    for (const argv of [
      ['set-credential', '--id', id('b'), '--role', 'client', markerUrl('client')],
      ['set-credential', '--id', id('b'), '--role', 'client', `--url=${markerUrl('client')}`],
      ['set-credential', '--id', id('b'), '--role', 'client', '--url', markerUrl('client')],
      [
        'add',
        '--id',
        id('b'),
        '--kind',
        'shared',
        '--region',
        'eu',
        '--host',
        'local',
        '--note',
        markerUrl('client'),
      ],
    ]) {
      const r = await cmd(argv);
      expect(r.code).toBe(1);
      expect(r.err.join('')).toMatch(/standard input/);
    }
  });

  it('writes no key when the keys are missing, wrong or removed', async () => {
    const A = id('c');
    await register(A, 'client', markerUrl('client'));
    // No key at all.
    for (const argv of [['set-credential', '--id', A, '--role', 'client'], ['reseal']]) {
      const r = await cmd(argv, { stdin: markerUrl('client'), ring: '' });
      expect(r.err).toEqual(['db:databases: DATABASE_SECRET_KEYS is not set\n']);
    }
    // A malformed ring that holds the marker where a key belongs.
    for (const ring of [
      `k1:${marker}`,
      `k1:${KEY1.toString('base64').slice(8)}`,
      `${marker}`,
      `K1:${KEY1.toString('base64')}`,
    ]) {
      const r = await cmd(['reseal'], { ring });
      expect(r.code).toBe(1);
      expect(r.err.join('')).toMatch(/^db:databases: DATABASE_SECRET_KEYS entry 1 /);
    }
    // The key that sealed the rows is gone (RING2 lacks k1), or another key has its id.
    for (const ring of [RING2, WRONG1]) {
      const r = await cmd(['reseal'], { ring });
      expect(r.code).toBe(1);
      expect(r.err.join('')).toContain('does not open with the keys; nothing was changed');
    }
  });

  it('writes no key and no credential of the queue when its ring is missing, wrong, malformed or shared', async () => {
    const A = id('qr');
    await cmd(['add', '--id', A, '--kind', 'shared', '--region', 'eu', '--host', 'local']);
    const url = new URL(markerUrl('client'));
    url.username = 'erp_dispatch';
    forbidden.add(url.toString());
    const stdin = url.toString();
    const argv = ['set-credential', '--id', A, '--role', 'dispatch'];
    // The keys that are forbidden above, as the ring of the queue; `KEY1` is in the other ring too.
    const own = ringOf(['k1', KEY2]);
    expect((await cmd(argv, { stdin, queue: own })).code).toBe(0);
    for (const queue of [undefined, `k1:${marker}`, marker, `${own},${marker}`, RING1, WRONG1]) {
      const stored = await cmd(argv, { stdin: `${stdin} `, queue });
      const resealed = await cmd(['reseal'], { queue });
      const opened = await cmd(['set', '--id', A, '--state', 'active'], { queue });
      for (const ran of [stored, resealed, opened]) {
        expect(ran.code).toBe(1);
        expect(ran.err.join('')).toMatch(/^db:databases: /);
      }
    }
    await owner?.unsafe(`delete from platform.database_credentials where role = 'dispatch'`);
  });

  it('writes no credential when the platform database is unreachable or refuses the password', async () => {
    const refused = markerUrl('migrator');
    const gone = markerUrl('migrator', unreachable);
    for (const url of [refused, gone]) {
      for (const argv of [
        ['list'],
        ['add', '--id', id('d'), '--kind', 'shared', '--region', 'eu', '--host', 'local'],
        ['set', '--id', 'main', '--max-tenants', '9'],
        ['reseal'],
      ]) {
        const r = await cmd(argv, { env: { MIGRATOR_PLATFORM_DATABASE_URL: url } });
        expect(r.code).toBe(1);
        expect(r.err).toHaveLength(1);
        expect(r.err[0]).toMatch(/^db:databases: /);
      }
    }
  }, 60_000);

  it('hosting: 8. writes no credential when the migrator credential does not open, refuses the password or cannot be reached', async () => {
    const W = id('w'); // wrong password: 28P01
    const U = id('u'); // unreachable host
    const K = id('k'); // sealed under a key the run no longer has
    await register(W, 'migrator', markerUrl('migrator'));
    await register(U, 'migrator', markerUrl('migrator', unreachable));
    await register(K, 'migrator', markerUrl('migrator'));
    const wrong = await cmd(['set', '--id', W, '--accepts-new', 'true']);
    expect(wrong.err).toEqual([
      `db:databases: database ${W} cannot be read as the migrator (28P01)\n`,
    ]);
    const gone = await cmd(['set', '--id', U, '--state', 'active']);
    expect(gone.code).toBe(1);
    expect(gone.err).toHaveLength(1);
    const wrongKey = await cmd(['set', '--id', K, '--accepts-new', 'true'], { ring: WRONG1 });
    expect(wrongKey.err).toEqual([
      `db:databases: the migrator credential of ${K} does not open with the keys\n`,
    ]);
    const removed = await cmd(['set', '--id', K, '--accepts-new', 'true'], { ring: RING2 });
    expect(removed.err).toEqual([
      `db:databases: the migrator credential of ${K} does not open with the keys\n`,
    ]);
  }, 60_000);

  it('writes no credential in a child process either', () => {
    const child = spawnSync(
      'node_modules/.bin/tsx',
      ['tools/db/databases.mjs', 'set-credential', '--id', id('a'), '--role', 'client'],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        input: `${markerUrl('client').replace('erp_client', 'erp_admin')}\n`,
        env: { ...process.env, ...env, DATABASE_SECRET_KEYS: RING1 },
      },
    );
    expect(child.status).toBe(1);
    expect(child.stderr.trim()).toBe('db:databases: the user of the URL is not erp_client');
    seen.push(child.stdout, child.stderr);
  }, 60_000);
});

describe('the functions of the registry', () => {
  const clientEnv = (extra: Env = {}): Env => ({ ...env, DATABASE_SECRET_KEYS: RING1, ...extra });

  it('loadSecretKeys: reads a ring and refuses a bad one without a word of it', () => {
    expect(loadSecretKeys({ DATABASE_SECRET_KEYS: RING12 }).map((k) => k.kid)).toEqual([
      'k2',
      'k1',
    ]);
    for (const ring of [
      `k1:${marker}`,
      marker,
      `k1:${KEY1.toString('base64')},k1:${KEY2.toString('base64')}`,
      `k1:${KEY1.subarray(0, 16).toString('base64')}`,
    ]) {
      let thrown: unknown;
      try {
        loadSecretKeys({ DATABASE_SECRET_KEYS: ring });
      } catch (e) {
        thrown = e;
        seen.push(errorText(e));
      }
      expect(thrown).toBeInstanceOf(DbEnvError);
    }
  });

  it('openSecret: opens with a key of the list and fails alike for a wrong key, a removed key and a moved value', () => {
    const url = markerUrl('client');
    const sealed = sealSecret(
      url,
      credentialAad('x', 'client'),
      loadSecretKeys({ DATABASE_SECRET_KEYS: RING1 }),
    );
    forbidden.add(sealed);
    expect(
      openSecret(
        sealed,
        credentialAad('x', 'client'),
        loadSecretKeys({ DATABASE_SECRET_KEYS: RING12 }),
      ),
    ).toBe(url);
    const failures: [string, string, string][] = [
      ['a wrong key', credentialAad('x', 'client'), WRONG1],
      ['a removed key', credentialAad('x', 'client'), RING2],
      ['another row', credentialAad('y', 'client'), RING1],
      ['another role', credentialAad('x', 'admin'), RING1],
    ];
    for (const [, aad, ring] of failures) {
      const e = (() => {
        try {
          openSecret(sealed, aad, loadSecretKeys({ DATABASE_SECRET_KEYS: ring }));
        } catch (error) {
          seen.push(errorText(error));
          return error as Error;
        }
        return undefined;
      })();
      expect(e?.message).toBe('the sealed value cannot be opened');
    }
  });

  it('databaseUrl and listDatabases: answer without logging, and fail without a credential', async () => {
    const G = id('g');
    const url = markerUrl('client');
    await register(G, 'client', url);
    await owner?.unsafe(`update platform.databases set state = 'active' where id = $1`, [G]);
    const e = clientEnv();
    expect((await observe(() => databaseUrl(G, 'client', e))).value).toBe(url);
    const listed = await observe(() => listDatabases({ role: 'client', env: e }));
    expect(listed.value?.some((d) => d.id === G)).toBe(true);
    // The credential is there but the key is wrong, or removed.
    for (const ring of [WRONG1, RING2]) {
      resetRegistryCaches();
      const failure = await observe(() =>
        databaseUrl(G, 'client', clientEnv({ DATABASE_SECRET_KEYS: ring })),
      );
      expect(failure.error?.message).toBe('the sealed value cannot be opened');
    }
    // `tenantDatabaseIds` reads the same credentials.
    resetRegistryCaches();
    const ids = await observe(() => tenantDatabaseIds({ role: 'client', env: e }));
    expect(ids.value).toContain(G);
    // An id with no credential.
    expect((await observe(() => databaseUrl(id('none'), 'client', e))).error?.name).toBe(
      'UnknownDatabaseError',
    );
    // The platform database cannot be reached, or refuses the password.
    for (const platform of [markerUrl('client'), markerUrl('client', unreachable)]) {
      resetRegistryCaches();
      const down = clientEnv({ CLIENT_PLATFORM_DATABASE_URL: platform });
      expect(
        (await observe(() => listDatabases({ role: 'client', env: down }))).error,
      ).toBeDefined();
      expect((await observe(() => databaseUrl(G, 'client', down))).error).toBeDefined();
    }
  }, 60_000);

  it('openTenantPool: a wrong password (28P01) and an unreachable host leave no credential in the error', async () => {
    const P = id('p'); // sealed URL with a wrong password
    const Q = id('q'); // sealed URL to a host nobody listens on
    await register(P, 'client', markerUrl('client'));
    await register(Q, 'client', markerUrl('client', unreachable));
    const e = clientEnv();
    const wrong = await observe(() => openTenantPool(P, 'client', e));
    expect(wrong.error).toBeDefined();
    expect((wrong.error as Error & { code?: string }).code).toBe('28P01');
    const gone = await observe(() => openTenantPool(Q, 'client', e));
    expect(gone.error).toBeDefined();
    // A sealed value that does not open, and an id with nothing.
    const closed = await observe(() =>
      openTenantPool(P, 'client', clientEnv({ DATABASE_SECRET_KEYS: RING2 })),
    );
    expect(closed.error?.message).toBe('the sealed value cannot be opened');
    expect((await observe(() => openTenantPool(id('zz'), 'client', e))).error?.name).toBe(
      'UnknownDatabaseError',
    );
    // A pool of the environment's own URL opens, and nothing is logged.
    const own = await observe(() => openTenantPool('main', 'client', e));
    expect(own.value).toBeDefined();
    await endTenantPools();
  }, 60_000);

  it('openTenantPool: a credential whose text the driver cannot connect with leaves no part of it in any field of the error', async () => {
    // Review of the TS6A merge of main: the command refuses such a text (`checkCredentialUrl`),
    // so the row is written as the owner, as any other writer of the table could (TS6B's
    // `db:create`). The driver's error names the host it could not find; no field of it (as a log
    // line or an error report would print them) may hold the password or the URL.
    const R = id('r');
    const bad = `postgres://erp_client:${marker}@127.0.0.1:notaport/${scratch}`;
    forbidden.add(bad);
    const keys = loadSecretKeys({ DATABASE_SECRET_KEYS: RING1 });
    await owner?.unsafe(
      `insert into platform.databases (id, region, kind, host, state, accepts_new)
       values ($1, 'eu', 'shared', 'local', 'active', false)`,
      [R],
    );
    await owner?.unsafe(
      `insert into platform.database_credentials (database_id, role, sealed, key_id)
       values ($1, 'client', $2, 'k1')`,
      [R, sealSecret(bad, credentialAad(R, 'client'), keys)],
    );
    const refused = await observe(() => openTenantPool(R, 'client', clientEnv()));
    expect(refused.error).toBeDefined();
    expect(inspect(refused.error, { depth: 4 })).not.toContain(marker);
    expect(JSON.stringify(refused.error)).not.toContain(marker);
    await endTenantPools();
  }, 60_000);
});

describe('the password rule the command scrubs with', () => {
  it('keeps the written password of a URL whose password holds a malformed escape', () => {
    // The command collects passwords with `passwordsOf` of url-scrub.ts; its earlier own copy
    // dropped a password that `decodeURIComponent` refuses, so such a password went unscrubbed.
    const password = `%zz${marker}`;
    const url = `postgres://erp_client:${password}@db.example.test/x`;
    expect(passwordsOf(url)).toContain(password);
    const scrubbed = scrubUrlText(`authentication failed with ${password}`, passwordsOf(url));
    expect(scrubbed).not.toContain(marker);
    expect(scrubbed).toBe('authentication failed with <secret>');
  });
});
