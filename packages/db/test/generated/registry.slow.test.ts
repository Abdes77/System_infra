// The generated-migrations phase and `pnpm db:typemoves status` on the databases that only the
// registry knows (TS6BS09b; docs/design/part-33.md 2.2). A slow test (ERP_SLOW_TESTS=1): the
// platform database, which is also the tenant database `main`, and the database `far`, known only by
// its sealed migrator credential, are the file's own, so generated tables may stand in both and go
// with them. The case with `--target multi` keeps its rows in the platform database of that target
// under its lock (`holdMulti`); the table it makes stands in `far`.
import postgres from 'postgres';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { main as typemoves } from '../../../../tools/db/typemoves.mjs';
import type { DatabaseState } from '../../src/contract.ts';
import type { Env } from '../../src/env.ts';
import {
  type ApplyGeneratedOptions,
  type ApplyGeneratedResult,
  applyGeneratedMigrations,
} from '../../src/generated/apply.ts';
import { generatedTableName, type TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import {
  type GeneratedMode,
  type MigrateOptions,
  type MigrateResult,
  migrate,
  migrateExitCode,
} from '../../src/migrate.ts';
import { DatabasesError, setCredential } from '../../src/registry-write.ts';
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
} from '../migrate/databases.ts';
import {
  createScratch,
  dropScratch,
  platformUrlFor,
  SCRATCH_TIMEOUT_MS,
  superuserSql,
} from '../registry/scratch.ts';

const RUN_MS = 120_000;
const RING = newRing();
const OTHER = newRing('k2');
const NO_CREDENTIAL = 'it has no migrator credential in the registry';
const NOT_OPENED = 'its migrator credential does not open with DATABASE_SECRET_KEYS';
const NOT_REACHED = 'database_not_reached';

let first = '';
let far = '';
/** A database without a migration. */
let blank = '';
const created: string[] = [];
const owners = new Map<string, postgres.Sql>();
let multi: MultiHold | undefined;

const on = (name: string): postgres.Sql => {
  const sql = owners.get(name);
  if (!sql) throw new Error('the scratch databases are not ready');
  return sql;
};
const env = (more: Env = {}): Env =>
  migratorEnv(first, { DATABASE_SECRET_KEYS: RING.text, ...more });

/**
 * An active tenant in `databaseId`, which takes new tenants for that one transaction only. The
 * trigger `tenants_place` puts it there only when `region` is that of the database.
 */
async function tenant(databaseId: string, platform = on(first), region = 'eu'): Promise<string> {
  const id = newId();
  await platform.begin(async (tx) => {
    await tx.unsafe(
      `insert into platform.plans (key, name) values ('testing', 'Testing') on conflict do nothing`,
    );
    const [was] = await tx.unsafe('select accepts_new from platform.databases where id = $1', [
      databaseId,
    ]);
    const accept = (yes: boolean) =>
      tx.unsafe('update platform.databases set accepts_new = $2 where id = $1', [databaseId, yes]);
    await accept(true);
    const [row] = await tx.unsafe(
      `insert into platform.tenants (id, name, subdomain, status, region, database_id, plan_key)
       values ($1::uuid, 'Registry moves', $2, 'active', $4, $3, 'testing')
       returning database_id`,
      [id, `r${id.replaceAll('-', '').slice(-14)}`, databaseId, region],
    );
    expect(row?.database_id).toBe(databaseId);
    await accept(was?.accepts_new === true);
  });
  return id;
}

interface Move {
  tenantId: string;
  typeId: string;
  /** The table the plan asks for, and the ledger row of its `create`. */
  table: string;
  created: string;
  /** As a failed item names it. */
  item: string;
}

/** A pending move of a new tenant of `databaseId`; its placement stands in the database `name`. */
async function move(
  databaseId: string,
  name?: string,
  platform = on(first),
  region = 'eu',
): Promise<Move> {
  const tenantId = await tenant(databaseId, platform, region);
  const plan: TypeTablePlan = {
    v: 1,
    typeId: newId(),
    columns: [{ fieldId: newId(), kind: 'numeric', text: false, indexed: true }],
  };
  if (name !== undefined) {
    await on(name).begin(async (tx) => {
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      await tx.unsafe(
        `insert into tenant.record_type_placements
           (tenant_id, type_id, state, plan, flagged_at, planned_at)
         values ($1, $2, 'planned', $3::text::jsonb, now(), now())`,
        [tenantId, plan.typeId, JSON.stringify(plan)],
      );
      await tx.unsafe(
        `insert into tenant.record_type_columns
           (tenant_id, type_id, field_id, kind, text_class, state, index_state)
         values ($1, $2, $3, 'numeric', false, 'requested', 'requested')`,
        [tenantId, plan.typeId, plan.columns[0]?.fieldId ?? ''],
      );
    });
  }
  await platform.unsafe(
    `insert into platform.record_type_moves (tenant_id, type_id, state, ddl_pending)
     values ($1, $2, 'planned', true)`,
    [tenantId, plan.typeId],
  );
  const table = generatedTableName(tenantId, plan.typeId);
  const item = `${tenantId}/${plan.typeId}`;
  return { tenantId, typeId: plan.typeId, table, created: `g_${table}_create_1`, item };
}

async function platformRow({ tenantId, typeId }: Move, platform = on(first)) {
  const [row] = await platform.unsafe(
    `select ddl_pending as pending, state from platform.record_type_moves
      where tenant_id = $1 and type_id = $2`,
    [tenantId, typeId],
  );
  return row;
}
const PENDING = { pending: true, state: 'planned' };
const MADE = { pending: false, state: 'created' };

const hasTable = async (name: string, { table }: Move): Promise<boolean> => {
  const [row] = await on(name).unsafe(`select to_regclass($1) is not null as there`, [
    `tenant.${table}`,
  ]);
  return row?.there === true;
};
const ledger = async (name: string, { tenantId }: Move): Promise<string[]> => {
  const rows = await on(name).unsafe(
    'select name from meta.generated_migrations where tenant_id = $1 order by name',
    [tenantId],
  );
  return rows.map((r) => String(r.name));
};
/** The move's table stands in `far` with its ledger row, and nothing of it in `main`. */
async function expectMadeInFar(m: Move, platform = on(first)): Promise<void> {
  expect(await hasTable(far, m)).toBe(true);
  expect(await ledger(far, m)).toEqual([m.created]);
  expect(await platformRow(m, platform)).toEqual(MADE);
  expect(await hasTable(first, m)).toBe(false);
  expect(await ledger(first, m)).toEqual([]);
}

/** Names of databases, URLs, passwords, keys: none of them is in what a run says. */
function expectSilent(...values: unknown[]): void {
  expectClean([RING.text, OTHER.text], ...values);
  expect(JSON.stringify(values)).not.toMatch(/erp_ts6[ab]_|127\.0\.0\.1|localhost/);
}

async function phase(
  options: ApplyGeneratedOptions = {},
): Promise<{ result: ApplyGeneratedResult; lines: string[] }> {
  const lines: string[] = [];
  const result = await applyGeneratedMigrations({
    env: env(),
    retryPauseMs: 50,
    log: (l) => lines.push(l),
    ...options,
  });
  expectSilent(lines, result);
  return { result, lines };
}

async function command(
  generated: GeneratedMode,
  options: MigrateOptions = {},
): Promise<{ result: MigrateResult; code: 0 | 1; lines: string[] }> {
  const lines: string[] = [];
  const result = await migrate({
    env: env(),
    retryPauseMs: 50,
    log: (l) => lines.push(l),
    generated,
    ...options,
  });
  expectSilent(lines, result);
  return { result, code: migrateExitCode(generated, result), lines };
}

/** The refusal of a run, with the lines before it: a fixed sentence without a cause. */
async function refusal(
  run: (log: (line: string) => void) => Promise<unknown>,
): Promise<{ message: string; lines: string[] }> {
  const lines: string[] = [];
  const error = await run((l) => lines.push(l)).then(
    () => new Error('it went through'),
    (e: unknown) => e as Error,
  );
  expect(error).toBeInstanceOf(DatabasesError);
  expect(error.cause).toBeUndefined();
  expectSilent(lines, error.message, String(error.stack).split('\n')[0]);
  expectClean([RING.text, OTHER.text], error, error.stack);
  return { message: error.message, lines };
}

async function status(argv: string[] = [], vars = env()): Promise<string[]> {
  const out: string[] = [];
  const err: string[] = [];
  const io = { out: (l: string) => out.push(l), err: (l: string) => err.push(l) };
  expect(await typemoves(['status', ...argv], io, vars)).toBe(0);
  expect(err).toEqual([]);
  expectSilent(out);
  return out;
}

const add = (id: string, options: { region?: string; state?: DatabaseState; url?: string } = {}) =>
  register(on(first), id, { ...options, keys: RING.keys });
const setState = (id: string, state: DatabaseState) =>
  on(first).unsafe('update platform.databases set state = $2 where id = $1', [id, state]);

beforeAll(async () => {
  dropStale();
  first = await createScratch('erp_ts6a_genmoves_');
  far = createEmpty();
  blank = createEmpty();
  created.push(far, blank);
  for (const name of [first, far, blank]) {
    owners.set(name, postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} }));
  }
  await add('far', { url: migratorUrlOf(far) });
  const { failed } = await migrate({ env: env(), all: true, generated: 'skip', log: () => {} });
  expect(failed).toEqual([]);
}, 300_000);

beforeAll(async () => {
  multi = await holdMulti();
}, SCRATCH_TIMEOUT_MS);

afterEach(async () => {
  // Without their tenants the generated tables of a case would be lines of the next one.
  for (const name of [first, far]) {
    const tables = await on(name).unsafe(
      `select tablename from pg_tables where schemaname = 'tenant' and tablename ~ '^rt_m_[0-9a-f]{40}$'`,
    );
    for (const { tablename } of tables) await on(name).unsafe(`drop table tenant.${tablename}`);
  }
  const sql = on(first);
  await sql.unsafe('delete from platform.tenants');
  for (const [table, id] of [
    ['database_credentials', 'database_id'],
    ['database_versions', 'database_id'],
    ['databases', 'id'],
  ]) {
    await sql.unsafe(`delete from platform.${table} where ${id} not in ('main', 'far')`);
  }
});

afterAll(async () => {
  await multi?.release();
  for (const sql of owners.values()) await sql.end({ timeout: 5 });
  dropScratch(first);
  dropAll(created);
}, SCRATCH_TIMEOUT_MS);

describe('the generated-migrations phase on a database only the registry knows', () => {
  it(
    'makes the table there, records it there, clears the platform row, and makes nothing in main',
    async () => {
      const there = await move('far', far);
      const here = await move('main', first);
      const { result, lines } = await phase();
      // The databases of the environment first.
      expect(result).toEqual({ applied: [here.created, there.created], failed: [] });
      expect(lines).toEqual([
        `migrate: generated applied ${here.created}`,
        `migrate: generated applied ${there.created}`,
        'migrate: generated ok, 2 applied, 0 failed',
      ]);
      await expectMadeInFar(there);
      expect(await hasTable(first, here)).toBe(true);
      expect(await hasTable(far, here)).toBe(false);
      expect((await phase()).result).toEqual({ applied: [], failed: [] });
    },
    RUN_MS,
  );

  it(
    'makes the move of a tenant of region na there, and fails it without the credential of its database (TS7B-F3)',
    async () => {
      // A database of its own: a row keeps its region (3111), and `far` holds its own id.
      const west = createEmpty();
      created.push(west);
      owners.set(west, postgres(migratorUrlOf(west), { max: 1, onnotice: () => {} }));
      await add('west', { region: 'na', url: migratorUrlOf(west) });
      const { failed } = await migrate({
        env: env(),
        databaseId: 'west',
        generated: 'skip',
        log: () => {},
      });
      expect(failed).toEqual([]);

      const there = await move('west', west, on(first), 'na');
      const [placed] = await on(first).unsafe(
        'select region, database_id from platform.tenants where id = $1',
        [there.tenantId],
      );
      expect(placed).toEqual({ region: 'na', database_id: 'west' });

      // The hourly command without the database's credential: red, and it says why.
      await on(first).unsafe(
        `delete from platform.database_credentials where database_id = 'west'`,
      );
      const without = await command('only');
      expect(without.result.generated).toEqual({
        applied: [],
        failed: [{ name: there.item, error: NOT_REACHED }],
      });
      expect(without.code).toBe(1);
      expect(without.lines).toContain(
        `migrate: generated ${there.item} failed: ${NOT_REACHED}: database west: ${NO_CREDENTIAL}`,
      );
      expect(await platformRow(there)).toEqual(PENDING);
      expect(await hasTable(west, there)).toBe(false);

      const credential = { id: 'west', role: 'migrator' };
      await setCredential(on(first), credential, migratorUrlOf(west), RING.keys);
      const { result, code } = await command('only');
      expect(result.generated).toEqual({ applied: [there.created], failed: [] });
      expect(code).toBe(0);
      expect(await hasTable(west, there)).toBe(true);
      expect(await ledger(west, there)).toEqual([there.created]);
      expect(await platformRow(there)).toEqual(MADE);
      for (const other of [first, far]) {
        expect(await hasTable(other, there)).toBe(false);
        expect(await ledger(other, there)).toEqual([]);
      }
    },
    RUN_MS,
  );

  it(
    'runs there with --generated, after the files of the plain command and after --all',
    async () => {
      for (const [mode, options] of [
        ['only', {}],
        ['also', {}],
        ['also', { all: true }],
      ] as const) {
        const there = await move('far', far);
        const { result, code } = await command(mode, options);
        expect(result.generated).toEqual({ applied: [there.created], failed: [] });
        expect(result.failed).toEqual([]);
        expect(code).toBe(0);
        await expectMadeInFar(there);
      }
    },
    RUN_MS,
  );

  it(
    'with a target takes the keys from the environment of the caller',
    async () => {
      const { sql: platform, id } = multi as MultiHold;
      await register(platform, id, { url: migratorUrlOf(far), keys: RING.keys });
      const setId = (value: string) =>
        on(far).unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [value]);
      const there = await move(id, far, platform);
      const tenantIds = [there.tenantId];
      await setId(id);
      try {
        const keyless = await phase({ target: 'multi', env: {}, tenantIds });
        expect(keyless.result).toEqual({
          applied: [],
          failed: [{ name: there.item, error: NOT_REACHED }],
        });
        expect(keyless.lines).toContain(
          `migrate: generated ${there.item} failed: ${NOT_REACHED}: database ${id}: ${NOT_OPENED}`,
        );
        expect(await platformRow(there, platform)).toEqual(PENDING);

        const vars = { DATABASE_SECRET_KEYS: RING.text };
        const { result } = await phase({ target: 'multi', env: vars, tenantIds });
        expect(result).toEqual({ applied: [there.created], failed: [] });
        await expectMadeInFar(there, platform);
        // `pnpm db:typemoves status` takes them the same way.
        const lines = await status(['--target', 'multi'], vars);
        expect(lines.find((l) => l.startsWith(`database ${id}: `))).toMatch(
          / generated table\(s\)/,
        );
      } finally {
        await setId('far');
        await platform.unsafe('delete from platform.tenants where id = $1', [there.tenantId]);
      }
    },
    RUN_MS,
  );

  it(
    'adds a column the records table gained to the generated table there',
    async () => {
      const there = await move('far', far);
      expect((await phase()).result.failed).toEqual([]);
      await on(far).unsafe('alter table tenant.records_v2 add column probe_ts6b integer default 7');
      const { result } = await phase();
      const parity = `g_${there.table}_parity_`;
      expect(result.failed).toEqual([]);
      expect(result.applied).toEqual([expect.stringContaining(parity)]);
      const [column] = await on(far).unsafe(
        `select format_type(atttypid, atttypmod) as type from pg_attribute
          where attrelid = $1::regclass and attname = 'probe_ts6b'`,
        [`tenant.${there.table}`],
      );
      expect(column).toEqual({ type: 'integer' });
      expect(await ledger(far, there)).toEqual([there.created, ...result.applied]);
    },
    RUN_MS,
  );
});

describe('the vacuum in a database only the registry knows', () => {
  it(
    'vacuums the table of a type that is past its check there, and not while the database holds another id',
    async () => {
      const there = await move('far', far);
      await phase();
      await on(far).begin(async (tx) => {
        await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [there.tenantId]);
        // As the jobs leave it while the check waits for the vacuum, without the whole way there.
        await tx.unsafe(
          `update tenant.record_type_placements
              set state = 'copying', copy_started_at = now(),
                  progress = jsonb_build_object('vacuumAskedAt', now()::text)
            where type_id = $1`,
          [there.typeId],
        );
      });
      const analyzed = async (): Promise<boolean> => {
        const [row] = await on(far).unsafe(
          `select last_analyze is not null as done from pg_stat_all_tables where relid = $1::regclass`,
          [`tenant.${there.table}`],
        );
        return row?.done === true;
      };
      const setId = (value: string) =>
        on(far).unsafe(`update hosting.settings set value = $1 where key = 'database_id'`, [value]);
      await setId('another');
      try {
        const refused = await phase();
        expect(refused.result).toEqual({
          applied: [],
          failed: [{ name: 'far', error: NOT_REACHED }],
        });
        expect(await analyzed()).toBe(false);
      } finally {
        await setId('far');
      }
      const { result, lines } = await phase();
      expect(result).toEqual({ applied: [], failed: [] });
      expect(lines).toContain(`migrate: generated vacuumed ${there.table}`);
      expect(await analyzed()).toBe(true);
    },
    RUN_MS,
  );
});

describe('a database that is not reached', () => {
  it(
    'fails the moves without a credential and with one that does not open; main goes on',
    async () => {
      await add('bare');
      await register(on(first), 'foreign', { url: migratorUrlOf(far), keys: OTHER.keys });
      const bare = await move('bare');
      const foreign = await move('foreign');
      const here = await move('main', first);
      const { result, lines } = await phase();
      const failed = [
        { name: bare.item, error: NOT_REACHED },
        { name: foreign.item, error: NOT_REACHED },
      ];
      expect(result).toEqual({ applied: [here.created], failed });
      expect(lines).toEqual([
        `migrate: generated ${bare.item} failed: ${NOT_REACHED}: database bare: ${NO_CREDENTIAL}`,
        `migrate: generated ${foreign.item} failed: ${NOT_REACHED}: database foreign: ${NOT_OPENED}`,
        `migrate: generated applied ${here.created}`,
        'migrate: generated ok, 1 applied, 2 failed',
      ]);
      expect(await platformRow(here)).toEqual(MADE);

      // The hourly job is red until they are made; a release is not held back.
      const only = await command('only');
      expect(only.result.generated).toEqual({ applied: [], failed });
      expect(only.code).toBe(1);
      const also = await command('also');
      expect(also.result.generated).toEqual({ applied: [], failed });
      expect(also.code).toBe(0);
      for (const m of [bare, foreign]) expect(await platformRow(m)).toEqual(PENDING);
    },
    RUN_MS,
  );

  it(
    'fails with its id when no pending row names it; with tenantIds only the homes count',
    async () => {
      await add('bare');
      const { result, lines } = await phase();
      expect(result).toEqual({ applied: [], failed: [{ name: 'bare', error: NOT_REACHED }] });
      expect(lines[0]).toBe(
        `migrate: generated bare failed: ${NOT_REACHED}: database bare: ${NO_CREDENTIAL}`,
      );
      const here = await tenant('main');
      expect((await phase({ tenantIds: [here] })).result).toEqual({ applied: [], failed: [] });
      const there = await tenant('bare');
      expect((await phase({ tenantIds: [there] })).result.failed).toEqual([
        { name: 'bare', error: NOT_REACHED },
      ]);
    },
    RUN_MS,
  );

  it(
    'leaves a preparing one out; a move of a tenant in one fails',
    async () => {
      const nowhere = migratorUrlOf('erp_ts6b_none');
      await add('coming', { state: 'preparing', url: nowhere });
      await add('unmade', { state: 'preparing' });
      expect((await phase()).result).toEqual({ applied: [], failed: [] });
      await add('off', { url: nowhere });
      const there = await move('off');
      // A trigger refuses all three states while a tenant lives there: a row set before it did.
      await on(first).begin(async (tx) => {
        await tx.unsafe('alter table platform.databases disable trigger databases_state_guard');
        await tx.unsafe(`update platform.databases set state = 'preparing' where id = 'off'`);
        await tx.unsafe('alter table platform.databases enable trigger databases_state_guard');
      });
      const { result, lines } = await phase();
      expect(result).toEqual({ applied: [], failed: [{ name: there.item, error: NOT_REACHED }] });
      expect(lines[0]).toBe(
        `migrate: generated ${there.item} failed: ${NOT_REACHED}: database off: it is no database of this run`,
      );
      expect(await platformRow(there)).toEqual(PENDING);
    },
    RUN_MS,
  );

  it(
    'makes nothing in a database that holds another id or none, and leaves the row pending',
    async () => {
      // Without the comparison the phase would find no placement there and clear the row.
      await add('stray', { url: migratorUrlOf(first) });
      const stray = await move('stray');
      const there = await move('far', far);
      const here = await move('main', first);
      const own = `from hosting.settings where key = 'database_id'`;
      const [was] = await on(far).unsafe(`select value ${own}`);
      await on(far).unsafe(`delete ${own}`);
      try {
        const { result, lines } = await phase();
        expect(result).toEqual({
          applied: [here.created],
          failed: [
            { name: there.item, error: NOT_REACHED },
            { name: stray.item, error: NOT_REACHED },
          ],
        });
        const reason = 'the database its URL reaches holds';
        expect(lines).toContain(
          `migrate: generated ${there.item} failed: ${NOT_REACHED}: database far: ${reason} no id of its own`,
        );
        expect(lines).toContain(
          `migrate: generated ${stray.item} failed: ${NOT_REACHED}: database stray: ${reason} the id of another database`,
        );
        for (const m of [stray, there]) expect(await platformRow(m)).toEqual(PENDING);
        expect(await hasTable(first, stray)).toBe(false);
        expect(await hasTable(far, there)).toBe(false);
      } finally {
        await on(far).unsafe(
          `insert into hosting.settings (key, value) values ('database_id', $1)`,
          [String(was?.value)],
        );
      }
    },
    RUN_MS,
  );

  it(
    'fails the move in a database without the migrations, which it leaves as it is',
    async () => {
      await add('empty', { url: migratorUrlOf(blank) });
      // No move and no table there: nothing was missed.
      expect((await phase()).result).toEqual({ applied: [], failed: [] });
      const there = await move('empty');
      const { result, lines } = await phase();
      expect(result).toEqual({ applied: [], failed: [{ name: there.item, error: NOT_REACHED }] });
      expect(lines[0]).toBe(
        `migrate: generated ${there.item} failed: ${NOT_REACHED}: database empty: it has no placements table`,
      );
      expect(await platformRow(there)).toEqual(PENDING);
      // A move that was made: its table was not compared, so a credential that names an empty
      // database is an item too, with the id.
      await on(first).unsafe(
        `update platform.record_type_moves set ddl_pending = false, state = 'created'
          where tenant_id = $1`,
        [there.tenantId],
      );
      expect((await phase()).result).toEqual({
        applied: [],
        failed: [{ name: 'empty', error: NOT_REACHED }],
      });
      const [row] = await on(blank).unsafe(`select to_regnamespace('meta') is null as untouched`);
      expect(row?.untouched).toBe(true);
    },
    RUN_MS,
  );

  /** A database of its own after `lost_…` and `odd` in the order, with a pending move in it. */
  async function later(): Promise<{ name: string; there: Move }> {
    const name = createEmpty();
    created.push(name);
    owners.set(name, postgres(migratorUrlOf(name), { max: 1, onnotice: () => {} }));
    await add('zz_later', { url: migratorUrlOf(name) });
    const options = { env: env(), databaseId: 'zz_later', log: () => {} };
    expect((await migrate(options)).failed).toEqual([]);
    return { name, there: await move('zz_later', name) };
  }

  it(
    'fails the moves of one that refuses the connection, and makes those of main and of the databases after it (F10)',
    async () => {
      const closed = platformUrlFor('migrator', far);
      closed.hostname = '127.0.0.1';
      closed.port = '1';
      const nowhere = platformUrlFor('migrator', far);
      nowhere.hostname = 'db.example.invalid';
      const { name, there: waiting } = await later();
      let behind: Move | undefined = waiting;
      for (const [n, [url, code]] of [
        [wrongUrlOf(far), '28P01'],
        [closed.toString(), 'ECONNREFUSED'],
        [migratorUrlOf('erp_ts6b_none'), '3D000'],
        [nowhere.toString(), 'ENOTFOUND|EAI_AGAIN'],
      ].entries()) {
        const id = `lost_${n}`;
        await register(on(first), id, { url, keys: RING.keys });
        const there = await move(id);
        const line = new RegExp(
          `^migrate: generated ${there.item} failed: ${NOT_REACHED}: database ${id}: ` +
            `it could not be opened as the migrator \\((${code})\\)$`,
        );
        // The hourly job is red; a plain run, whose files are in, is not held back.
        for (const [mode, exit] of [
          ['only', 1],
          ['also', 0],
        ] as const) {
          const here = await move('main', first);
          behind ??= await move('zz_later', name);
          const ran = await command(mode);
          expect(ran.result.generated).toEqual({
            applied: [here.created, behind.created],
            failed: [{ name: there.item, error: NOT_REACHED }],
          });
          expect(ran.code).toBe(exit);
          expect(ran.lines.filter((l) => line.test(l))).toHaveLength(1);
          expect(await platformRow(here)).toEqual(MADE);
          expect(await platformRow(behind)).toEqual(MADE);
          expect(await hasTable(name, behind)).toBe(true);
          expect(await platformRow(there)).toEqual(PENDING);
          behind = undefined;
        }
        await on(first).unsafe('delete from platform.tenants where database_id = $1', [id]);
        await setState(id, 'retired');
      }
    },
    RUN_MS,
  );

  it(
    'ends the run, as before, when a database of the environment refuses the connection',
    async () => {
      const there = await move('far', far);
      const lines: string[] = [];
      const vars = env({ MIGRATOR_TENANT_DATABASE_URL_FAR: wrongUrlOf(far) });
      const run = applyGeneratedMigrations({ env: vars, log: (l) => lines.push(l) });
      await expect(run).rejects.toMatchObject({ code: '28P01' });
      expect(lines.join('\n')).not.toContain(NOT_REACHED);
      expect(await platformRow(there)).toEqual(PENDING);
    },
    RUN_MS,
  );

  it(
    'fails the moves of one whose stored URL is pooled or none, and makes those of main and of the databases after it',
    async () => {
      const pooled = new URL(migratorUrlOf('erp_x'));
      pooled.hostname = 'db-pooler.example.invalid';
      const { name, there } = await later();
      await add('odd', { url: pooled.toString() });
      await add('odd_too', { url: 'no url at all' });
      const odd = await move('odd');
      const here = await move('main', first);
      const { result, lines } = await phase();
      const failed = [
        { name: odd.item, error: NOT_REACHED },
        { name: 'odd_too', error: NOT_REACHED },
      ];
      expect(result).toEqual({ applied: [here.created, there.created], failed });
      const why = 'its migrator URL is not a direct database URL';
      expect(lines).toContain(
        `migrate: generated ${odd.item} failed: ${NOT_REACHED}: database odd: ${why}`,
      );
      expect(lines).toContain(
        `migrate: generated odd_too failed: ${NOT_REACHED}: database odd_too: ${why}`,
      );
      expect(await platformRow(here)).toEqual(MADE);
      expect(await platformRow(there)).toEqual(MADE);
      expect(await hasTable(name, there)).toBe(true);
      expect(await platformRow(odd)).toEqual(PENDING);
      const only = await command('only');
      expect(only.result.generated).toEqual({ applied: [], failed });
      expect(only.code).toBe(1);
    },
    RUN_MS,
  );

  it(
    'still ends when the connection is lost after the lock was taken, with the id and a code',
    async () => {
      const { there: behind } = await later();
      const moves = [await move('far', far), await move('far', far)];
      const { message, lines } = await refusal((log) =>
        applyGeneratedMigrations({
          env: env(),
          log: (l) => {
            log(l);
            // After the first of the two: the backend that holds the lock is ended.
            if (l.startsWith('migrate: generated applied ')) {
              superuserSql(
                `select pg_terminate_backend(l.pid)
                   from pg_locks l join pg_database d on d.oid = l.database
                  where l.locktype = 'advisory' and l.granted and d.datname = '${far}'`,
              );
            }
          },
        }),
      );
      expect(message).toMatch(/^the generated migrations stopped at database far \([A-Z0-9_]+\)$/);
      expect(lines.filter((l) => l.includes(' applied g_'))).toHaveLength(1);
      expect(lines.join('\n')).not.toContain(NOT_REACHED);
      const states = await Promise.all(moves.map((m) => platformRow(m)));
      expect(states).toContainEqual(PENDING);
      expect(await platformRow(behind)).toEqual(PENDING);
    },
    RUN_MS,
  );
});

describe('pnpm db:typemoves status', () => {
  it(
    'has a line per database, also those of the registry, and says which it could not read',
    async () => {
      const there = await move('far', far);
      await phase();
      await add('bare');
      await register(on(first), 'foreign', { url: migratorUrlOf(far), keys: OTHER.keys });
      await add('refused', { url: wrongUrlOf(far) });
      const pending = await move('bare');
      const lines = await status();
      expect(lines.filter((l) => l.startsWith('database '))).toEqual([
        expect.stringMatching(/^database main: \d+ generated table\(s\), ledger /),
        `database bare: not read: ${NO_CREDENTIAL}`,
        expect.stringMatching(/^database far: [1-9]\d* generated table\(s\), ledger [1-9]\d* entr/),
        `database foreign: not read: ${NOT_OPENED}`,
        'database refused: not read: it could not be read as the migrator (28P01)',
      ]);
      expect(lines.some((l) => l.startsWith(`  table ${there.table}: `))).toBe(true);
      expect(lines.slice(-2)).toEqual([
        'pending 1',
        `  pending ${pending.tenantId} ${pending.typeId} planned`,
      ]);
    },
    RUN_MS,
  );
});
