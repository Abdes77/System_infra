// `pnpm standby:migrate` (tools/standby/migrate.mjs, docs/design/part-31.md 2.4) with an injected
// migrator and a recorded `standbySync`: without STANDBY_URLS it is one `migrate()` with the
// environment and the arguments, exactly `pnpm db:migrate`; with standbys the order is the
// standbys, the primaries, then the sync of every pair; a failure stops before the next stage,
// with a message clean of secrets. No database is reached: the steps for seed rows (seeds.mjs) are
// replaced by steps that do nothing; `seeds.test.ts` and `migrate-seeds.slow.test.ts` prove those.
import { resolve } from 'node:path';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { standbyMigrate } from '../migrate.mjs';
import { standbySync } from '../sync.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

vi.mock('../sync.mjs', () => ({ standbySync: vi.fn() }));
vi.mock('../seeds.mjs', () => ({
  openSeeds: async () => ({
    mark: async () => {},
    purge: async () => {},
    finish: async () => [],
    unfinished: () => '',
    close: async () => {},
  }),
}));
const sync = vi.mocked(standbySync);

type Env = Record<string, string | undefined>;
type Options = {
  env: Env;
  target?: string;
  extraFiles: unknown[];
  all?: true;
  parallel?: number;
  log: (l: string) => void;
};

const url = (role: string, port: number, db: string) =>
  `postgres://${role}:pw-${role}@127.0.0.1:${port}/${db}?connect_timeout=2`;

/** A platform database and the tenant databases `main` and `b`. */
const primaries: Env = {
  MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 1, 'erp_platform'),
  MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 1, 'erp_tenant'),
  MIGRATOR_TENANT_DATABASE_URL_B: url('erp_migrator', 1, 'erp_tenant_b'),
};
const withStandbys: Env = {
  ...primaries,
  STANDBY_URLS: `platform=${url('erp_migrator', 2, 'sp')},main=${url('erp_migrator', 2, 'st')},b=${url('erp_migrator', 2, 'sb')}`,
  STANDBY_REPLICATOR_URLS: `platform=${url('erp_replicator', 2, 'sp')},main=${url('erp_replicator', 2, 'st')},b=${url('erp_replicator', 2, 'sb')}`,
};
const extraArgs = ['--extra', 'tenant=extra/9999_x.sql'];
const extraFiles = [{ kind: 'tenant', path: resolve('extra/9999_x.sql') }];

/** A migrator that records its calls (and the sync's, in one list) and fails where told. */
function recorder(failAt?: (o: Options) => string | undefined) {
  const events: string[] = [];
  const calls: Options[] = [];
  const migrateFn = vi.fn(async (o: Options) => {
    calls.push(o);
    events.push(`migrate ${o.env.MIGRATOR_TENANT_DATABASE_URL ?? o.target ?? '?'}`);
    const why = failAt?.(o);
    if (why) throw new Error(why);
    return { applied: [], retries: 0 };
  });
  sync.mockImplementation(async (pair: { name: string }) => {
    events.push(`sync ${pair.name}`);
    return { partsCreated: [], partsDropped: [], tablesAdded: [], sequencesSet: [] };
  });
  const lines: string[] = [];
  const log = (l: string) => lines.push(l);
  return { events, calls, migrateFn, lines, log };
}

beforeEach(() => {
  sync.mockReset();
});

describe('standby:migrate without a standby', () => {
  it.each([
    ['unset', undefined],
    ['empty (an unset CI secret)', ''],
    ['blank', '  '],
  ])('STANDBY_URLS %s: one migrate() with the environment and the arguments', async (_n, value) => {
    const env: Env = { ...primaries, STANDBY_URLS: value };
    const r = recorder();
    const argv = ['--target', 'test', ...extraArgs];
    expect(await standbyMigrate({ env, argv, migrateFn: r.migrateFn, log: r.log })).toBe(0);
    expect(r.migrateFn).toHaveBeenCalledTimes(1);
    expect(r.calls[0]).toEqual({ env, target: 'test', extraFiles, log: expect.any(Function) });
    expect(r.calls[0]?.env).toBe(env);
    expect(sync).not.toHaveBeenCalled();
  });

  it.each([
    ['--generated', 'only'],
    ['--no-generated', 'skip'],
  ])('passes %s on, as pnpm db:migrate does', async (flag, generated) => {
    const r = recorder();
    const argv = [flag];
    expect(await standbyMigrate({ env: primaries, argv, migrateFn: r.migrateFn, log: r.log })).toBe(
      0,
    );
    expect(r.calls).toEqual([
      { env: primaries, target: undefined, extraFiles: [], generated, log: expect.any(Function) },
    ]);
  });

  it('passes no target when the command has none', async () => {
    const r = recorder();
    expect(await standbyMigrate({ env: primaries, migrateFn: r.migrateFn, log: r.log })).toBe(0);
    expect(r.calls).toEqual([
      { env: primaries, target: undefined, extraFiles: [], log: expect.any(Function) },
    ]);
  });

  it('a failing migration exits 1 with a clean message', async () => {
    const r = recorder(() => `could not connect to ${primaries.MIGRATOR_TENANT_DATABASE_URL}`);
    expect(await standbyMigrate({ env: primaries, migrateFn: r.migrateFn, log: r.log })).toBe(1);
    expect(r.lines.at(-1)).toMatch(/^standby:migrate failed at the migration: could not connect/);
    for (const line of r.lines) {
      expect(line).not.toContain('pw-erp_migrator');
      expect(line).not.toContain('postgres://');
    }
  });

  it('a bad argument exits 1 before any migration', async () => {
    const r = recorder();
    expect(
      await standbyMigrate({
        env: primaries,
        argv: ['--extra', 'other=x.sql'],
        migrateFn: r.migrateFn,
        log: r.log,
      }),
    ).toBe(1);
    expect(r.migrateFn).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(/--extra needs/);
  });

  it('refuses a call without an environment', async () => {
    const r = recorder();
    await expect(
      standbyMigrate({ env: undefined as unknown as Env, migrateFn: r.migrateFn, log: r.log }),
    ).rejects.toThrow(/needs an env/);
    expect(r.migrateFn).not.toHaveBeenCalled();
  });
});

describe('standby:migrate with standbys', () => {
  it('migrates the standbys, then the primaries, then syncs every pair', async () => {
    const r = recorder();
    expect(
      await standbyMigrate({
        env: withStandbys,
        argv: extraArgs,
        migrateFn: r.migrateFn,
        log: r.log,
      }),
    ).toBe(0);
    expect(r.events).toEqual([
      `migrate ${url('erp_migrator', 2, 'st')}`,
      `migrate ${primaries.MIGRATOR_TENANT_DATABASE_URL}`,
      'sync platform',
      'sync main',
      'sync b',
    ]);
    // The standbys: their own environment, in the layout of the primaries, nothing else.
    expect(r.calls[0]).toEqual({
      env: {
        MIGRATOR_PLATFORM_DATABASE_URL: url('erp_migrator', 2, 'sp'),
        MIGRATOR_TENANT_DATABASE_URL: url('erp_migrator', 2, 'st'),
        MIGRATOR_TENANT_DATABASE_URL_B: url('erp_migrator', 2, 'sb'),
      },
      extraFiles,
      generated: 'skip',
      log: expect.any(Function),
    });
    // The primaries: the environment passed in, as it is.
    expect(r.calls[1]).toEqual({
      env: withStandbys,
      target: undefined,
      extraFiles,
      generated: 'skip',
      log: expect.any(Function),
    });
    expect(r.calls[1]?.env).toBe(withStandbys);
    // Each sync gets its pair and the cleaner.
    expect(sync.mock.calls.map(([p]) => (p as { standbyUrl: string }).standbyUrl)).toEqual([
      url('erp_migrator', 2, 'sp'),
      url('erp_migrator', 2, 'st'),
      url('erp_migrator', 2, 'sb'),
    ]);
    expect(r.lines.at(-1)).toBe(
      'standby:migrate: ok, standbys and primaries migrated and in step (platform, main, b)',
    );
  });

  // TS10A's phase makes tables from rows a standby gets by the copy: neither side runs it.
  it('refuses the generated-migrations phase before any migration', async () => {
    const r = recorder();
    const argv = ['--generated'];
    expect(
      await standbyMigrate({ env: withStandbys, argv, migrateFn: r.migrateFn, log: r.log }),
    ).toBe(1);
    expect(r.migrateFn).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(/--generated cannot be combined with STANDBY_URLS/);
  });

  it('a failing standby migration runs neither the primaries nor the sync', async () => {
    const standbyUrl = url('erp_migrator', 2, 'st');
    const r = recorder((o) =>
      o.env.MIGRATOR_TENANT_DATABASE_URL === standbyUrl ? `${standbyUrl} refused` : undefined,
    );
    expect(await standbyMigrate({ env: withStandbys, migrateFn: r.migrateFn, log: r.log })).toBe(1);
    expect(r.migrateFn).toHaveBeenCalledTimes(1);
    expect(sync).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(/^standby:migrate failed at the standbys: /);
    for (const line of r.lines) {
      expect(line).not.toContain('pw-erp_');
      expect(line).not.toContain('postgres://');
    }
  });

  it('a failing primary migration runs no sync', async () => {
    const primaryUrl = primaries.MIGRATOR_TENANT_DATABASE_URL;
    const r = recorder((o) => (o.env === withStandbys ? `${primaryUrl} is down` : undefined));
    expect(await standbyMigrate({ env: withStandbys, migrateFn: r.migrateFn, log: r.log })).toBe(1);
    expect(r.migrateFn).toHaveBeenCalledTimes(2);
    expect(sync).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(/^standby:migrate failed at the primaries: \*\*\* is down$/);
  });

  it('a failing sync stops before the next pair', async () => {
    const r = recorder();
    sync.mockImplementation(async (pair: { name: string }) => {
      r.events.push(`sync ${pair.name}`);
      if (pair.name === 'main') throw new Error('the subscription is gone');
      return { partsCreated: [], partsDropped: [], tablesAdded: [], sequencesSet: [] };
    });
    expect(await standbyMigrate({ env: withStandbys, migrateFn: r.migrateFn, log: r.log })).toBe(1);
    expect(r.events.slice(2)).toEqual(['sync platform', 'sync main']);
    expect(r.lines.at(-1)).toBe(
      'standby:migrate failed at the sync of "main": the subscription is gone',
    );
  });

  it('migrates a standby that was never set up and skips only its sync (TS7AS10)', async () => {
    const r = recorder();
    sync.mockImplementation(async (pair: { name: string }, options?: unknown) => {
      r.events.push(`sync ${pair.name}`);
      expect(options).toMatchObject({ skipNotSetUp: true });
      const empty = { partsCreated: [], partsDropped: [], tablesAdded: [], sequencesSet: [] };
      return pair.name === 'main' ? { ...empty, skipped: 'not-set-up' } : empty;
    });
    expect(await standbyMigrate({ env: withStandbys, migrateFn: r.migrateFn, log: r.log })).toBe(0);
    expect(r.events).toEqual([
      `migrate ${url('erp_migrator', 2, 'st')}`,
      `migrate ${primaries.MIGRATOR_TENANT_DATABASE_URL}`,
      'sync platform',
      'sync main',
      'sync b',
    ]);
    expect(r.lines.at(-1)).toBe(
      'standby:migrate: ok, standbys and primaries migrated (platform, main, b); not set up yet: main, run pnpm standby:init',
    );
  });

  it('refuses a configuration it cannot run before any migration', async () => {
    const r = recorder();
    expect(
      await standbyMigrate({
        env: { ...withStandbys, STANDBY_REPLICATOR_URLS: '' },
        migrateFn: r.migrateFn,
        log: r.log,
      }),
    ).toBe(1);
    expect(r.migrateFn).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(
      /^standby:migrate failed at the standby configuration: STANDBY_REPLICATOR_URLS has no entry/,
    );
  });

  it('refuses --target together with STANDBY_URLS before any migration', async () => {
    const r = recorder();
    expect(
      await standbyMigrate({
        env: withStandbys,
        argv: ['--target', 'test'],
        migrateFn: r.migrateFn,
        log: r.log,
      }),
    ).toBe(1);
    expect(r.migrateFn).not.toHaveBeenCalled();
    expect(r.lines.at(-1)).toMatch(/--target cannot be combined with STANDBY_URLS/);
  });
});

// `--all` (TS6BS08 joined with TS7A): the CI job runs `pnpm standby:migrate --all`.
describe('standby:migrate --all', () => {
  const noSecret = (lines: string[]) => {
    for (const line of lines) {
      expect(line).not.toContain('pw-');
      expect(line).not.toContain('postgres://');
    }
  };
  const neverAsked = vi.fn(async (): Promise<string[]> => []);
  /** A migrator that answers `failed` for the run of the primaries, as `migrate()` with `all`. */
  const failing = (r: ReturnType<typeof recorder>) => async (o: Options) => ({
    ...(await r.migrateFn(o)),
    failed: o.all ? [{ databaseId: 'b', message: 'migration tenant/1 failed (42P01)' }] : [],
  });

  it('without a standby it passes --all and --parallel to the one migrate()', async () => {
    const r = recorder();
    const run = (argv: string[]) =>
      standbyMigrate({
        env: primaries,
        argv,
        migrateFn: r.migrateFn,
        registryIdsFn: neverAsked,
        log: r.log,
      });
    expect(await run(['--all'])).toBe(0);
    expect(await run(['--all', '--parallel', '2'])).toBe(0);
    const base = { env: primaries, target: undefined, extraFiles: [], log: expect.any(Function) };
    expect(r.calls).toEqual([
      { ...base, all: true },
      { ...base, all: true, parallel: 2 },
    ]);
    // Nothing of a standby is looked at.
    expect(neverAsked).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
  });

  it.each([
    ['without a standby', primaries],
    ['with standbys', withStandbys],
  ])('refuses --database %s, before any migration', async (_name, env) => {
    const r = recorder();
    const argv = ['--database', 'b'];
    expect(await standbyMigrate({ env, argv, migrateFn: r.migrateFn, log: r.log })).toBe(1);
    expect(r.lines.at(-1)).toContain('standby:migrate takes no --database');
    expect(r.migrateFn).not.toHaveBeenCalled();
    noSecret(r.lines);
  });

  it('a database that failed without a standby makes it exit 1 and is named', async () => {
    const r = recorder();
    const argv = ['--all'];
    expect(await standbyMigrate({ env: primaries, argv, migrateFn: failing(r), log: r.log })).toBe(
      1,
    );
    expect(r.lines).toEqual([
      'standby:migrate: database b failed: migration tenant/1 failed (42P01)',
      'standby:migrate failed at the migration: 1 database(s) failed',
    ]);
  });

  it('with standbys a registry database without one stops it before the first stage', async () => {
    const r = recorder();
    const seedsFn = vi.fn();
    const code = await standbyMigrate({
      env: withStandbys,
      argv: ['--all'],
      migrateFn: r.migrateFn,
      seedsFn,
      registryIdsFn: async () => ['de_1', 'eu_2'],
      log: r.log,
    });
    expect(code).toBe(1);
    expect(r.lines).toEqual([
      'standby:migrate: the registry holds databases without a standby (de_1, eu_2): STANDBY_URLS covers the databases of the environment only; every registry database needs its own standby first (track TS7C)',
    ]);
    expect(seedsFn).not.toHaveBeenCalled();
    expect(r.migrateFn).not.toHaveBeenCalled();
    expect(sync).not.toHaveBeenCalled();
    noSecret(r.lines);
  });

  it('with standbys and no such database the known order runs, --all on the primaries only', async () => {
    const r = recorder();
    const code = await standbyMigrate({
      env: withStandbys,
      argv: ['--all', '--parallel=3'],
      migrateFn: r.migrateFn,
      registryIdsFn: async () => [],
      log: r.log,
    });
    expect(code).toBe(0);
    expect(r.calls).toHaveLength(2);
    expect(r.calls[0]).not.toHaveProperty('all');
    expect(r.calls[0]).not.toHaveProperty('parallel');
    expect(r.calls[1]).toMatchObject({ env: withStandbys, all: true, parallel: 3 });
    expect(r.events).toEqual([
      `migrate ${url('erp_migrator', 2, 'st')}`,
      `migrate ${url('erp_migrator', 1, 'erp_tenant')}`,
      'sync platform',
      'sync main',
      'sync b',
    ]);
    noSecret(r.lines);
  });

  it('with standbys a primary that failed stops before the sync', async () => {
    const r = recorder();
    const code = await standbyMigrate({
      env: withStandbys,
      argv: ['--all'],
      migrateFn: failing(r),
      registryIdsFn: async () => [],
      log: r.log,
    });
    expect(code).toBe(1);
    expect(r.lines).toContain(
      'standby:migrate: database b failed: migration tenant/1 failed (42P01)',
    );
    expect(r.lines.at(-1)).toContain('standby:migrate failed at the primaries: 1 database(s)');
    expect(sync).not.toHaveBeenCalled();
  });

  it('with standbys and no --all the registry is not looked at', async () => {
    const r = recorder();
    expect(
      await standbyMigrate({
        env: withStandbys,
        migrateFn: r.migrateFn,
        registryIdsFn: neverAsked,
        log: r.log,
      }),
    ).toBe(0);
    expect(neverAsked).not.toHaveBeenCalled();
    for (const c of r.calls) expect(c).not.toHaveProperty('all');
  });
});
