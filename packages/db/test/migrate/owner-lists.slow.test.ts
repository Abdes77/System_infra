// What the owner runs after a migration reaches the databases only the registry knows (TS6BS09):
// `ownerTargets` and `migratorDatabaseIds`, the online steps 0250 and 1150, `pnpm db:logs`,
// `pnpm db:storage status`, `pnpm db:parts` and the archive runs it finishes. A slow test
// (ERP_SLOW_TESTS=1): a platform database of the file's own, which is also its tenant database
// `main`, and a second database, `second`, known only by its sealed migrator credential. The two
// cases with `--target multi` put a row into the platform database of that target and hold its
// lock (`holdMulti`).
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { main as logsCommand } from '../../../../tools/db/logs.mjs';
import { main as partsCommand } from '../../../../tools/db/parts.mjs';
import { main as storageCommand } from '../../../../tools/db/storage.mjs';
import { finishArchiveRuns, type LookAtArchive } from '../../src/archive-drop.ts';
import type { Json, OnlineStep } from '../../src/contract.ts';
import { maintainDatedPartsOn } from '../../src/dated-parts.ts';
import type { Env } from '../../src/env.ts';
import { newId } from '../../src/id.ts';
import { type LogsSwitchOptions, logsSwitchStatus, switchLogs } from '../../src/logs-switch.ts';
import { migratorDatabaseIds, ownerTargets } from '../../src/migrate-targets.ts';
import { loadSteps, runOnline } from '../../src/online.ts';
import { recordStorageStatus } from '../../src/records-split.ts';
import { resetRegistryCaches } from '../../src/registry.ts';
import { DatabasesError, setCredential } from '../../src/registry-write.ts';
import { idAt } from '../dated/parts-support.ts';
import { psql } from '../dated/scratch.ts';
import { createScratch, dropScratch, SCRATCH_TIMEOUT_MS } from '../registry/scratch.ts';
import {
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
const PREFIX = 'erp_ts6a_ownerlists_';
const LOGS_STEP = '1150_logs_switch';
const SPLIT_STEP = '0250_records_split';
const NO_CREDENTIAL = 'it has no migrator credential in the registry';
const NOT_OPENED = 'its migrator credential does not open with DATABASE_SECRET_KEYS';
const RING = newRing();
const OTHER = newRing('k2');

/** The platform database, which is also `main`, and the database only the registry knows. */
let first = '';
let second = '';
/** Stands for the tenant databases of target `multi` where a step would change their flag. */
let spare = '';
let multi: MultiHold | undefined;
const owners = new Map<string, postgres.Sql>();
let logged: string[] = [];
let runs = 0;

const on = (name: string): postgres.Sql => {
  const sql = owners.get(name);
  if (!sql) throw new Error('the scratch databases are not ready');
  return sql;
};
const env = (more: Env = {}): Env =>
  migratorEnv(first, { DATABASE_SECRET_KEYS: RING.text, ...more });
/** A registered database whose credential opens and names no database that exists. */
const add = (id: string, state: 'preparing' | 'active' | 'draining' | 'disabled' | 'retired') =>
  register(on(first), id, { state, url: migratorUrlOf(`erp_ts6b_none_${id}`), keys: RING.keys });

/** An active tenant of the platform database `first`, placed in `databaseId`. */
async function tenant(databaseId: string): Promise<string> {
  const id = newId();
  // The placement trigger keeps the database only when it takes new tenants.
  await on(first).unsafe('update platform.databases set accepts_new = true where id = $1', [
    databaseId,
  ]);
  await on(first).unsafe(
    `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
     values ($1::uuid, 'Owner lists', $2, 'active', 'eu', $3, 'ts6b_owner_lists')`,
    [id, `o${id.replaceAll('-', '').slice(-14)}`, databaseId],
  );
  return id;
}

/** Inserts `count` audit rows of `at` as the migrator. */
async function plant(name: string, table: string, tenantId: string, at: Date, count: number) {
  await on(name).begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
    await tx.unsafe(
      `insert into tenant.${table} (tenant_id, id, at, action, object_kind, object_id)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text
         from generate_series(1, $3::int) g`,
      [tenantId, at.toISOString(), count],
    );
  });
}
const planted = (name: string, table: string, tenantId: string): number =>
  Number(
    psql(
      `select count(*) from tenant.${table}
        where tenant_id = '${tenantId}' and action = 'test.plant'`,
      name,
    ),
  );

const flagOf = (name: string): string =>
  psql(`select value from lifecycle.settings where key = 'logs'`, name);
/** Sets the flag as it was changed an hour ago, so nobody waits for it. */
const setFlag = (name: string, value: 'legacy' | 'v2'): string =>
  psql(
    `insert into lifecycle.settings (key, value, updated_at)
     values ('logs', '${value}', now() - interval '1 hour')
     on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at`,
    name,
  );
const defaultOf = (name: string): string =>
  psql(`select value from storage.defaults where key = 'records'`, name);
const setDefault = (name: string, value: 'legacy' | 'split'): string =>
  psql(
    `insert into storage.defaults (key, value) values ('records', '${value}')
     on conflict (key) do update set value = excluded.value`,
    name,
  );

/** The step of packages/db/online with this id, as `pnpm db:online` loads it. */
async function stepFile(id: string): Promise<OnlineStep> {
  const step = (await loadSteps()).find((s) => s.id === id);
  if (!step) throw new Error(`${id} is not in packages/db/online`);
  return step;
}
/** A bookkeeping schema of its own, in the platform database of the run. */
function schemaName(): string {
  runs += 1;
  return `meta_ts6b_${runs}`;
}
const stepRow = (schema: string, id: string): { status: string; state: unknown } =>
  JSON.parse(
    psql(
      `select jsonb_build_object('status', status, 'state', state)
         from ${schema}.online_steps where id = '${id}'`,
      first,
    ),
  );

/** A look that finds every file of a month: the runs of this file have none in a store. */
const ALL_FOUND: LookAtArchive = async () => null;

type Command = (
  argv: string[],
  io?: {
    out?: (line: string) => void;
    err?: (line: string) => void;
    look?: LookAtArchive | null;
  },
  env?: Env,
) => Promise<number>;
/** An owner command in this process; no line of it holds a secret. */
async function command(
  main: unknown,
  argv: string[] = [],
  vars: Env = env(),
  look: LookAtArchive | null = ALL_FOUND,
): Promise<{ code: number; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l), look };
  const code = await (main as Command)(argv, io, vars);
  expectClean([RING.text, OTHER.text], out, err, logged);
  return { code, out, err };
}

/** The error of a call that must fail; it holds no secret and no cause. */
async function failure(call: Promise<unknown>): Promise<Error> {
  const error = await call.then(
    () => new Error('it went through'),
    (e: unknown) => e as Error,
  );
  expectClean([RING.text, OTHER.text], error, error.stack, logged);
  expect(error.cause).toBeUndefined();
  return error;
}

const monthStart = (k: number): Date => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + k, 1));
};
const partOf = (k: number): string =>
  `tenant_time.audit_log_v2_y${monthStart(k).toISOString().slice(0, 7).replace('-', 'm')}`;
const hasPart = (name: string, k: number): boolean =>
  psql(`select to_regclass('${partOf(k)}') is not null`, name) === 't';
/** The archive run of month `k`, as the lifecycle tick leaves it once the files are written. */
const copied = (databaseId: string, k: number, expected: Record<string, number>) =>
  on(first).unsafe(
    `insert into platform.archive_runs
       (database_id, part, period_from, period_to, state, expected, copied_at)
     values ($1, $2, $3, $4, 'copied', $5::text::jsonb, now())`,
    [
      databaseId,
      partOf(k),
      monthStart(k).toISOString(),
      monthStart(k + 1).toISOString(),
      JSON.stringify(expected),
    ],
  );
async function stateOf(databaseId: string, k: number) {
  const [row] = await on(first).unsafe(
    `select state, lease_until is null as free, cursor from platform.archive_runs
      where database_id = $1 and part = $2`,
    [databaseId, partOf(k)],
  );
  return row;
}
/** The months from `k` on in the database, and rows of `tenantId` in that one. */
async function oldMonth(name: string, k: number, tenantId: string, count: number) {
  await maintainDatedPartsOn(on(name), { from: monthStart(k) });
  await plant(
    name,
    'audit_log_v2',
    tenantId,
    new Date(monthStart(k).getTime() + 9 * 86_400_000),
    count,
  );
}

beforeAll(async () => {
  first = await createScratch(PREFIX);
  second = await createScratch(PREFIX);
  spare = await createScratch(PREFIX);
  for (const name of [first, second, spare]) {
    owners.set(name, postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} }));
  }
  psql(`insert into platform.plans (key, name) values ('ts6b_owner_lists', 'Testing')`, first);
  // Copies of the template, which holds the id of `main`: as a release leaves it, `second` has its own.
  psql(`update hosting.settings set value = 'second' where key = 'database_id'`, second);
}, SCRATCH_TIMEOUT_MS);

beforeAll(async () => {
  multi = await holdMulti();
}, SCRATCH_TIMEOUT_MS);

afterAll(async () => {
  await multi?.release();
  for (const sql of owners.values()) await sql.end({ timeout: 5 });
  for (const name of [first, second, spare]) dropScratch(name);
}, SCRATCH_TIMEOUT_MS);

beforeEach(async () => {
  resetRegistryCaches();
  psql(
    `delete from platform.archive_runs; delete from platform.tenants;
     delete from platform.database_credentials; delete from platform.databases where id <> 'main'`,
    first,
  );
  await register(on(first), 'second', { url: migratorUrlOf(second), keys: RING.keys });
  for (const name of [first, second, spare]) {
    setFlag(name, 'v2');
    setDefault(name, 'split');
  }
  logged = [];
  for (const level of ['log', 'warn'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logged.push(args.join(' ')));
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('migratorDatabaseIds and ownerTargets', () => {
  it('lists the environment in its order, then the registry in use; a preparing one is left out, a disabled one with the log line', async () => {
    await add('a_draining', 'draining');
    await add('b_preparing', 'preparing');
    await add('c_disabled', 'disabled');
    await register(on(first), 'd_disabled', { state: 'disabled' });
    await add('e_retired', 'retired');
    const vars = env({ MIGRATOR_TENANT_DATABASE_URL_Z: migratorUrlOf('erp_ts6b_none_z') });
    expect(await migratorDatabaseIds(vars)).toEqual(['main', 'z', 'a_draining', 'second']);
    expect(logged).toEqual(['db.owner_step_skipped {"ids":["c_disabled","d_disabled"]}']);
    const targets = await ownerTargets(vars);
    expect(targets.map((t) => t.id)).toEqual(['main', 'z', 'a_draining', 'second']);
  });

  it('takes a database the environment names whatever the state of its row, as before', async () => {
    await add('named', 'preparing');
    await add('off', 'disabled');
    const vars = env({
      MIGRATOR_TENANT_DATABASE_URL_NAMED: migratorUrlOf('erp_ts6b_none_named'),
      MIGRATOR_TENANT_DATABASE_URL_OFF: migratorUrlOf('erp_ts6b_none_off'),
    });
    expect(await migratorDatabaseIds(vars)).toEqual(['main', 'named', 'off', 'second']);
    expect(logged).toEqual([]);
  });

  it('throws with the ids of those without a credential that opens, and no secret', async () => {
    await register(on(first), 'bare', { state: 'draining' });
    await register(on(first), 'foreign', { url: wrongUrlOf(second), keys: OTHER.keys });
    const error = await failure(migratorDatabaseIds(env()));
    expect(error).toBeInstanceOf(DatabasesError);
    expect(error.message).toBe(
      `nothing was started, because the migrator cannot reach every database: bare (${NO_CREDENTIAL}), foreign (${NOT_OPENED})`,
    );
    const keyless = await failure(migratorDatabaseIds(env({ DATABASE_SECRET_KEYS: undefined })));
    expect(keyless.message).toContain(`second (${NOT_OPENED})`);
  });
});

describe('the online steps', () => {
  it(
    'step file 1150 switches both databases, the one of the registry too',
    async () => {
      const [a, b] = [await tenant('main'), await tenant('second')];
      const at = new Date(Date.now() - 86_400_000);
      await plant(first, 'audit_log', a, at, 3);
      await plant(second, 'audit_log', b, at, 5);
      const schema = schemaName();
      const steps = [await stepFile(LOGS_STEP)];
      const run = () => runOnline({ env: env(), steps, schema, log: () => {} });
      expect(await run()).toEqual({ ran: [LOGS_STEP], skipped: [] });
      expect(stepRow(schema, LOGS_STEP)).toMatchObject({
        status: 'done',
        state: { flippedAt: { main: null, second: null }, tenants: 2, copied: 8, deleted: 8 },
      });
      expect([planted(first, 'audit_log', a), planted(first, 'audit_log_v2', a)]).toEqual([0, 3]);
      expect([planted(second, 'audit_log', b), planted(second, 'audit_log_v2', b)]).toEqual([0, 5]);
      expect(await run()).toEqual({ ran: [], skipped: [LOGS_STEP] });
    },
    RUN_MS,
  );

  it(
    'step file 0250 sets the default of both databases to split',
    async () => {
      for (const name of [first, second]) setDefault(name, 'legacy');
      await tenant('second');
      const schema = schemaName();
      const steps = [await stepFile(SPLIT_STEP)];
      await runOnline({ env: env(), steps, schema, log: () => {} });
      expect(stepRow(schema, SPLIT_STEP)).toMatchObject({
        status: 'done',
        state: { phases: { main: 'done', second: 'done' } },
      });
      expect([defaultOf(first), defaultOf(second)]).toEqual(['split', 'split']);
    },
    RUN_MS,
  );

  it.each([LOGS_STEP, SPLIT_STEP])(
    'a row without a credential stops step %s before it changes anything, and the step is not done',
    async (id) => {
      await register(on(first), 'bare');
      for (const name of [first, second]) {
        setFlag(name, 'legacy');
        setDefault(name, 'legacy');
      }
      const schema = schemaName();
      const steps = [await stepFile(id)];
      const error = await failure(runOnline({ env: env(), steps, schema, log: () => {} }));
      expect(error.message).toContain(`bare (${NO_CREDENTIAL})`);
      const row = stepRow(schema, id);
      expect(row.status).not.toBe('done');
      expect(row.state).toBeNull();
      expect([flagOf(first), flagOf(second)]).toEqual(['legacy', 'legacy']);
      expect([defaultOf(first), defaultOf(second)]).toEqual(['legacy', 'legacy']);
    },
    RUN_MS,
  );

  it(
    'a state saved by a stopped switch that did not know the second database continues, and that one starts from nothing',
    async () => {
      for (const name of [first, second]) setFlag(name, 'legacy');
      const [a, b] = [await tenant('main'), await tenant('second')];
      const at = new Date(Date.now() - 86_400_000);
      await plant(first, 'audit_log', a, at, 2);
      await plant(second, 'audit_log', b, at, 4);
      let now = Date.now();
      let state: Json | null = null;
      const waits: number[] = [];
      const options = (databases: string[], more: Partial<LogsSwitchOptions> = {}) => ({
        env: env(),
        databases,
        walk: async (fn: (id: string) => Promise<void>) => {
          for (const id of [a, b]) await fn(id);
        },
        databaseOf: async (id: string) => (id === a ? 'main' : 'second'),
        state,
        saveState: async (next: Json) => {
          state = next;
        },
        clock: () => now,
        wait: async (ms: number) => {
          waits.push(ms);
          now += ms;
        },
        waitMs: 1000,
        log: () => {},
        ...more,
      });
      // As before this step: `main` only, and the tenant of the other database stops the run.
      await expect(switchLogs(options(['main']))).rejects.toThrow('which this run does not reach');
      expect(state).toMatchObject({ flippedAt: { main: expect.any(String) }, copied: 2 });
      expect(Object.keys((state as unknown as { flippedAt: object }).flippedAt)).toEqual(['main']);
      expect(flagOf(second)).toBe('legacy');

      now += 60_000;
      const done = await switchLogs(options(await migratorDatabaseIds(env())));
      expect(done.flipped).toEqual(['second']);
      expect(waits).toEqual([1000, 1000]);
      expect(state).toMatchObject({ tenants: 2, copied: 6, deleted: 6 });
      expect([flagOf(first), flagOf(second)]).toEqual(['v2', 'v2']);
      expect([planted(first, 'audit_log_v2', a), planted(second, 'audit_log_v2', b)]).toEqual([
        2, 4,
      ]);
    },
    RUN_MS,
  );
});

describe('pnpm db:logs and pnpm db:storage', () => {
  it('status lists both databases; one without a URL never stops it and is shown only when a tenant names it', async () => {
    await tenant('main');
    const b = await tenant('second');
    await register(on(first), 'bare');
    await add('new', 'preparing');
    const list = [{ id: b, databaseId: 'second', status: 'active' }];
    expect((await recordStorageStatus(list, env())).map((d) => [d.databaseId, d.default])).toEqual([
      ['main', 'split'],
      ['second', 'split'],
    ]);
    const logs = await logsSwitchStatus(list, env());
    expect(logs.map((d) => [d.databaseId, d.reached, d.flag, d.quiet])).toEqual([
      ['main', true, 'v2', 0],
      ['second', true, 'v2', 1],
    ]);

    await tenant('bare');
    const storage = await command(storageCommand, ['status']);
    expect(storage.err).toEqual([]);
    expect(storage.code).toBe(0);
    expect(storage.out.filter((l) => l.startsWith('database '))).toEqual([
      'database main: default split',
      'database bare: not reached by this target, 1 tenant(s) not read',
      'database second: default split',
    ]);
    const shown = await command(logsCommand, ['status']);
    expect(shown.err).toEqual([]);
    expect(shown.code).toBe(0);
    expect(shown.out.map((l) => l.replace(/ since .*/, ''))).toEqual([
      'database main: logs v2',
      'database main: 0 tenant(s) shown, 1 with nothing to switch',
      'database bare: not reached by this target, 1 tenant(s) not read',
      'database second: logs v2',
      'database second: 0 tenant(s) shown, 1 with nothing to switch',
    ]);
  });

  it(
    'db:logs switch reaches the registry, and starts nothing while one of its databases has no URL',
    async () => {
      const b = await tenant('second');
      await plant(second, 'audit_log', b, new Date(Date.now() - 86_400_000), 3);
      await register(on(first), 'bare');
      const refused = await command(logsCommand, ['switch']);
      expect(refused).toMatchObject({ code: 1, out: [] });
      expect(refused.err).toEqual([
        `db:logs: nothing was started, because the migrator cannot reach every database: bare (${NO_CREDENTIAL})`,
      ]);
      expect(planted(second, 'audit_log', b)).toBe(3);

      psql(`delete from platform.databases where id = 'bare'`, first);
      const done = await command(logsCommand, ['switch']);
      expect(done.err).toEqual([]);
      expect(done.code).toBe(0);
      expect(done.out.at(-1)).toBe(
        'logs switch: no flag changed; waited 0 s; 1 tenant(s): copied 3, deleted 3, mismatched 0',
      );
      expect(planted(second, 'audit_log_v2', b)).toBe(3);
    },
    RUN_MS,
  );
});

describe('pnpm db:parts', () => {
  it(
    'does both databases; one without a credential that opens or that refuses the login is an error line and holds up no other',
    async () => {
      expect((await command(partsCommand)).code).toBe(0);
      expect(await command(partsCommand)).toEqual({
        code: 0,
        out: ['database main: nothing to do', 'database second: nothing to do'],
        err: [],
      });

      await register(on(first), 'bare');
      await register(on(first), 'foreign', { url: migratorUrlOf(second), keys: OTHER.keys });
      await register(on(first), 'locked', { url: wrongUrlOf(second), keys: RING.keys });
      await add('new', 'preparing');
      await add('off', 'disabled');
      expect(await command(partsCommand)).toEqual({
        code: 1,
        out: ['database main: nothing to do', 'database second: nothing to do'],
        err: [
          `db:parts: database bare: ${NO_CREDENTIAL}`,
          `db:parts: database foreign: ${NOT_OPENED}`,
          'db:parts: database locked: the owner run failed (28P01)',
        ],
      });
    },
    RUN_MS,
  );

  it(
    'still does the databases of the environment when the platform database cannot be read, and exits 1',
    async () => {
      const gone = `${first}_gone`;
      const vars = env({ MIGRATOR_PLATFORM_DATABASE_URL: migratorUrlOf(gone) });
      const { code, out, err } = await command(partsCommand, [], vars);
      expect(code).toBe(1);
      expect(out).toEqual(['database main: nothing to do']);
      const sentence =
        'the registry of the platform database cannot be read as the migrator (3D000)';
      expect(err).toEqual([`db:parts: ${sentence}`, `db:parts: archive runs: ${sentence}`]);
    },
    RUN_MS,
  );

  it(
    'drops the copied month of the registry database there, and leaves the same month of main alone',
    async () => {
      const [a, b] = [await tenant('main'), await tenant('second')];
      await oldMonth(first, -16, a, 2);
      await oldMonth(second, -16, b, 3);
      await copied('second', -16, { [b]: 3 });
      const { code, out, err } = await command(partsCommand);
      expect(err).toEqual([]);
      expect(code).toBe(0);
      expect(out.at(-1)).toBe(`database second: archive ${partOf(-16)}: dropped 3 rows`);
      expect(await stateOf('second', -16)).toMatchObject({ state: 'done' });
      expect(hasPart(second, -16)).toBe(false);
      expect(hasPart(first, -16)).toBe(true);
      expect(planted(first, 'audit_log_v2', a)).toBe(2);
    },
    RUN_MS,
  );

  it(
    'the copied run of a database whose credential does not open is an error line and stays copied, the other run is finished, exit 1',
    async () => {
      const b = await tenant('second');
      await oldMonth(second, -17, b, 4);
      await register(on(first), 'foreign', { url: migratorUrlOf(second), keys: OTHER.keys });
      await register(on(first), 'locked', { url: wrongUrlOf(second), keys: RING.keys });
      for (const id of ['foreign', 'locked', 'second']) await copied(id, -17, { [b]: 4 });
      // `databaseIds` restricts the runs as before.
      expect(await finishArchiveRuns({ env: env(), databaseIds: ['main'] })).toEqual([]);
      const { code, out, err } = await command(partsCommand);
      expect(code).toBe(1);
      expect(err.filter((l) => l.includes(': archive '))).toEqual([
        `db:parts: database foreign: archive ${partOf(-17)}: ${NOT_OPENED}`,
        `db:parts: database locked: archive ${partOf(-17)}: the run could not be finished (28P01)`,
      ]);
      expect(out.at(-1)).toBe(`database second: archive ${partOf(-17)}: dropped 4 rows`);
      expect(await stateOf('foreign', -17)).toEqual({ state: 'copied', free: true, cursor: {} });
      expect(await stateOf('locked', -17)).toMatchObject({ state: 'copied', free: true });
      expect(await stateOf('second', -17)).toMatchObject({ state: 'done' });
      expect(hasPart(second, -17)).toBe(false);
    },
    RUN_MS,
  );

  it(
    'an archive run does not end `done` in another database than its own, whose credential was replaced (F13)',
    async () => {
      const b = await tenant('second');
      await oldMonth(second, -19, b, 4);
      await copied('second', -19, { [b]: 4 });
      const run = () => finishArchiveRuns({ env: env(), look: ALL_FOUND });
      const about = { databaseId: 'second', part: partOf(-19) };
      const credential = (url: string) =>
        setCredential(on(first), { id: 'second', role: 'migrator' }, url, RING.keys);
      // The database is asked for the part before the mark `dropping` is written, so a run that never
      // reached it leaves none.
      const closed = new URL(migratorUrlOf(second));
      closed.hostname = '127.0.0.1';
      closed.port = '1';
      await credential(closed.toString());
      expect(await run()).toEqual([
        { ...about, outcome: 'error', message: 'the run could not be finished (ECONNREFUSED)' },
      ]);
      expect(await stateOf('second', -19)).toEqual({ state: 'copied', free: true, cursor: {} });

      // The mark as a run leaves it that ended between the drop and its note: with it a missing part
      // means `done`.
      await on(first).unsafe(`update platform.archive_runs set cursor = '{"dropping": true}'`);
      const marked = { state: 'copied', free: true, cursor: { dropping: true } };

      // A migrated database without the month: with the id of another one, then with none.
      expect(hasPart(spare, -19)).toBe(false);
      await credential(migratorUrlOf(spare));
      const wrong = (holds: string) => [
        { ...about, outcome: 'error', message: `the database its URL reaches holds ${holds}` },
      ];
      expect(await run()).toEqual(wrong('the id of another database'));
      expect(await stateOf('second', -19)).toEqual(marked);
      psql(`delete from hosting.settings where key = 'database_id'`, spare);
      try {
        const { code, err } = await command(partsCommand);
        expect(code).toBe(1);
        expect(err).toContain(
          `db:parts: database second: archive ${partOf(-19)}: the database its URL reaches holds no id of its own`,
        );
        expect(await stateOf('second', -19)).toEqual(marked);
      } finally {
        psql(`insert into hosting.settings (key, value) values ('database_id', 'main')`, spare);
      }
      expect(hasPart(second, -19)).toBe(true);
      expect(planted(second, 'audit_log_v2', b)).toBe(4);

      // With its own database again the month is dropped, once.
      await credential(migratorUrlOf(second));
      expect(await run()).toEqual([{ ...about, outcome: 'dropped', rows: 4 }]);
      expect(await stateOf('second', -19)).toMatchObject({ state: 'done' });
      expect(hasPart(second, -19)).toBe(false);
    },
    RUN_MS,
  );

  it(
    'looks for the files of the registry database before its month goes, and keeps it when one is missing or nobody can look',
    async () => {
      const b = await tenant('second');
      await oldMonth(second, -20, b, 2);
      await copied('second', -20, { [b]: 2 });
      const line = `db:parts: database second: archive ${partOf(-20)}:`;
      const blind = await command(partsCommand, [], env(), null);
      expect(blind.code).toBe(1);
      expect(blind.err).toEqual([
        `${line} not dropped: no ops store here to look for its files in (set OPS_S3_BUCKET)`,
      ]);
      expect(await stateOf('second', -20)).toEqual({ state: 'copied', free: true, cursor: {} });
      const asked: unknown[] = [];
      const lost = await command(partsCommand, [], env(), async (month) => {
        asked.push(month.expected);
        return { code: 'archive_file_missing', detail: 'the file x' };
      });
      expect(lost.code).toBe(1);
      expect(lost.err).toEqual([`${line} refused archive_file_missing (the file x)`]);
      expect(asked).toEqual([{ [b]: 2 }]);
      expect(await stateOf('second', -20)).toMatchObject({ state: 'failed', free: true });
      expect(hasPart(second, -20)).toBe(true);
      expect(planted(second, 'audit_log_v2', b)).toBe(2);
    },
    RUN_MS,
  );

  it(
    'names the copied month of a database that went out of use, and leaves it (T11F merged with TS6BS09)',
    async () => {
      await add('off', 'disabled');
      await copied('off', -18, {});
      expect(await command(partsCommand)).toEqual({
        code: 0,
        out: [
          'database main: nothing to do',
          'database second: nothing to do',
          `database off: archive ${partOf(-18)}: stays copied, not dropped: no migrator URL of this database here`,
        ],
        err: [],
      });
      expect(await stateOf('off', -18)).toEqual({ state: 'copied', free: true, cursor: {} });
    },
    RUN_MS,
  );
});

describe('with --target multi, the key only in the variables of the caller', () => {
  const vars: Env = { DATABASE_SECRET_KEYS: RING.text };
  const hold = (): MultiHold => {
    if (!multi) throw new Error('target multi is not held');
    return multi;
  };

  it(
    'step file 1150 reaches the database of the registry',
    async () => {
      const { sql, id } = hold();
      await register(sql, id, { url: migratorUrlOf(second), keys: RING.keys });
      const file = await stepFile(LOGS_STEP);
      const saved: Json[] = [];
      // The two databases of the target are shared and may still say `legacy`, so their URLs name a
      // database of this file and no tenant is walked; the registry and the key are the run's own.
      const step: OnlineStep = {
        id: `9999_${id}`,
        run: (ctx) =>
          file.run({
            ...ctx,
            env: {
              ...ctx.env,
              MIGRATOR_TENANT_DATABASE_URL: migratorUrlOf(spare),
              MIGRATOR_TENANT_DATABASE_URL_B: migratorUrlOf(spare),
            },
            forEachTenant: async () => {},
            saveState: async (state) => void saved.push(state),
          }),
      };
      const schema = `meta_${id}`;
      try {
        await runOnline({ target: 'multi', env: vars, steps: [step], schema, log: () => {} });
      } finally {
        await sql.unsafe(`drop schema if exists ${schema} cascade`);
      }
      expect(saved.at(-1)).toMatchObject({ flippedAt: { b: null, main: null, [id]: null } });
    },
    RUN_MS,
  );

  it(
    'pnpm db:parts does the database of the registry, and says so when the key is missing',
    async () => {
      const { sql, id } = hold();
      await sql.unsafe('delete from platform.database_credentials where database_id = $1', [id]);
      await sql.unsafe('delete from platform.databases where id = $1', [id]);
      await register(sql, id, { url: migratorUrlOf(second), keys: RING.keys });
      const done = await command(partsCommand, ['--target', 'multi'], vars);
      expect(done.err).toEqual([]);
      expect(done.code).toBe(0);
      const ids = new Set(done.out.map((l) => /^database (\S+):/.exec(l)?.[1]));
      expect(ids).toEqual(new Set(['main', 'b', id]));
      const keyless = await command(partsCommand, ['--target', 'multi'], {});
      expect(keyless.code).toBe(1);
      expect(keyless.err).toEqual([`db:parts: database ${id}: ${NOT_OPENED}`]);
    },
    RUN_MS,
  );
});
