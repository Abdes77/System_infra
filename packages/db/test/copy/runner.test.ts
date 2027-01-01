// The runner of a move from `scheduled` to `ready` (`copy/move.ts`, TS6DS07a), on three databases of
// this file: the cases change the registry, end backends and hold locks. A run is killed by ending
// the backend of its platform connection: it can store nothing from then on, wherever it is. No case
// waits a time and hopes: it holds a lock the run needs, or acts in a function the run calls.
import { readdirSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { inspect } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { bumpFeedEpoch } from '../../src/change-feed.ts';
import type { Change, SqlRunner } from '../../src/contract.ts';
import {
  catchUpRound,
  type HostingRow,
  type MoveDeps,
  type MoveLimits,
  type MoveRun,
  readHorizon,
  readHosting,
  runMove,
  setHosting,
} from '../../src/copy/index.ts';
import type { TableName } from '../../src/copy/policies.ts';
import { type CopySide, readTenant, writeTenant } from '../../src/copy/session.ts';
import type { Env } from '../../src/env.ts';
import { applyGeneratedMigrations } from '../../src/generated/apply.ts';
import type { TypeTablePlan } from '../../src/generated/plan.ts';
import { newId } from '../../src/id.ts';
import { commandLogsSwitchOptions, switchLogs } from '../../src/logs-switch.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { defaultStepsDir, runOnline } from '../../src/online.ts';
import { databaseUrl } from '../../src/registry.ts';
import { credentialAad, loadSecretKeys, sealSecret } from '../../src/seal.ts';
import { tenantDbFor } from '../../src/tenant-db.ts';
import { pollUntil } from '../../src/testing.ts';
import { commitChange } from '../../src/write-path.ts';
import { idAt } from '../dated/parts-support.ts';
import type { ScratchDb } from '../dated/scratch.ts';
import { seedPlanned } from '../generated/support.ts';
import {
  addRows,
  cutRunner,
  FAST,
  insertRow,
  moveOf,
  newRow,
  plantMove,
  rowsByTable,
  rowsOf,
  sameTenant,
  scratchMulti,
  seedEveryTable,
  sharesOfTables,
} from './kit.ts';

const multi = scratchMulti('runner');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const RECORDS: TableName = 'tenant.records';

/** Every line the runs of a case wrote, by its event. */
let lines: string[] = [];
beforeEach(() => {
  lines = [];
});
afterEach(() => {
  expect(lines.join('\n')).not.toMatch(/postgres(ql)?:|_local/);
});
const eventsOf = (name: string): Record<string, unknown>[] =>
  lines
    .filter((line) => line.startsWith(`${name} `))
    .map((line) => JSON.parse(line.slice(name.length + 1)));

/** One unit of work of a move, without a throttle. */
const turn = (moveId: string, deps: MoveDeps = {}, limits: MoveLimits = {}): Promise<MoveRun> =>
  runMove(
    moveId,
    { env: multi.env, wait: false, throttle: FAST, log: (line) => lines.push(line), ...deps },
    limits,
  );
async function toReady(moveId: string, deps: MoveDeps = {}): Promise<MoveRun> {
  for (let turns = 0; turns < 10; turns++) {
    const run = await turn(moveId, deps);
    expect(run).toMatchObject({ error: null, refusals: [], ended: null });
    if (run.state === 'ready') return run;
  }
  throw new Error('the move did not become ready');
}
const move = (moveId: string) => moveOf(multi.env, moveId);

/**
 * The round of the window, when the tenant has stopped: it takes every change since the saved place,
 * also one that an open transaction of another test file still hides from the rounds of the runner.
 */
async function finalRound(moveId: string): Promise<void> {
  const { tenantId, cursor } = await move(moveId);
  const { from, fromAt } = cursor.copy as { from: string; fromAt: number };
  await catchUpRound({
    source: side('main'),
    target: side('b'),
    tenantId,
    from: BigInt(from),
    roundStart: fromAt,
    final: true,
    throttle: FAST,
  });
}

const sides: Partial<Record<'main' | 'b', CopySide>> = {};
/** One connection of the test itself to a database, kept for the file. */
function side(id: 'main' | 'b'): CopySide {
  sides[id] ??= { databaseId: id, lanes: [platformRunner(multi[id].connect())] };
  return sides[id];
}
const lane = (id: 'main' | 'b'): SqlRunner => side(id).lanes[0] as SqlRunner;
const hosted = (id: 'main' | 'b', tenantId: string): Promise<HostingRow | null> =>
  readHosting(lane(id), tenantId);

/** A transaction of the test that holds a lock, until `release` or the end of the case. */
async function hold(db: ScratchDb, text: string) {
  const sql = db.connect();
  const { query } = platformRunner(sql);
  await query('begin');
  await query(text);
  const [row] = await query<{ pid: number }>('select pg_backend_pid() as pid');
  let open = true;
  const release = async (): Promise<void> => {
    if (!open) return;
    open = false;
    await query('rollback');
    await sql.end({ timeout: 5 });
  };
  onTestFinished(release);
  /** The backend that waits for this transaction, once there is one. */
  const waiting = (): Promise<number> =>
    pollUntil(() => {
      const pid = db.psql(
        `select pid from pg_stat_activity where ${row?.pid} = any(pg_blocking_pids(pid)) limit 1`,
      );
      return pid === '' ? undefined : Number(pid);
    });
  return { release, waiting };
}

/** Whether `pnpm db:online` could take its lock now. */
const ONLINE_FREE = `select pg_try_advisory_xact_lock(hashtextextended('erp:online:meta', 0))`;

/** Something that is reached, and then waits until it is let go. */
function gate() {
  let reach = (): void => {};
  let open = (): void => {};
  const reached = new Promise<void>((resolve) => {
    reach = resolve;
  });
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  onTestFinished(() => open());
  const pass = (): Promise<void> => {
    reach();
    return opened;
  };
  return { reached, open, pass };
}

/** What the runner saves of a copy whose bulk part and rounds are done. */
async function copyDone(extra: object = {}): Promise<Record<string, unknown>> {
  const from = String(await readHorizon(lane('main')));
  return { from, fromAt: Date.now(), epoch: 1, copied: true, caughtUp: true, ...extra };
}
const saveCopy = (moveId: string, copy: object, extra = ''): string =>
  multi.platform.psql(
    `update platform.tenant_moves set cursor = '${JSON.stringify({ copy })}'${extra}
      where id = '${moveId}'`,
  );
/** A move that has copied its (empty) tenant already; `copy` is laid over what is saved of it. */
async function plantCopied(state: 'copying' | 'ready', copy: object = {}) {
  const planted = await plantMove(multi.env, state);
  await setHosting(lane('b'), planted.tenantId, 'incoming');
  saveCopy(planted.moveId, await copyDone(copy));
  return planted;
}
/** A record written without a row in the change log, which no round sees. */
async function unseenRecord(tenantId: string): Promise<void> {
  await addRows(side('main'), RECORDS, [newRow(RECORDS, tenantId)]);
}

// ---------- from beginning to end ----------

/** What a client's request writes: rows of the tenant, of the audit log and of the outbox. */
function clientWrite(tenantId: string): Promise<string> {
  const id = newId();
  const change: Change<string> = {
    actor: { userId: null, staffId: null, requestId: id },
    action: 'test.write',
    object: { kind: 'test', id },
    authorize: async () => {},
    validate: async () => {},
    apply: async (tx) => {
      await tx.query(
        `insert into tenant.user_roles (tenant_id, user_id, role_id)
         values ($1::uuid, $2::uuid, $3::uuid)`,
        [tenantId, newId(), id],
      );
      return id;
    },
    audit: () => ({ id }),
    events: () => [{ topic: 'test.write', payload: { id } }],
  };
  return commitChange(tenantDbFor(tenantId, 'client', multi.env), change);
}
/** A record that is made or, every other time, removed, with its row in the change log. */
async function recordWrite(tenantId: string, made: string[]): Promise<void> {
  const row = newRow(RECORDS, tenantId);
  const gone = made.length > 1 ? made.shift() : undefined;
  await writeTenant(lane('main'), tenantId, async (tx) => {
    if (gone) await tx.query('delete from tenant.records where id = $1::uuid', [gone]);
    else await insertRow(tx, RECORDS, row);
    await tx.query(
      `insert into tenant.change_log (tenant_id, id, type_id, record_id, kind)
       values ($1::uuid, gen_random_uuid(), $2::uuid, $3::uuid, $4)`,
      [tenantId, row.type_id, gone ?? row.id, gone ? 'deleted' : 'created'],
    );
  });
  if (!gone) made.push(String(row.id));
}

describe('a move from scheduled to ready', () => {
  // Every table has rows in one of the cases, which are several because each table takes its time.
  describe.each(
    sharesOfTables(4).map((tables) => ({ from: tables[0], to: tables.at(-1), tables })),
  )('with rows in every table from $from to $to', ({ tables }) => {
    // They are planted ahead, so that the time of the case is for the move.
    let full: Awaited<ReturnType<typeof plantMove>>;
    beforeEach(async () => {
      full = await plantMove(multi.env);
      await seedEveryTable(lane('main'), full.tenantId, tables);
    }, 20_000);

    it('copies a tenant while it writes; both sides are equal in the end', async () => {
      const { moveId, tenantId } = full;
      let writing = true;
      let writes = 0;
      const writer = (async () => {
        const made: string[] = [];
        for (; writing; writes++) {
          await clientWrite(tenantId);
          await recordWrite(tenantId, made);
          await delay(5);
        }
      })();
      onTestFinished(async () => {
        writing = false;
        await writer.catch(() => {});
      });
      // The first long pause is the one of `ready`.
      const stop = new AbortController();
      const run = await turn(moveId, {
        wait: true,
        signal: stop.signal,
        sleep: async (ms) => {
          if (ms > MINUTE) stop.abort();
        },
      });
      expect(run).toMatchObject({ state: 'ready', ended: 'stopped', error: null });
      writing = false;
      await writer;
      expect(writes).toBeGreaterThan(3);
      expect(await hosted('b', tenantId)).toEqual({ state: 'incoming', movedTo: null });
      expect(await hosted('main', tenantId)).toEqual({ state: 'active', movedTo: null });

      const before = await move(moveId);
      expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'round', error: null });
      await finalRound(moveId);
      const rows = await sameTenant(side('main'), side('b'), tenantId);
      const planted = tables.includes('tenant.user_roles') ? 1 : 0;
      expect(rows['tenant.user_roles']).toBe(writes + planted);
      const { stats } = await move(moveId);
      expect(stats).toMatchObject({ targetHostingBefore: null, tablesDone: stats.tables });
      for (const table of tables) expect(rows[table], table).toBeGreaterThan(0);
      expect(stats.rowsCopied).toBeGreaterThan(tables.length);
      expect(stats.rounds).toBe(Number(before.stats.rounds) + 1);
    });
  });

  it('refuses the app roles on the target while it is copied', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    expect(await turn(moveId)).toMatchObject({ state: 'copying', next: 'copy' });
    const client = platformRunner(multi.b.connect('client'));
    for (const write of [true, false]) {
      await expect(
        client.query('select hosting.enter($1::uuid, $2, $3::bool)', [tenantId, 'b', write]),
      ).rejects.toThrow('TENANT_NOT_HOSTED');
    }
  });

  it('keeps the row the target had from an earlier stay of the tenant', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await setHosting(lane('b'), tenantId, 'moved', 'main');
    await turn(moveId);
    const kept = { targetHostingBefore: { state: 'moved', movedTo: 'main' } };
    expect((await move(moveId)).stats).toMatchObject(kept);
    expect(await hosted('b', tenantId)).toEqual({ state: 'incoming', movedTo: null });
    await turn(moveId, { sliceMs: 0 });
    expect((await move(moveId)).stats).toMatchObject(kept);
  });

  it('puts a row of last month into the part of its month', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const now = new Date();
    const at = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 15));
    await writeTenant(lane('main'), tenantId, (tx) =>
      tx.query(
        `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
         values ($1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.old', 'test', 'x')`,
        [tenantId, at.toISOString()],
      ),
    );
    await turn(moveId);
    await turn(moveId);
    const found = await readTenant(lane('b'), tenantId, (tx) =>
      tx.query('select tableoid::regclass::text as part from tenant.audit_log_v2'),
    );
    const month = `${at.getUTCFullYear()}m${String(at.getUTCMonth() + 1).padStart(2, '0')}`;
    expect(found).toEqual([{ part: `tenant_time.audit_log_v2_y${month}` }]);
  });

  it('goes on when an expired part of the target cannot be dropped now', async () => {
    const part = 'tenant_time.outbox_v2_d20240305';
    multi.b.psql(
      `set role erp_migrator;
       create table ${part} partition of tenant.outbox_v2
         for values from (tenant_fn.uuid7_floor('2024-03-05Z')) to (tenant_fn.uuid7_floor('2024-03-06Z'));
       select tenant_fn.protect('${part}')`,
    );
    onTestFinished(() => void multi.b.psql(`drop table if exists ${part}`));
    const { moveId } = await plantMove(multi.env);
    // A long read of the target's other tenants.
    await hold(multi.b, `lock table ${part} in access share mode`);
    expect(await turn(moveId)).toMatchObject({ state: 'copying', next: 'copy', error: null });
    expect(multi.b.psql(`select to_regclass('${part}') is not null`)).toBe('t');
  });

  it('tries again when another run keeps the parts of its rows from being made', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await writeTenant(lane('main'), tenantId, (tx) =>
      tx.query(
        `insert into tenant.audit_log_v2 (tenant_id, id, action, object_kind, object_id)
         values ($1::uuid, ${idAt(`'2023-02-05Z'::timestamptz`)}, 'test.old', 'test', 'x')`,
        [tenantId],
      ),
    );
    // Another run of `pnpm db:parts`, until the first pause.
    const other = await hold(
      multi.b,
      `select pg_advisory_xact_lock(hashtextextended('lifecycle.dated_parts_maintain', 0))`,
    );
    let pauses = 0;
    const sleep = async (): Promise<void> => {
      pauses += 1;
      await other.release();
    };
    expect(await turn(moveId, { sleep })).toMatchObject({ state: 'copying', error: null });
    expect(pauses).toBe(1);
    await turn(moveId);
    const [part] = await readTenant(lane('b'), tenantId, (tx) =>
      tx.query('select tableoid::regclass::text as part from tenant.audit_log_v2'),
    );
    expect(part).toEqual({ part: 'tenant_time.audit_log_v2_y2023m02' });
  });

  it('yields after its slice, and copies something in each', async () => {
    const { moveId } = await plantMove(multi.env);
    await turn(moveId);
    let done = 0;
    for (let n = 0; n < 3; n++) {
      expect(await turn(moveId, { sliceMs: 0 })).toMatchObject({ state: 'copying', next: 'copy' });
      const { stats, cursor } = await move(moveId);
      expect(Number(stats.tablesDone)).toBeGreaterThan(done);
      done = Number(stats.tablesDone);
      expect((cursor.copy as { progress: { done: string[] } }).progress.done).toHaveLength(done);
    }
  });

  it('answers nothing to do for a move that has ended, and throws for one that is not there', async () => {
    const { moveId } = await plantMove(multi.env, 'aborted');
    expect(await turn(moveId)).toEqual({
      state: 'aborted',
      next: null,
      at: null,
      error: null,
      refusals: [],
      ended: null,
    });
    await expect(turn(newId())).rejects.toThrow('there is no move');
  });
});

// ---------- the preflight ----------

interface Planted {
  moveId: string;
  tenantId: string;
}
interface Cause {
  code: string;
  what: string;
  plant: (planted: Planted) => unknown;
  undo?: () => unknown;
}
const sql = (db: 'platform' | 'main' | 'b', text: string) => (): string => multi[db].psql(text);
const setState = (id: string, state: string) =>
  sql(
    'platform',
    `set session_replication_role = replica;
     update platform.databases set state = '${state}' where id = '${id}'`,
  );
const ownId = (db: 'main' | 'b', value: string) =>
  sql(db, `update hosting.settings set value = '${value}' where key = 'database_id'`);
const seen = (ago: string) =>
  sql('b', `update jobs.workers set seen_at = now() - interval '${ago}'`);

const CAUSES: Cause[] = [
  ...(['main', 'b'] as const).flatMap((db): Cause[] => [
    {
      code: 'not_migrated',
      what: `${db} without schema tenant`,
      plant: sql(db, 'alter schema tenant rename to tenant_away'),
      undo: sql(db, 'alter schema tenant_away rename to tenant'),
    },
    {
      code: 'not_migrated',
      what: `${db} without a list of migrations`,
      plant: sql(db, 'alter table meta.schema_migrations rename to away'),
      undo: sql(db, 'alter table meta.away rename to schema_migrations'),
    },
    {
      code: 'own_id_differs',
      what: `${db} with another id`,
      plant: ownId(db, 'other'),
      undo: ownId(db, db),
    },
  ]),
  {
    code: 'own_id_differs',
    what: 'b without an id',
    plant: sql('b', `delete from hosting.settings where key = 'database_id'`),
    undo: sql('b', `insert into hosting.settings (key, value) values ('database_id', 'b')`),
  },
  ...(['draining', 'preparing', 'disabled', 'retired'] as const).map((state) => ({
    code: 'database_state',
    what: `a target that is ${state}`,
    plant: setState('b', state),
    undo: setState('b', 'active'),
  })),
  ...(['disabled', 'retired'] as const).map((state) => ({
    code: 'database_state',
    what: `a source that is ${state}`,
    plant: setState('main', state),
    undo: setState('main', 'active'),
  })),
  {
    code: 'route_differs',
    what: 'a tenant that lives in the target',
    plant: ({ tenantId }) =>
      sql('platform', `update platform.tenants set database_id = 'b' where id = '${tenantId}'`)(),
  },
  ...(['active', 'incoming'] as const).map((state) => ({
    code: 'not_hosted',
    what: `a target where the tenant is ${state}`,
    plant: ({ tenantId }: Planted) => setHosting(lane('b'), tenantId, state),
  })),
  {
    code: 'not_hosted',
    what: 'a source the tenant has left',
    plant: ({ tenantId }) => setHosting(lane('main'), tenantId, 'moved', 'b'),
  },
  { code: 'target_not_served', what: 'a worker that is gone', plant: seen('6 minutes') },
  {
    code: 'operation_open',
    what: 'a deletion',
    plant: ({ tenantId }) =>
      sql(
        'platform',
        `insert into platform.tenant_operations (id, tenant_id, kind, state)
         values (gen_random_uuid(), '${tenantId}', 'delete', 'queued')`,
      )(),
  },
  {
    code: 'operation_open',
    what: 'a restore',
    plant: ({ tenantId }) =>
      sql(
        'platform',
        `insert into platform.tenant_restore_runs
           (id, tenant_id, at, dry_run, reason, requested_by, via)
         values (gen_random_uuid(), '${tenantId}', now(), true, 'a test', gen_random_uuid(), 'api')`,
      )(),
  },
  ...(['audit_log_v2', 'audit_log'] as const).map((table) => ({
    code: 'archived_month',
    what: `a row of ${table} in a month the target has archived`,
    plant: async ({ tenantId }: Planted) => {
      await writeTenant(lane('main'), tenantId, (tx) =>
        tx.query(
          `insert into tenant.${table} (tenant_id, id, action, object_kind, object_id)
           values ($1::uuid, ${idAt(`'2024-03-05Z'::timestamptz`)}, 'test.old', 'test', 'x')`,
          [tenantId],
        ),
      );
      sql(
        'platform',
        `insert into platform.archive_runs (database_id, part, period_from, period_to, state)
         values ('b', 'tenant_time.audit_log_v2_y2024m03', '2024-03-01Z', '2024-04-01Z', 'done'),
                ('b', 'tenant_time.audit_log_v2_y2024m04', '2024-04-01Z', '2024-05-01Z', 'done')`,
      )();
    },
    undo: sql('platform', 'delete from platform.archive_runs'),
  })),
];

/** A step of `pnpm db:online` that has begun and not ended, until the end of the case. */
function halfDoneStep(): void {
  const [file] = readdirSync(defaultStepsDir).filter((name) => name.endsWith('.ts'));
  const id = file?.slice(0, -'.ts'.length);
  onTestFinished(() => void sql('platform', 'delete from meta.online_steps')());
  sql('platform', `insert into meta.online_steps (id) values ('${id}')`)();
}

describe('the checks before a move', () => {
  it.each(CAUSES)('$code: $what', async ({ code, plant, undo }) => {
    const planted = await plantMove(multi.env);
    let run: MoveRun;
    try {
      await plant(planted);
      const before = JSON.stringify(
        code === 'not_migrated' ? null : await hosted('b', planted.tenantId),
      );
      run = await turn(planted.moveId);
      expect(run).toMatchObject({ state: 'failed', next: null, at: null, error: code });
      expect(run.refusals.map((refusal) => refusal.code)).toEqual([code]);
      expect((await move(planted.moveId)).stats).toEqual({});
      if (code !== 'not_migrated') {
        expect(JSON.stringify(await hosted('b', planted.tenantId))).toBe(before);
      }
    } finally {
      await undo?.();
    }
    expect(eventsOf('db.move_refused')).toMatchObject([{ error: code }]);
    // A move that has failed is left alone.
    expect(await turn(planted.moveId)).toMatchObject({ state: 'failed', error: code, next: null });
  });

  it('online_step_running alone, a step half done by its file: scheduled, and copying after it', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    halfDoneStep();
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'scheduled', next: 'start', error: 'online_step_running' });
    expect(run.at?.getTime()).toBeGreaterThan(Date.now());
    expect(run.refusals.map((refusal) => refusal.code)).toEqual(['online_step_running']);
    expect(eventsOf('db.move_refused')).toEqual([]);
    expect(await hosted('b', tenantId)).toBeNull();
    sql('platform', 'delete from meta.online_steps')();
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
  });

  it('a target whose worker sleeps is served, and no other question is answered by it', async () => {
    const { moveId } = await plantMove(multi.env);
    seen('6 minutes')();
    const asked: string[] = [];
    const databaseAsleep = async (id: string) => {
      asked.push(id);
      return true;
    };
    expect(await turn(moveId, { databaseAsleep })).toMatchObject({ state: 'copying', error: null });
    expect(new Set(asked)).toEqual(new Set(['b']));
    // One that is awake without a worker is served by nobody.
    const other = await plantMove(multi.env);
    seen('6 minutes')();
    expect(await turn(other.moveId, { databaseAsleep: async () => false })).toMatchObject({
      state: 'failed',
      error: 'target_not_served',
    });
  });

  it('online_step_running beside another refusal ends the move', async () => {
    const { moveId } = await plantMove(multi.env);
    halfDoneStep();
    seen('6 minutes')();
    const error = 'online_step_running, target_not_served';
    expect(await turn(moveId)).toMatchObject({ state: 'failed', next: null, error });
  });

  it('names every code at once, those of the two databases too', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    seen('1 hour')();
    await writeTenant(lane('b'), tenantId, (tx) =>
      insertRow(tx, 'tenant.user_roles', newRow('tenant.user_roles', tenantId)),
    );
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'failed', error: 'target_not_served, target_not_empty' });
  });

  it('an old step without a file, an export, a closed restore and a paused deletion are no refusal', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    sql('platform', `insert into meta.online_steps (id) values ('0001_example')`)();
    onTestFinished(() => void sql('platform', 'delete from meta.online_steps')());
    sql(
      'platform',
      `insert into platform.tenant_operations (id, tenant_id, kind, state)
       values (gen_random_uuid(), '${tenantId}', 'export', 'running'),
              (gen_random_uuid(), '${tenantId}', 'delete', 'cancelled');
       insert into platform.tenant_operations (id, tenant_id, kind, state, reason, progress)
       values (gen_random_uuid(), '${tenantId}', 'delete', 'queued', 'automatic', '{"paused":"switched_off"}');
       insert into platform.tenant_restore_runs
         (id, tenant_id, at, dry_run, reason, requested_by, via, state)
       values (gen_random_uuid(), '${tenantId}', now(), true, 'a test', gen_random_uuid(), 'api', 'done')`,
    )();
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
  });

  it('a refusal of a later run leaves the state and says why, until the cause is gone', async () => {
    const { moveId } = await plantCopied('ready', { passAt: Date.now() });
    seen('6 minutes')();
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'ready', next: 'round', error: 'target_not_served' });
    expect((await move(moveId)).stats).toEqual({});
    seen('0')();
    expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'round', error: null });
    expect((await move(moveId)).stats).toEqual({ rounds: 1 });
  });
});

// ---------- a tenant that is closed ----------

describe('a tenant closed before the window of its move', () => {
  const setStatus = (tenantId: string, status: string) =>
    sql('platform', `update platform.tenants set status = '${status}' where id = '${tenantId}'`)();
  const queueDeletion = (tenantId: string) =>
    sql(
      'platform',
      `insert into platform.tenant_operations (id, tenant_id, kind, state)
       values (gen_random_uuid(), '${tenantId}', 'delete', 'queued')`,
    )();

  it.each([
    ['scheduled', false],
    ['scheduled', true],
    ['copying', false],
    ['copying', true],
    ['ready', false],
    ['ready', true],
  ] as const)('one that is %s is given up (beside a deletion: %s)', async (state, deletion) => {
    const { moveId, tenantId } =
      state === 'scheduled' ? await plantMove(multi.env) : await plantCopied(state);
    if (state !== 'scheduled') await addRows(side('b'), RECORDS, [newRow(RECORDS, tenantId)]);
    setStatus(tenantId, 'closed');
    if (deletion) queueDeletion(tenantId);
    const run = await turn(moveId);
    expect(run).toMatchObject({ state: 'aborted', next: null, error: 'tenant_closed' });
    expect(run.refusals).toEqual([]);
    expect(eventsOf('db.move_tenant_closed')).toHaveLength(1);
    expect(await rowsOf(side('b'), tenantId, RECORDS)).toEqual([]);
    expect(await hosted('b', tenantId)).toBeNull();
    // Nothing is left to do.
    expect(await turn(moveId)).toMatchObject({ state: 'aborted', error: 'tenant_closed' });
  });

  it('whose window is due is given up as well, and never read-only', async () => {
    const { moveId, tenantId } = await plantCopied('ready', { passAt: Date.now() });
    multi.platform.psql(
      `update platform.tenant_moves set notice_hours = 0, window_at = now() where id = '${moveId}'`,
    );
    setStatus(tenantId, 'closed');
    expect(await turn(moveId, { rebuildPointers: async () => {} })).toMatchObject({
      state: 'aborted',
      error: 'tenant_closed',
    });
    expect((await move(moveId)).readOnlyStartedAt).toBeNull();
  });

  it('is asked before what the environment lacks', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const env: Env = {
      ...multi.env,
      REPORTING_TENANT_DATABASE_URL_B: 'postgres://erp_client:Hidden_4d@localhost:1/copy',
    };
    delete env.CLIENT_PLATFORM_DATABASE_URL;
    delete env.CLIENT_TENANT_DATABASE_URL;
    setStatus(tenantId, 'closed');
    const run = await turn(moveId, { env });
    expect(run).toMatchObject({ state: 'aborted', error: 'tenant_closed' });
  });

  it('opened again during the abort: the next run finishes the abort and copies nothing', async () => {
    const { moveId, tenantId } = await plantCopied('copying');
    setStatus(tenantId, 'closed');
    const stopped = turn(
      moveId,
      {},
      {
        at: async (point) => {
          if (point === 'target emptied') throw new Error('test stop');
        },
      },
    );
    await expect(stopped).rejects.toThrow('test stop');
    setStatus(tenantId, 'active');
    expect(await turn(moveId)).toMatchObject({ state: 'aborted', error: 'tenant_closed' });
    expect(await hosted('b', tenantId)).toBeNull();
  });
});

// ---------- others at work ----------

describe('beside others', () => {
  it('two runners: one works, the other ends with one line', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await seedEveryTable(lane('main'), tenantId);
    await turn(moveId);
    const at = gate();
    const first = turn(moveId, { throttle: { rowsPerSecond: 1, sleep: at.pass } });
    await at.reached;
    lines = [];
    expect(await turn(moveId)).toEqual({
      state: null,
      next: null,
      at: null,
      error: null,
      refusals: [],
      ended: 'busy',
    });
    expect(lines).toEqual([`db.move_busy ${JSON.stringify({ move: moveId })}`]);
    at.open();
    expect(await first).toMatchObject({ state: 'copying', next: 'copy', ended: null });
    expect((await move(moveId)).cursor.copy).toMatchObject({ copied: true });
  });

  it('pnpm db:online that holds its lock: waited for; one that starts during the copy: refused itself', async () => {
    const at = gate();
    const step = { id: '9001_a_test', run: at.pass };
    const options = { env: multi.env, steps: [step], log: () => {} };
    const online = runOnline(options);
    onTestFinished(() => void sql('platform', 'delete from meta.online_steps')());
    await at.reached;
    const early = await plantMove(multi.env);
    expect(await turn(early.moveId)).toMatchObject({
      state: 'scheduled',
      next: 'start',
      error: 'online_step_running',
    });
    at.open();
    expect(await online).toMatchObject({ ran: ['9001_a_test'] });
    const { moveId } = early;
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });

    const during = runOnline({ ...options, steps: [{ ...step, id: '9002_a_test' }] });
    await expect(during).rejects.toThrow(`refused before 9002_a_test: 1 move(s)`);
    expect(await turn(moveId, { sliceMs: 0 })).toMatchObject({ state: 'copying', error: null });
  });

  it('two moves that start at the same time do not refuse each other', async () => {
    const [first, second] = [await plantMove(multi.env), await plantMove(multi.env)];
    // An owner tool keeps the first one between its checks and its state, under the lock of both.
    const tool = await hold(
      multi.platform,
      `select pg_advisory_xact_lock_shared(
         hashtextextended('erp:tenant-tools:${first.tenantId}', 0))`,
    );
    const run = turn(first.moveId);
    await pollUntil(() => multi.platform.psql(ONLINE_FREE) === 'f' || undefined);
    expect(await turn(second.moveId)).toMatchObject({ state: 'copying', error: null });
    await tool.release();
    expect(await run).toMatchObject({ state: 'copying', error: null });
    // Neither run keeps a hold of the lock.
    expect(multi.platform.psql(ONLINE_FREE)).toBe('t');
  });

  it('pnpm db:logs switch that is writing the tenant: scheduled, and copying after it', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    await writeTenant(lane('main'), tenantId, (tx) =>
      insertRow(tx, 'tenant.audit_log', newRow('tenant.audit_log', tenantId)),
    );
    // Long enough ago that the switch waits for nobody who still writes the old table.
    for (const db of ['main', 'b'] as const) {
      sql(
        db,
        `insert into lifecycle.settings (key, value, updated_at)
         values ('logs', 'v2', now() - interval '1 day')
         on conflict (key) do update set value = 'v2', updated_at = excluded.updated_at`,
      )();
    }
    const at = gate();
    const options = commandLogsSwitchOptions(multi.env as Record<string, string>, () => {});
    const tool = switchLogs({
      ...options,
      async at(point, place) {
        if (point === 'copied') await at.pass();
        await options.at?.(point, place);
      },
    });
    await at.reached;
    const busy = await turn(moveId, {}, { toolLockMs: 200 });
    expect(busy).toMatchObject({ state: 'scheduled', next: 'start', error: 'tool_running' });
    expect(busy.at?.getTime()).toBeGreaterThan(Date.now());
    expect(await hosted('b', tenantId)).toBeNull();
    at.open();
    expect(await tool).toMatchObject({ deleted: 1 });
    expect(await turn(moveId)).toMatchObject({ state: 'copying', next: 'copy', error: null });
    await turn(moveId);
    expect(await rowsOf(side('b'), tenantId, 'tenant.audit_log')).toEqual([]);
    expect(await rowsOf(side('b'), tenantId, 'tenant.audit_log_v2')).toHaveLength(3);
  });

  it('a type with a table of its own: waits for the hourly phase, then comes along', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const plan: TypeTablePlan = { v: 1, typeId: newId(), columns: [] };
    const table = `tenant.${await seedPlanned(tenantId, plan, 'tenant', multi.env)}` as TableName;
    const phase = { env: multi.env, tenantIds: [tenantId], log: () => {}, retryPauseMs: 50 };
    expect((await applyGeneratedMigrations(phase)).failed).toEqual([]);
    await addRows(side('main'), table, [
      { ...newRow('tenant.records_v2', tenantId), type_id: plan.typeId },
    ]);
    await writeTenant(lane('main'), tenantId, (tx) =>
      tx.query(`update tenant.record_type_placements set state = 'moved'`),
    );
    const phaseLock = platformRunner(multi.main.connect());
    const lock = `hashtextextended('erp:migrate:meta', 0)`;
    await phaseLock.query(`select pg_advisory_lock(${lock})`);
    const short = { generatedLockMs: 200 };
    for (const from of ['scheduled', 'copying']) {
      expect((await move(moveId)).state).toBe(from);
      const busy = await turn(moveId, {}, short);
      expect(busy).toMatchObject({ state: 'copying', next: 'copy', error: 'lock_busy' });
      expect(busy.refusals).toMatchObject([{ code: 'generated_failed', detail: ['lock_busy'] }]);
      expect((await move(moveId)).cursor).toEqual({});
    }
    await phaseLock.query(`select pg_advisory_unlock(${lock})`);
    await toReady(moveId);
    expect(await rowsOf(side('b'), tenantId, table)).toHaveLength(1);
    expect(await rowsOf(side('b'), tenantId, table)).toEqual(
      await rowsOf(side('main'), tenantId, table),
    );
  });
});

// ---------- killed, cut and lost ----------

describe('a run that ends anywhere', () => {
  it('killed in the checks: nothing is stored, and the next run starts the move', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const table = await hold(multi.platform, 'lock table platform.tenant_restore_runs');
    const first = turn(moveId);
    await table.waiting();
    // The checks and the state they lead to are one, for `pnpm db:online`.
    expect(multi.platform.psql(ONLINE_FREE)).toBe('f');
    cutRunner(multi.platform, moveId);
    expect(await first).toMatchObject({ state: null, ended: 'lock_lost' });
    await table.release();
    expect(await move(moveId)).toMatchObject({ state: 'scheduled', error: null, stats: {} });
    expect(await hosted('b', tenantId)).toBeNull();
    expect(await turn(moveId)).toMatchObject({ state: 'copying', error: null });
  });

  it('killed between the state and the hosting row: the next run sets it', async () => {
    const { moveId, tenantId } = await plantMove(multi.env, 'copying');
    expect(await turn(moveId, { sliceMs: 0 })).toMatchObject({ state: 'copying', error: null });
    expect(await hosted('b', tenantId)).toEqual({ state: 'incoming', movedTo: null });
    expect((await move(moveId)).stats).toMatchObject({ targetHostingBefore: null });
  });

  describe.each(
    sharesOfTables(4).map((tables) => ({ from: tables[0], to: tables.at(-1), tables })),
  )('cut in the bulk copy of every table from $from to $to', ({ tables }) => {
    // The rows are planted ahead, so that the time of the case is for its two runs.
    let full: Awaited<ReturnType<typeof plantMove>>;
    beforeEach(async () => {
      full = await plantMove(multi.env);
      await seedEveryTable(lane('main'), full.tenantId, tables);
    }, 20_000);

    it('it writes nothing more, and a second runner takes over', async () => {
      const { moveId, tenantId } = full;
      await turn(moveId);
      const LAST = tables[Math.floor(tables.length / 2)] as TableName;
      const first = await turn(moveId, {
        wait: true,
        log: (line) => {
          lines.push(line);
          if (line.startsWith('db.move_table') && line.includes(`"${LAST}"`)) {
            cutRunner(multi.platform, moveId);
          }
        },
      });
      expect(first).toMatchObject({ state: null, next: null, ended: 'lock_lost' });
      expect(eventsOf('db.move_table').at(-1)).toMatchObject({ table: LAST });
      const { cursor, stats, error } = await move(moveId);
      expect(error).toBeNull();
      const { done } = (cursor.copy as { progress: { done: string[] } }).progress;
      expect(done.at(-1)).toBe(LAST);
      expect(stats.tablesDone).toBe(done.length);
      const [here, there] = [
        await rowsByTable(side('main'), tenantId),
        await rowsByTable(side('b'), tenantId),
      ];
      for (const table of tables) expect(here[table]?.length, table).toBeGreaterThan(0);
      for (const [table, rows] of Object.entries(there)) {
        const planted = (here[table]?.length ?? 0) > 0;
        expect(rows.length > 0, table).toBe(planted && done.includes(table));
      }
      await toReady(moveId);
      await sameTenant(side('main'), side('b'), tenantId);
    });
  });

  it('cut in a round: its place stays, and the next run does the round again', async () => {
    const { moveId, tenantId } = await plantCopied('ready', { passAt: Date.now() });
    await recordWrite(tenantId, []);
    const { cursor } = await move(moveId);
    let reads = 0;
    const clock = (): number => {
      reads += 1;
      // The start, the page of the record, and now the rest after it: the tables are still to come.
      if (reads === 3) cutRunner(multi.platform, moveId);
      return performance.now();
    };
    expect(await turn(moveId, { throttle: { ...FAST, clock } })).toMatchObject({
      ended: 'lock_lost',
    });
    expect(await move(moveId)).toMatchObject({ state: 'ready', cursor, stats: {}, error: null });
    expect(await turn(moveId)).toMatchObject({ state: 'ready', error: null });
    const after = await move(moveId);
    expect(after.stats).toEqual({ rounds: 1 });
    expect(after.cursor).not.toEqual(cursor);
    await finalRound(moveId);
    await sameTenant(side('main'), side('b'), tenantId);
  });

  describe('a lane lost in the middle of a batch', () => {
    /** Blocks the first batch of the records, and ends its backend. */
    async function lose(planted: Planted, deps: MoveDeps) {
      await unseenRecord(planted.tenantId);
      const table = await hold(multi.b, `lock table ${RECORDS} in share mode`);
      const run = turn(planted.moveId, deps);
      const pid = await table.waiting();
      const before = await move(planted.moveId);
      expect(multi.b.psql(`select pg_terminate_backend(${pid}, 5000)`)).toBe('t');
      return { run, before, release: table.release };
    }

    it('saves neither place nor count, and the next run copies the batch', async () => {
      const planted = await plantMove(multi.env);
      await turn(planted.moveId);
      const stop = new AbortController();
      const { run, before, release } = await lose(planted, {
        signal: stop.signal,
        log: (line) => {
          lines.push(line);
          if (line.startsWith('db.move_lane_lost')) stop.abort();
        },
      });
      expect(await run).toMatchObject({ state: 'copying', ended: 'stopped', error: null });
      await release();
      const after = await move(planted.moveId);
      expect([after.cursor, after.stats]).toEqual([before.cursor, before.stats]);
      expect(await rowsOf(side('b'), planted.tenantId, RECORDS)).toEqual([]);
      expect(await turn(planted.moveId)).toMatchObject({ state: 'copying', error: null });
      expect(await rowsOf(side('b'), planted.tenantId, RECORDS)).toHaveLength(1);
      expect((await move(planted.moveId)).stats).toMatchObject({ rowsCopied: 1 });
    });

    it('the run opens new lanes and goes on by itself', async () => {
      const planted = await plantMove(multi.env);
      await turn(planted.moveId);
      const { run, release } = await lose(planted, {});
      await release();
      expect(await run).toMatchObject({ state: 'copying', next: 'copy', ended: null });
      expect(eventsOf('db.move_lane_lost')).toMatchObject([{ losses: 1 }]);
      expect((await move(planted.moveId)).stats).toMatchObject({ rowsCopied: 1 });
    });
  });
});

// ---------- a horizon that cannot be trusted ----------

describe('the bulk copy begins again', () => {
  it.each([
    ['a raised epoch', 'epoch', {}],
    ['a horizon of 13 days ago', 'age', { fromAt: Date.now() - 13 * DAY }],
  ])('after %s, from ready too', async (_what, reason, copy) => {
    const { moveId, tenantId } = await plantCopied('ready', { passAt: Date.now(), ...copy });
    await unseenRecord(tenantId);
    if (reason === 'epoch') expect(await bumpFeedEpoch(tenantId, multi.env)).toBe(2);
    expect(await turn(moveId, { sliceMs: 0 })).toMatchObject({ state: 'copying', next: 'copy' });
    expect(eventsOf('db.move_copy_again')).toMatchObject([{ reason }]);
    const { cursor, stats } = await move(moveId);
    const saved = cursor.copy as Record<string, unknown>;
    expect(saved).toMatchObject({ epoch: reason === 'epoch' ? 2 : 1 });
    expect(Number(saved.fromAt)).toBeGreaterThan(Date.now() - MINUTE);
    expect(Object.keys(saved).sort()).toEqual(['epoch', 'from', 'fromAt', 'progress']);
    expect(stats).toMatchObject({ rounds: 0, tablesDone: 1 });
    await turn(moveId);
    expect(await rowsOf(side('b'), tenantId, RECORDS)).toHaveLength(1);
    expect(eventsOf('db.move_copy_again')).toHaveLength(1);
  });

  it('not for one of 11 days ago', async () => {
    const { moveId } = await plantCopied('ready', { fromAt: Date.now() - 11 * DAY });
    expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'round' });
  });
});

// ---------- rounds and online passes ----------

describe('the online pass', () => {
  it('past its limit it counts as not done: ready all the same, and tried again', async () => {
    const { moveId, tenantId } = await plantCopied('copying');
    await unseenRecord(tenantId);
    expect(await turn(moveId, {}, { passMs: 1 })).toMatchObject({ state: 'ready', error: null });
    expect(eventsOf('db.move_pass_stopped')).toHaveLength(1);
    expect((await move(moveId)).cursor.copy).not.toHaveProperty('passAt');
    expect(await rowsOf(side('b'), tenantId, RECORDS)).toEqual([]);
    await turn(moveId);
    expect(eventsOf('db.move_pass')).toMatchObject([{ repaired: [RECORDS] }]);
    expect((await move(moveId)).cursor.copy).toHaveProperty('passAt');
    expect(await rowsOf(side('b'), tenantId, RECORDS)).toHaveLength(1);
  });

  it('waits while the source is busy', async () => {
    const { moveId } = await plantCopied('copying');
    const busy = multi.main.connect('client');
    const [row] = await busy.unsafe('select pg_backend_pid() as pid');
    const query = busy.unsafe('select pg_sleep(60)').then(
      () => 'ended',
      () => 'cancelled',
    );
    let waits = 0;
    const sleep = async (): Promise<void> => {
      waits += 1;
      expect(eventsOf('db.move_pass')).toEqual([]);
      if (waits === 2) {
        multi.main.psql(`select pg_cancel_backend(${row?.pid})`);
        await query;
      }
    };
    await pollUntil(
      () =>
        multi.main.psql(`select state from pg_stat_activity where pid = ${row?.pid}`) === 'active',
    );
    const run = await turn(moveId, { throttle: { ...FAST, maxActive: 0, sleep } });
    expect(run).toMatchObject({ state: 'ready' });
    expect(waits).toBe(2);
    expect(eventsOf('db.move_pass')).toHaveLength(1);
  });

  it.each([
    ['7 hours ago: again', 7 * HOUR, 3 * DAY, 1],
    ['5 hours ago: not yet', 5 * HOUR, 3 * DAY, 0],
    ['before the last hour, in it: again', 1.5 * HOUR, 40 * MINUTE, 1],
    ['within the last hour: not again', 5 * MINUTE, 40 * MINUTE, 0],
  ])('the last one was %s', async (_what, ago, untilWindow, passes) => {
    const { moveId } = await plantCopied('ready', { passAt: Date.now() - ago });
    setWindow(moveId, untilWindow);
    await turn(moveId);
    expect(eventsOf('db.move_round')).toHaveLength(1);
    expect(eventsOf('db.move_pass')).toHaveLength(passes);
  });
});

const setWindow = (moveId: string, ms: number): string =>
  multi.platform.psql(
    `update platform.tenant_moves set window_at = now() + interval '${Math.round(ms)} ms'
      where id = '${moveId}'`,
  );

describe('a move that is ready', () => {
  it('has a round every 10 minutes until 2 minutes before the window, which needs its notice', async () => {
    const { moveId } = await plantCopied('ready', { passAt: Date.now() });
    setWindow(moveId, 25 * MINUTE);
    let slept = 0;
    const waits: number[] = [];
    const run = await turn(moveId, {
      wait: true,
      clock: () => Date.now() + slept,
      sleep: async (ms) => {
        waits.push(Math.round(ms / MINUTE));
        slept += ms;
      },
    });
    const { stats } = await move(moveId);
    expect(run).toMatchObject({ state: 'ready', next: 'window', ended: null });
    // Nobody was told of this window (window.test.ts), so the run ends at its time.
    expect(run.error).toBe('notice_missing');
    expect(waits).toEqual([10, 10, 5]);
    expect(stats.rounds).toBe(3);
  });

  it('leaves the last 2 minutes to the window', async () => {
    const { moveId } = await plantCopied('ready');
    setWindow(moveId, MINUTE);
    const { windowAt: at } = await move(moveId);
    expect(await turn(moveId)).toMatchObject({ state: 'ready', next: 'window', at });
    expect((await move(moveId)).stats).toEqual({});
  });
});

// ---------- the environment and its secrets ----------

describe('the environment of a run', () => {
  it('a target with a reporting copy needs the URLs of the client: refused at the start', async () => {
    const { moveId, tenantId } = await plantMove(multi.env);
    const env: Env = {
      ...multi.env,
      REPORTING_TENANT_DATABASE_URL_B: 'postgres://erp_client:Hidden_4d@localhost:1/copy',
    };
    delete env.CLIENT_PLATFORM_DATABASE_URL;
    delete env.CLIENT_TENANT_DATABASE_URL;
    const run = await turn(moveId, { env });
    const variables = ['CLIENT_PLATFORM_DATABASE_URL', 'CLIENT_TENANT_DATABASE_URL'];
    expect(run).toMatchObject({ state: 'scheduled', next: 'start', error: 'client_urls_missing' });
    expect(run.refusals).toMatchObject([{ code: 'client_urls_missing', detail: variables }]);
    expect(eventsOf('db.move_env_missing')).toMatchObject([{ variables }]);
    expect(inspect([run, lines], { depth: 9 })).not.toContain('Hidden_4d');
    expect(await hosted('b', tenantId)).toBeNull();
    // The plain names serve every role.
    env.PLATFORM_DATABASE_URL = multi.env.CLIENT_PLATFORM_DATABASE_URL;
    env.TENANT_DATABASE_URL = multi.env.CLIENT_TENANT_DATABASE_URL;
    expect(await turn(moveId, { env })).toMatchObject({ state: 'copying', error: null });
  });

  it('a password changed while its old credential is kept: the lanes open', async () => {
    const { moveId } = await plantMove(multi.env);
    const { MIGRATOR_TENANT_DATABASE_URL_B: right, ...rest } = multi.env;
    const env: Env = {
      ...rest,
      DATABASE_SECRET_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    };
    const seal = (url: string): void => {
      const sealed = sealSecret(url, credentialAad('b', 'migrator'), loadSecretKeys(env));
      sql(
        'platform',
        `insert into platform.database_credentials (database_id, role, sealed, key_id)
         values ('b', 'migrator', '${sealed}', 'k1')
         on conflict (database_id, role) do update set sealed = excluded.sealed`,
      )();
    };
    onTestFinished(() => void sql('platform', 'delete from platform.database_credentials')());
    const old = new URL(right as string);
    old.password = 'Old_5e2';
    seal(old.toString());
    expect(await databaseUrl('b', 'migrator', env)).toBe(old.toString());
    seal(right as string);
    expect(await turn(moveId, { env })).toMatchObject({ state: 'copying', error: null });
  });

  it('a host whose name is not found for a moment does not end the run', async () => {
    const { moveId } = await plantMove(multi.env);
    const name = 'MIGRATOR_TENANT_DATABASE_URL_B';
    const right = multi.env[name] as string;
    const away = new URL(right);
    away.hostname = 'database.invalid';
    const env: Env = { ...multi.env, [name]: away.toString() };
    const run = await turn(moveId, {
      env,
      log: (line) => {
        lines.push(line);
        if (line.startsWith('db.move_lane_lost')) env[name] = right;
      },
    });
    expect(run).toMatchObject({ state: 'copying', error: null });
    expect(eventsOf('db.move_lane_lost')).toMatchObject([{ losses: 1 }]);
  });

  it.each(['MIGRATOR_TENANT_DATABASE_URL_B', 'MIGRATOR_PLATFORM_DATABASE_URL'])(
    'a wrong password in %s is in no error, no line and no column',
    async (name) => {
      const { moveId } = await plantMove(multi.env);
      const url = new URL(multi.env[name] as string);
      url.password = 'Hidden_9b1';
      const failure = await turn(moveId, { env: { ...multi.env, [name]: url.toString() } }).then(
        () => 'it did not fail',
        (error: unknown) => error,
      );
      expect(failure).toMatchObject({ code: '28P01' });
      const { state, error } = await move(moveId);
      expect(state).toBe('scheduled');
      expect(error).toBe(name.includes('TENANT') ? '28P01' : null);
      const text = inspect([failure, lines, error], { showHidden: true, depth: 9 });
      expect(text).not.toContain('Hidden_9b1');
      expect(text).not.toMatch(/postgres(ql)?:\/\//);
    },
  );
});
