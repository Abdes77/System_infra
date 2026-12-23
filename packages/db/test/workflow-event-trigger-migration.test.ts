// 4190 and 4191 (Q41.2007) on a filled table: a large `tenant.workflow_runs` gets the trigger kind
// `event` without stopping anybody who writes. In a scratch database, a copy of the migrated
// template, the check is put back as 0820 wrote it and the two files are taken out of the record,
// so that the migration runner itself applies them again. The cases follow each other: the table
// before, 4190, 4191 held open beside a writer, the runner after a stop between the two files.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type postgres from 'postgres';
import { beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { defaultMigrationsDir } from '../src/migrate.ts';
import { insertSql } from './contract/support.ts';
import { SCRATCH_TIMEOUT_MS, type ScratchDb, scratchDatabases } from './dated/scratch.ts';
import { tenantRows } from './tenant-rows.ts';

const CREATED = '0820_workflow_runs.sql';
const SWAP = '4190_workflow_event_trigger.sql';
const VALIDATE = '4191_workflow_event_trigger_valid.sql';
const CHECK_NAME = 'workflow_runs_trigger_kind_check';
const LOCK_TIMEOUT = '55P03'; // lock_not_available
const CHECK = '23514'; // check_violation
const TENANTS = 4;
const ROWS_PER_TENANT = 5000;

const dbs = scratchDatabases('erp_tadv_event_');
const fileText = (name: string) => readFileSync(join(defaultMigrationsDir, 'tenant', name), 'utf8');
/** The tenant whose old run the writer updates; the runs of all others must stay as they are. */
const writerTenant = newId();
const oldRun = newId();

let db: ScratchDb;
let migrator: postgres.Sql;
let client: postgres.Sql;
let before: string;

/** Count and digest of the old runs, with the place and the writer of each stored row. */
const oldRuns = (): string =>
  db.psql(
    `select count(*) || ' ' || md5(string_agg(r::text || r.ctid::text || r.xmin::text, '' order by r.id))
       from tenant.workflow_runs r where tenant_id <> '${writerTenant}'`,
  );

/** The check as the catalog has it: its kinds and whether the old rows were read for it. */
const checkNow = () => {
  const [valid, def] = db
    .psql(
      `select convalidated, pg_get_constraintdef(oid) from pg_constraint
        where conrelid = 'tenant.workflow_runs'::regclass and conname = '${CHECK_NAME}'`,
    )
    .split('|');
  return {
    valid: valid === 't',
    kinds: [...String(def).matchAll(/'([^']*)'::text/g)].map((m) => m[1]),
  };
};

/** Inserts a run of `writerTenant` in the open transaction. */
async function insertRun(tx: postgres.TransactionSql, change: JsonObject): Promise<void> {
  const factory = tenantRows.workflow_runs;
  if (!factory) throw new Error('no row factory for workflow_runs');
  const row = { ...factory(writerTenant).row, ...change };
  // postgres.js writes the jsonb parameter itself, so it gets the row and not its text.
  await tx.unsafe(insertSql('workflow_runs', row).text, [row]);
}

/**
 * What a running build does meanwhile, as the client role in one committed transaction: inserts a
 * run of `kind` and updates an old one. Answers 'written' or the SQLSTATE it failed with.
 */
async function write(kind: string, step: number, lockTimeoutMs: number): Promise<string> {
  try {
    return await client.begin(async (tx) => {
      await tx.unsafe(`set local lock_timeout = ${lockTimeoutMs}`);
      await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [writerTenant]);
      await insertRun(tx, { trigger_kind: kind });
      const updated = await tx.unsafe(
        `update tenant.workflow_runs set steps_done = $1, updated_at = now()
          where tenant_id = $2::uuid and id = $3::uuid`,
        [step, writerTenant, oldRun],
      );
      return updated.count === 1 ? 'written' : `updated ${updated.count} rows`;
    });
  } catch (e) {
    return String((e as { code?: unknown }).code ?? e);
  }
}

/**
 * Runs one file as the runner does (one transaction as erp_migrator) and, before it ends, reads
 * the locks it holds on the table and lets `write` try. Then the file is undone.
 */
async function whileOpen(file: string, lockTimeoutMs: number, step: number) {
  let seen = { locks: [] as string[], wrote: '' };
  const undone = new Error('undone');
  try {
    await migrator.begin(async (tx) => {
      await tx.unsafe(fileText(file)).simple();
      const locks = await tx.unsafe(
        `select mode from pg_locks
          where pid = pg_backend_pid() and granted and relation = 'tenant.workflow_runs'::regclass
          order by mode`,
      );
      seen = {
        locks: locks.map((l) => String(l.mode)),
        wrote: await write('button', step, lockTimeoutMs),
      };
      throw undone;
    });
  } catch (e) {
    if (e !== undone) throw e;
  }
  return seen;
}

beforeAll(async () => {
  db = await dbs.createMigrated();
  migrator = db.connect('migrator');
  client = db.connect('client');
  const from0820 = new RegExp(`constraint ${CHECK_NAME}\\s+check \\([^)]*\\)\\)`).exec(
    fileText(CREATED),
  )?.[0];
  if (!from0820) throw new Error(`${CREATED} does not hold ${CHECK_NAME}`);
  await migrator
    .unsafe(
      `alter table tenant.workflow_runs drop constraint ${CHECK_NAME}, add ${from0820};
       delete from meta.schema_migrations where kind = 'tenant' and name in ('${SWAP}', '${VALIDATE}')`,
    )
    .simple();
  db.psql(
    `insert into tenant.workflow_runs
       (tenant_id, id, workflow_id, def_hash, config_version, trigger_kind, trigger_key, event,
        principal_kind, principal_user_id, status, vars, input, steps_done)
     select t.id, gen_random_uuid(), t.id, md5(n::text), 1,
            (array['record', 'schedule', 'button', 'webhook'])[1 + n % 4], 'k:' || n,
            case when n % 4 = 0 then 'updated' end, 'user', gen_random_uuid(), 'done',
            jsonb_build_object('n', n), jsonb_build_object('text', repeat('x', n % 300)), n % 200
       from (select gen_random_uuid() as id from generate_series(1, ${TENANTS})) t,
            generate_series(1, ${ROWS_PER_TENANT}) n`,
  );
  await client.begin(async (tx) => {
    await tx.unsafe(`select set_config('app.tenant_id', $1, true)`, [writerTenant]);
    await insertRun(tx, { id: oldRun });
  });
  before = oldRuns();
}, SCRATCH_TIMEOUT_MS);

describe('4190 and 4191 on a filled table', () => {
  it('start from the table as 0820 left it, with 20,000 runs', async () => {
    expect(checkNow()).toEqual({ valid: true, kinds: ['record', 'schedule', 'button', 'webhook'] });
    expect(before).toMatch(new RegExp(`^${TENANTS * ROWS_PER_TENANT} [0-9a-f]{32}$`));
    expect(await write('event', 1, 1000)).toBe(CHECK);
  });

  // Proves too that the writer of the next case would notice a lock that stops it.
  it('4190 takes the strong lock, which is why it reads no row', async () => {
    const seen = await whileOpen(SWAP, 100, 1);
    expect(seen.locks).toContain('AccessExclusiveLock');
    expect(seen.wrote).toBe(LOCK_TIMEOUT);
  });

  it('4190 applied by the runner: the new kind is taken, the old runs are not read yet', async () => {
    const { applied } = await db.migrate({ before: VALIDATE });
    expect(applied.map((a) => a.name)).toEqual([SWAP]);
    expect(checkNow()).toEqual({
      valid: false,
      kinds: ['record', 'schedule', 'button', 'webhook', 'event'],
    });
    expect(await write('event', 2, 1000)).toBe('written');
    expect(await write('email', 2, 1000)).toBe(CHECK);
  });

  it('while 4191 is open, another session inserts and updates a run', async () => {
    const seen = await whileOpen(VALIDATE, 1000, 3);
    expect(seen).toEqual({
      locks: ['ShareUpdateExclusiveLock'],
      wrote: 'written',
    });
    expect(db.psql(`select steps_done from tenant.workflow_runs where id = '${oldRun}'`)).toBe('3');
  });

  it('a runner that stopped between the files goes on with 4191, and then has nothing to do', async () => {
    expect(checkNow().valid).toBe(false);
    const { applied } = await db.migrate();
    expect(applied.map((a) => a.name)).toEqual([VALIDATE]);
    expect(checkNow()).toEqual({
      valid: true,
      kinds: ['record', 'schedule', 'button', 'webhook', 'event'],
    });
    expect((await db.migrate()).applied).toEqual([]);
  });

  it('leaves every old run as it was, in its place', async () => {
    expect(oldRuns()).toBe(before);
    // What the writer left: its old run, one run of kind `event`, one written beside 4191.
    expect(
      db.psql(
        `select string_agg(trigger_kind, ',' order by trigger_kind) from tenant.workflow_runs
          where tenant_id = '${writerTenant}'`,
      ),
    ).toBe('button,button,event');
  });
});
