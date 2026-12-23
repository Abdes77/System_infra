// Which databases are migrated, and in what order (TS6BS07; docs/design/part-30.md 2.9):
// `migrationTargets`, `migrationTarget` and `registryEnv` of src/migrate-targets.ts. A slow test
// (ERP_SLOW_TESTS=1): it works on a platform database of its own, never on the shared one, whose
// registry holds the rows of other tests.
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseKind, DatabaseState } from '../../src/contract.ts';
import { type Env, localDbEnv } from '../../src/env.ts';
import {
  type MigrationTarget,
  migrationTarget,
  migrationTargets,
  registryEnv,
} from '../../src/migrate-targets.ts';
import { DatabasesError, setCredential } from '../../src/registry-write.ts';
import { createScratch, dropScratch, SCRATCH_TIMEOUT_MS } from '../registry/scratch.ts';
import {
  createEmpty,
  dropAll,
  dropStale,
  expectClean,
  migratorEnv,
  migratorUrlOf,
  newRing,
  register,
  wrongUrlOf,
} from './databases.ts';

const RING = newRing();
const OTHER = newRing('k2');
/** The registered databases are never opened here, so their URLs name none that exists. */
const urlOf = (id: string): string => migratorUrlOf(`erp_ts6b_none_${id}`);

let scratch = '';
let empty = '';
let owner: postgres.Sql | undefined;
const sql = (): postgres.Sql => {
  if (!owner) throw new Error('the scratch database is not ready');
  return owner;
};
const env = (more: Env = {}): Env =>
  migratorEnv(scratch, { DATABASE_SECRET_KEYS: RING.text, ...more });
const ids = (targets: MigrationTarget[]): string[] => targets.map((t) => t.id);
/** A registered database with a credential that opens. */
const add = (id: string, state: DatabaseState = 'active', kind: DatabaseKind = 'shared') =>
  register(sql(), id, { state, kind, url: urlOf(id), keys: RING.keys });

let warned: string[] = [];

beforeAll(async () => {
  dropStale();
  scratch = await createScratch('erp_ts6a_targets_');
  empty = createEmpty();
  owner = postgres(migratorUrlOf(scratch), { max: 1, onnotice: () => {} });
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await owner?.end({ timeout: 5 });
  dropScratch(scratch);
  if (empty) dropAll([empty]);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  await sql().unsafe('delete from platform.database_credentials');
  await sql().unsafe(`delete from platform.databases where id <> 'main'`);
  warned = [];
  vi.spyOn(console, 'warn').mockImplementation((...args) => void warned.push(args.join(' ')));
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('registryEnv', () => {
  const carried = {
    DATABASE_SECRET_KEYS: RING.text,
    NEON_API_KEY: 'made-up',
    NEON_API_URL: 'http://127.0.0.1:1',
  };

  it('with a target answers its URLs and the three variables of the caller, nothing else', () => {
    const caller = { ...migratorEnv('erp_elsewhere'), ...carried, OTHER: 'x' };
    expect(registryEnv('multi', caller)).toEqual({ ...localDbEnv('multi'), ...carried });
    expect(registryEnv('multi', { NEON_API_KEY: '' })).toEqual(localDbEnv('multi'));
  });

  it('without a target and URLs answers target dev with the variables; with URLs the caller’s own', () => {
    expect(registryEnv(undefined, carried)).toEqual({ ...localDbEnv('dev'), ...carried });
    const own = { ...migratorEnv('erp_own'), ...carried, OTHER: 'x' };
    const before = { ...own };
    expect(registryEnv(undefined, own)).toEqual(before);
    expect(own).toEqual(before);
  });
});

describe('migrationTargets', () => {
  it('lists the platform, the environment in its order, then the registry by id, each with its URL', async () => {
    for (const id of ['r_b', 'r_a', 'r10', 'a_first']) await add(id);
    const targets = await migrationTargets(
      env({
        MIGRATOR_TENANT_DATABASE_URL_Z: urlOf('z'),
        MIGRATOR_TENANT_DATABASE_URL_C: urlOf('c'),
      }),
    );
    expect(ids(targets)).toEqual(['platform', 'main', 'z', 'c', 'a_first', 'r10', 'r_a', 'r_b']);
    expect(targets[0]).toEqual({
      id: 'platform',
      kind: 'platform',
      state: null,
      url: migratorUrlOf(scratch),
      registered: false,
    });
    expect(targets[1]).toMatchObject({ kind: 'shared', state: 'active', registered: true });
    expect(targets[2]).toEqual({
      id: 'z',
      kind: 'shared',
      state: null,
      url: urlOf('z'),
      registered: false,
    });
    expect(targets.slice(4).map((t) => t.url)).toEqual(['a_first', 'r10', 'r_a', 'r_b'].map(urlOf));
    expect(warned).toEqual([]);
  });

  it('takes the URL of the environment where both name a database, whatever its state', async () => {
    await add('both', 'draining', 'dedicated');
    await add('gone', 'retired');
    const vars = env({
      MIGRATOR_TENANT_DATABASE_URL_BOTH: urlOf('from_env'),
      MIGRATOR_TENANT_DATABASE_URL_GONE: urlOf('gone_env'),
    });
    const both = {
      id: 'both',
      kind: 'dedicated',
      state: 'draining',
      url: urlOf('from_env'),
      registered: true,
    };
    const targets = await migrationTargets(vars);
    expect(ids(targets)).toEqual(['platform', 'main', 'both', 'gone']);
    expect(targets[2]).toEqual(both);
    expect(await migrationTarget('both', vars)).toEqual(both);
  });

  it('takes every kind in preparing, active and draining; never disabled or retired', async () => {
    const wanted: string[] = [];
    for (const kind of ['shared', 'dedicated', 'restore'] as const) {
      for (const state of ['preparing', 'active', 'draining', 'disabled', 'retired'] as const) {
        await add(`${kind}_${state}`, state, kind);
        if (state !== 'disabled' && state !== 'retired') wanted.push(`${kind}_${state}`);
      }
    }
    const targets = await migrationTargets(env());
    expect(ids(targets)).toEqual(['platform', 'main', ...wanted.sort()]);
    for (const t of targets.slice(2)) expect(`${t.kind}_${t.state}`).toBe(t.id);
    expect(warned).toEqual([]);
  });

  it('leaves out a preparing row without a credential, with one line that names the ids', async () => {
    await register(sql(), 'new_b', { state: 'preparing' });
    await register(sql(), 'new_a', { state: 'preparing' });
    await add('ready', 'preparing');
    expect(ids(await migrationTargets(env()))).toEqual(['platform', 'main', 'ready']);
    expect(warned).toEqual(['db.migrate_skipped {"ids":["new_a","new_b"]}']);
  });

  it('keeps a row without a usable credential, with its problem and no URL', async () => {
    await register(sql(), 'none', { state: 'active' });
    // Another role's credential is not the migrator's.
    await setCredential(sql(), { id: 'none', role: 'client' }, urlOf('none'), RING.keys);
    await register(sql(), 'sealed', { url: urlOf('sealed'), keys: OTHER.keys });
    await register(sql(), 'sealed_new', {
      state: 'preparing',
      url: urlOf('sealed_new'),
      keys: OTHER.keys,
    });
    const problems = async (keys: string | undefined) =>
      (await migrationTargets(env({ DATABASE_SECRET_KEYS: keys })))
        .slice(2)
        .map((t) => [t.id, t.url, t.problem]);
    const expected = [
      ['none', null, 'no_credential'],
      ['sealed', null, 'credential_not_opened'],
      ['sealed_new', null, 'credential_not_opened'],
    ];
    expect(await problems(RING.text)).toEqual(expected);
    expect(await problems(undefined)).toEqual(expected);
    expect(await problems('malformed')).toEqual(expected);
    expect(await problems(OTHER.text)).toEqual([
      ['none', null, 'no_credential'],
      ['sealed', urlOf('sealed'), undefined],
      ['sealed_new', urlOf('sealed_new'), undefined],
    ]);
    expect(warned).toEqual([]);
  });

  it('reads the registry anew on every call, past the caches of the lookups', async () => {
    await add('moves');
    expect((await migrationTargets(env())).at(-1)?.url).toBe(urlOf('moves'));
    await setCredential(sql(), { id: 'moves', role: 'migrator' }, urlOf('moved'), RING.keys);
    await add('newer');
    const targets = await migrationTargets(env());
    expect(ids(targets)).toEqual(['platform', 'main', 'moves', 'newer']);
    expect(targets[2]?.url).toBe(urlOf('moved'));
  });

  it('knows no registry row on a platform database without the columns of migration 3000', async () => {
    const vars = migratorEnv(empty);
    const expected = [
      ['platform', null, false],
      ['main', null, false],
    ];
    const seen = async () =>
      (await migrationTargets(vars)).map((t) => [t.id, t.state, t.registered]);
    expect(await seen()).toEqual(expected);
    const before = postgres(migratorUrlOf(empty), { max: 1, onnotice: () => {} });
    try {
      await before.unsafe('create schema platform');
      await before.unsafe('create table platform.databases (id text primary key, region text)');
      await before.unsafe(`insert into platform.databases values ('main', 'eu'), ('old', 'eu')`);
    } finally {
      await before.end({ timeout: 5 });
    }
    expect(await seen()).toEqual(expected);
  });

  it('says that the registry cannot be read in one sentence without a URL, a password or a cause', async () => {
    const vars = env({ MIGRATOR_PLATFORM_DATABASE_URL: wrongUrlOf(scratch) });
    const error = await migrationTargets(vars).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabasesError);
    expect((error as Error).message).toBe(
      'the registry of the platform database cannot be read as the migrator (28P01)',
    );
    expect((error as Error).cause).toBeUndefined();
    expectClean([RING.text], error, (error as Error).stack);
  });
});

describe('migrationTarget', () => {
  it('finds one database in any state but retired, and says why it has no URL', async () => {
    await add('off', 'disabled');
    await add('gone', 'retired');
    await register(sql(), 'new', { state: 'preparing' });
    expect(await migrationTarget('off', env())).toMatchObject({
      state: 'disabled',
      url: urlOf('off'),
    });
    expect(await migrationTarget('new', env())).toMatchObject({
      url: null,
      problem: 'no_credential',
    });
    expect(await migrationTarget('main', env())).toMatchObject({ url: migratorUrlOf(scratch) });
    for (const id of ['gone', 'unknown', 'platform']) {
      expect(await migrationTarget(id, env()), id).toBeNull();
    }
    expect(warned).toEqual([]);
  });
});
