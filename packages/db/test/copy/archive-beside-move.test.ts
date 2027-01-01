// TS6DS11d (docs/design/part-30.md 2.21, part-11.md 2.16): the archive of old audit months beside the
// move of a tenant, with the runner of a move, the copy of the lifecycle tick, the owner's drop and the
// deletion as they are, on three databases of this file. A run waits while a tenant moves from or to its
// database, the end of a move waits for a run that has counted the tenant's rows there, and no order of
// the two waits for ever. Each case has a month of its own, 14 months old or older; after it every audit
// row that was planted is in one live table or in a retained file, once.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DATABASE_MOVE_FAILED_RULE } from '../../../server-admin/src/databases/alert-rules.ts';
import {
  createArchiveSlice,
  createRetainedExpiry,
} from '../../../server-admin/src/lifecycle/archive.ts';
import { archiveLook } from '../../../server-admin/src/lifecycle/archive-look.ts';
import {
  createDeleteRunner,
  DELETE_MOVE_WAIT_MS,
} from '../../../server-admin/src/lifecycle/delete.ts';
import { createOperation } from '../../../server-admin/src/lifecycle/operations.ts';
import { type OpsStore, opsStore } from '../../../server-admin/src/lifecycle/ops-store.ts';
import { runOperationInline } from '../../../server-admin/src/lifecycle/tick.ts';
import {
  operationRow,
  registered,
  retainedLines,
  setStatus,
  stubStores,
} from '../../../server-admin/test/lifecycle/delete-support.ts';
import { finishArchiveRuns, type LookAtArchive, retryArchiveRun } from '../../src/archive-drop.ts';
import type { MoveState, SqlRunner } from '../../src/contract.ts';
import { ABORT_POINTS, CLEAN_POINTS } from '../../src/copy/clean.ts';
import { abortMove, type MoveDeps, type MoveRun, runMove } from '../../src/copy/index.ts';
import { writeTenant } from '../../src/copy/session.ts';
import type { MovePoint } from '../../src/copy/window.ts';
import { maintainDatedPartsOn } from '../../src/dated-parts.ts';
import { newId } from '../../src/id.ts';
import { platformRunner } from '../../src/move-guard.ts';
import { endTenantPools } from '../../src/tenant-db.ts';
import { closeConnections, pollUntil, restoreProcessEnv } from '../../src/testing.ts';
import { idAt } from '../dated/parts-support.ts';
import { SCRATCH_TIMEOUT_MS } from '../dated/scratch.ts';
import { createMultiTenant } from '../multi.ts';
import { FAST, moveOf, plantReady, scratchMulti, setHosted, setMove } from './kit.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});

const multi = scratchMulti('archive');
const MINUTE = 60_000;
type Db = 'main' | 'b';
const DBS: readonly Db[] = ['main', 'b'];
const lanes = {} as Record<Db, SqlRunner>;

const NOW = new Date();
const monthStart = (k: number) =>
  new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + k, 1));
const nameOf = (k: number) => monthStart(k).toISOString().slice(0, 7);
const partOf = (k: number) => `tenant_time.audit_log_v2_y${nameOf(k).replace('-', 'm')}`;

/** The month of the case and the one before it; -14 is the youngest that is archived. */
let k = -12;
let part: string;
let earlier: string;

beforeAll(async () => {
  for (const [name, value] of Object.entries(multi.env)) vi.stubEnv(name, value as string);
  stubStores();
  for (const db of DBS) {
    lanes[db] = platformRunner(multi[db].connect());
    multi[db].psql(
      `insert into jobs.workers (id, kind, queues, started_at, seen_at)
       values ('${newId()}', 'worker', '{}', now(), now() + interval '1 day')`,
    );
    await maintainDatedPartsOn(multi[db].connect(), { from: monthStart(-90) });
  }
}, SCRATCH_TIMEOUT_MS);

beforeEach(() => {
  k -= 2;
  part = partOf(k);
  earlier = partOf(k - 1);
});

afterEach(() => {
  // What a case that failed left open would hold up the next one.
  multi.platform.psql(`delete from platform.archive_runs; delete from platform.tenant_moves`);
});

afterAll(async () => {
  await endTenantPools();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
}, SCRATCH_TIMEOUT_MS);

// ---------- rows ----------

const tenantIn = async (db: Db): Promise<string> =>
  (await createMultiTenant(multi.env, db)).tenantId;

/** `count` audit rows of the tenant in month `month` of one database; their ids. */
async function plant(db: Db, tenantId: string, count: number, month = k): Promise<string[]> {
  const at = new Date(monthStart(month).getTime() + 9 * 86_400_000).toISOString();
  const rows = await writeTenant(lanes[db], tenantId, (tx) =>
    tx.query<{ id: string }>(
      `insert into tenant.audit_log_v2 (tenant_id, id, at, action, object_kind, object_id)
       select $1::uuid, ${idAt('$2::timestamptz')}, $2::timestamptz, 'test.plant', 'test', g::text
         from generate_series(1, $3::int) g returning id::text as id`,
      [tenantId, at, count],
    ),
  );
  return rows.map(({ id }) => id);
}

/** The ids of the tenant's old audit rows in the live table of one database. */
const live = (db: Db, tenantId: string): string[] =>
  multi[db]
    .psql(
      `select id from tenant.audit_log_v2
        where tenant_id = '${tenantId}' and id < tenant_fn.uuid7_floor('${monthStart(-13).toISOString()}')`,
    )
    .split('\n')
    .filter(Boolean);
const attached = (db: Db, name = part): boolean =>
  multi[db].psql(`select to_regclass('${name}') is not null`) === 't';

/** The ids in the tenant's retained files. */
async function retained(tenantId: string): Promise<string[]> {
  const files = await registered(tenantId);
  const lines = await Promise.all(files.map((file) => retainedLines(file.object_key)));
  return lines.flat().map((line) => String(line.id));
}
/** Where each of the tenant's rows is: it is in no two places, and in none but these. */
async function expectOnce(tenantId: string, ids: string[], where: 'retained' | Db): Promise<void> {
  const found = {
    retained: await retained(tenantId),
    main: live('main', tenantId),
    b: live('b', tenantId),
  };
  const expected = { retained: [] as string[], main: [] as string[], b: [] as string[] };
  expected[where] = [...ids].sort();
  for (const list of Object.values(found)) list.sort();
  expect(found).toEqual(expected);
}

// ---------- runs ----------

/** The tenants a planted run says it has counted: no slice wrote their files. */
const planted = new Set<string>();
/** A run as the hourly part makes it, or with what it has counted. */
const plantRun = (db: Db, state = 'queued', expected: Record<string, number> = {}, name = part) => {
  for (const tenantId of Object.keys(expected)) planted.add(tenantId);
  return multi.platform.psql(
    `insert into platform.archive_runs
       (database_id, part, period_from, period_to, state, expected)
     values ('${db}', '${name}', to_date(right('${name}', 7), 'YYYY"m"MM'),
             to_date(right('${name}', 7), 'YYYY"m"MM') + interval '1 month', '${state}',
             '${JSON.stringify(expected)}')`,
  );
};
/** The file of a planted count, whose years are over: it is registered, and there is none to look for. */
const plantOldFile = (tenantId: string, rows: number) =>
  multi.platform.psql(
    `insert into platform.retained_archives
       (id, tenant_id, kind, source, object_key, period_from, period_to, rows, bytes, sha256,
        expires_at, removed_at)
     values ('${newId()}', '${tenantId}', 'audit', 'archive',
             'retained/${tenantId}/audit/${nameOf(k)}-archive.jsonl.gz',
             '${monthStart(k).toISOString()}', '${monthStart(k + 1).toISOString()}', ${rows}, 1,
             repeat('0', 64), now() - interval '2 days', now() - interval '1 day')`,
  );
const runOf = (db: Db, name = part): Record<string, unknown> =>
  JSON.parse(
    multi.platform.psql(
      `select json_build_object('state', state, 'expected', expected, 'cursor', cursor,
                                'code', error_code, 'free', lease_until is null)
         from platform.archive_runs where database_id = '${db}' and part = '${name}'`,
    ),
  );
/** One slice of the copy, as a tick makes it. */
const slice = () =>
  createArchiveSlice({ rest: async () => {} })({
    now: new Date(),
    left: () => MINUTE,
    cursorPrefix: 'archive_move',
  });
const NOTHING = { ran: false, units: 0 };
/** The look for the files of a month in the ops store, but for those of planted counts. */
const look: LookAtArchive = ({ expected, ...month }, query) => {
  const copied = Object.entries(expected).filter(([tenantId]) => !planted.has(tenantId));
  return archiveLook()({ ...month, expected: Object.fromEntries(copied) }, query);
};
const finish = (looking = look) => finishArchiveRuns({ env: multi.env, look: looking });
const waits = (db: Db, name = part) => ({
  databaseId: db,
  part: name,
  outcome: 'waits',
  for: 'move',
});
const dropped = (db: Db, rows: number, name = part) => ({
  databaseId: db,
  part: name,
  outcome: 'dropped',
  rows,
});

// ---------- moves ----------

/** The row of a move of which nobody had to be told; its window is three days away. */
async function planMove(tenantId: string, back = false, state = 'scheduled'): Promise<string> {
  const id = newId();
  const [from, to] = back ? ['b', 'main'] : ['main', 'b'];
  multi.platform.psql(
    `insert into platform.tenant_moves
       (id, tenant_id, from_database_id, to_database_id, window_at, notice_hours, reason, state)
     values ('${id}', '${tenantId}', '${from}', '${to}', now() + interval '3 days', 0, 'a test',
             '${state}')`,
  );
  return id;
}
const depsOf = (deps: MoveDeps): MoveDeps => ({
  env: multi.env,
  throttle: FAST,
  rebuildPointers: async () => {},
  log: () => {},
  wait: false,
  ...deps,
});
const drive = (id: string, deps: MoveDeps = {}, at?: (point: MovePoint) => Promise<unknown>) =>
  runMove(id, depsOf(deps), at ? { at } : {});
async function driveTo(id: string, state: MoveState): Promise<void> {
  for (let turns = 0; turns < 12; turns++) {
    const run: MoveRun = await drive(id);
    expect(run).toMatchObject({ error: null, refusals: [] });
    if (run.state === state) return;
  }
  throw new Error(`the move did not become ${state}`);
}
/**
 * A tenant of `main` with a move whose copy is made by its last round (`plantReady`): as scheduled
 * until `begin`. The cases about the copy itself take a move from its start with `planMove`.
 */
async function plannedCopy(): Promise<{ moving: string; id: string }> {
  const { tenantId, moveId } = await plantReady(multi.env);
  await setMove(multi.env, moveId, `state = 'scheduled'`);
  return { moving: tenantId, id: moveId };
}
const begin = (id: string) => setMove(multi.env, id, `state = 'ready'`);
/** Through the window; the switch was 5 minutes ago, so a deletion need not wait for that. */
async function switchNow(id: string): Promise<void> {
  const clock = () => Date.now() - 5 * MINUTE;
  expect(await drive(id, { now: true, clock })).toMatchObject({ state: 'switched', error: null });
}
/** The seven days are over. */
const cleanupDue = (id: string) => setMove(multi.env, id, `cleanup_after = now()`);
const DONE = { state: 'done', error: null };
/** The answer of a cleaning that waits for a run: the watch comes back to it by itself. */
const HELD = {
  state: 'switched',
  error: 'archive_run_open',
  next: 'finish',
  at: expect.any(Date),
  refusals: [],
};

// ---------- the cases ----------

describe('a run of the source and one of the target', () => {
  it('wait for the move, and archive the month after its switch and cleaning', async () => {
    const { moving, id } = await plannedCopy();
    const [stays, other] = [await tenantIn('main'), await tenantIn('b')];
    const ids = await plant('main', moving, 3);
    const [stayed, others] = [await plant('main', stays, 2), await plant('b', other, 1)];
    await begin(id);
    // As the hourly part makes them, in the target for the month that the move has made there as well.
    for (const db of DBS) plantRun(db);
    expect(await slice()).toEqual(NOTHING);
    // A run of the target that waits for the move does not keep its window from opening.
    await switchNow(id);
    expect(live('b', moving).sort()).toEqual([...ids].sort());
    expect(await slice()).toEqual(NOTHING);
    for (const db of DBS) expect(runOf(db)).toMatchObject({ state: 'queued', expected: {} });
    await cleanupDue(id);
    expect(await drive(id)).toMatchObject(DONE);

    for (const _ of DBS) expect(await slice()).toMatchObject({ ran: true, detail: { copied: 1 } });
    expect(runOf('main')).toMatchObject({ state: 'copied', expected: { [stays]: 2 } });
    expect(runOf('b')).toMatchObject({ state: 'copied', expected: { [moving]: 3, [other]: 1 } });
    expect(await finish()).toEqual([dropped('b', 4), dropped('main', 2)]);
    for (const db of DBS) expect(attached(db)).toBe(false);
    await expectOnce(moving, ids, 'retained');
    await expectOnce(stays, stayed, 'retained');
    await expectOnce(other, others, 'retained');
  }, 15_000);

  it('that were copied before the move wait in the drop, and end after its abort', async () => {
    const [moving, other] = [await tenantIn('main'), await tenantIn('b')];
    const ids = await plant('main', moving, 3);
    await plant('b', other, 1);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    const id = await planMove(moving);
    expect(await drive(id)).toMatchObject({ state: 'copying', error: null });
    plantRun('b', 'copied', { [other]: 1 });
    await driveTo(id, 'ready');
    expect(live('b', moving)).toHaveLength(3);
    // The mark of a run whose process ended in its drop stays.
    multi.platform.psql(
      `update platform.archive_runs set cursor = '{"dropping": true}' where database_id = 'main'`,
    );
    expect(await finish()).toEqual([waits('b'), waits('main')]);
    expect(runOf('b')).toMatchObject({ state: 'copied', cursor: {}, free: true });
    expect(runOf('main')).toMatchObject({
      state: 'copied',
      cursor: { dropping: true },
      free: true,
    });
    for (const db of DBS) expect(attached(db)).toBe(true);

    expect(await abortMove(id, depsOf({}))).toMatchObject({ state: 'aborted', error: null });
    expect(await finish()).toEqual([dropped('b', 1), dropped('main', 3)]);
    await expectOnce(moving, ids, 'retained');
  }, 15_000);

  it('are not refused because of a move that began after the look at the moves', async () => {
    const [arriving, stays] = [await tenantIn('b'), await tenantIn('main')];
    await plant('main', stays, 2);
    for (const mark of [{}, { dropping: true }]) {
      plantRun('main', 'copied', { [stays]: 2 });
      multi.platform.psql(`update platform.archive_runs set cursor = '${JSON.stringify(mark)}'`);
      // A reader keeps the drop from its count, until a copy has brought a row.
      const answer = await multi.main.connect().begin(async (reader) => {
        await reader.unsafe(`lock table ${part} in access share mode`);
        const finished = finish();
        await pollUntil(async () => 'dropping' in (runOf('main').cursor as object));
        await planMove(arriving, true, 'copying');
        // A lock of the part in share mode is not wanted yet: the drop waits for the reader first.
        return { finished, count: plant('main', arriving, 1) };
      });
      await answer.count;
      expect(await answer.finished).toEqual([waits('main')]);
      expect(runOf('main')).toMatchObject({ state: 'copied', cursor: mark, free: true });
      multi.platform.psql(`delete from platform.archive_runs; delete from platform.tenant_moves`);
    }
    expect(attached('main')).toBe(true);
  }, 15_000);

  it('are not dropped when a move begins to copy while their files are looked for', async () => {
    const [arriving, stays] = [await tenantIn('b'), await tenantIn('main')];
    const ids = await plant('main', stays, 2);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    let looks = 0;
    const beginsMeanwhile: LookAtArchive = async (month, query) => {
      looks += 1;
      await planMove(arriving, true, 'copying');
      return look(month, query);
    };
    // The part holds what the run has counted, so nothing but the move itself can hold it back.
    expect(await finish(beginsMeanwhile)).toEqual([waits('main')]);
    expect(runOf('main')).toMatchObject({ state: 'copied', cursor: {}, free: true });
    expect(attached('main')).toBe(true);
    // The move is over: the next command drops the part.
    multi.platform.psql('delete from platform.tenant_moves');
    expect(await finish()).toEqual([dropped('main', 2)]);
    expect(looks).toBe(1);
    await expectOnce(stays, ids, 'retained');
  }, 15_000);

  it('of the source that drops its part just as the move begins to copy loses no row: the window takes the copied ones away', async () => {
    const moving = await tenantIn('main');
    const ids = await plant('main', moving, 3);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    const id = await planMove(moving);
    await driveTo(id, 'ready');
    expect(live('b', moving)).toHaveLength(3);
    // The drop looked at the moves before this one began to copy, and its count is right: nothing stops it.
    await setMove(multi.env, id, `state = 'scheduled'`);
    expect(await finish()).toEqual([dropped('main', 3)]);
    await setMove(multi.env, id, `state = 'ready'`);
    // The copies differ now; the check of the window makes the target as the source is.
    await switchNow(id);
    await expectOnce(moving, ids, 'retained');
  }, 15_000);
});

describe('the check of the archived months', () => {
  // What keeps a run of the target from ever naming a tenant that is on its way there: no move begins
  // beside a run for a month of the tenant, whatever its state.
  it.each(['queued', 'running', 'copied', 'done', 'failed'])(
    'ends a move at its start beside a %s run of the target for a month of the tenant',
    async (state) => {
      const moving = await tenantIn('main');
      const ids = await plant('main', moving, 1);
      plantRun('b', state);
      const id = await planMove(moving);
      expect(await drive(id)).toMatchObject({ state: 'failed', error: 'archived_month' });
      await expectOnce(moving, ids, 'main');
    },
  );

  it('holds a move that has begun only for a run that has ended', async () => {
    const moving = await tenantIn('main');
    await plant('main', moving, 1);
    const id = await planMove(moving);
    await driveTo(id, 'ready');
    const asked = () => drive(id, { now: true, clock: () => Date.now() - 5 * MINUTE });
    for (const state of ['done', 'failed']) {
      plantRun('b', state);
      expect(await asked()).toMatchObject({ state: 'ready', error: 'archived_month' });
      multi.platform.psql(`delete from platform.archive_runs`);
    }
    // One that the hourly part has made for the part of the move waits for the move, not the move for it.
    plantRun('b', 'queued');
    expect(await asked()).toMatchObject({ state: 'switched', error: null });
  }, 15_000);
});

describe('no wait in a circle', () => {
  /** A tenant whose rows a run of `main` has counted, switched to `b` since; its cleaning is due. */
  async function countedAndSwitched() {
    const { moving, id } = await plannedCopy();
    const stays = await tenantIn('main');
    const ids = await plant('main', moving, 3);
    await plant('main', stays, 2);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    await begin(id);
    expect(await finish()).toEqual([waits('main')]);
    await switchNow(id);
    return { moving, stays, ids, id };
  }

  it('a copied run holds the cleaning back, ends beside the switched move, and the cleaning follows', async () => {
    const { moving, ids, id } = await countedAndSwitched();
    await cleanupDue(id);
    const before = Date.now();
    const held = await drive(id);
    expect(held).toMatchObject(HELD);
    expect(held.at?.getTime()).toBeGreaterThan(before);
    expect(live('main', moving)).toHaveLength(3);
    expect(await finish()).toEqual([dropped('main', 5)]);
    expect(await drive(id)).toMatchObject(DONE);
    // Its file is whole and it still lives in the target, whose own run writes the file anew.
    expect((await retained(moving)).sort()).toEqual([...ids].sort());
    expect(live('b', moving).sort()).toEqual([...ids].sort());
    plantRun('b');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    expect(await finish()).toEqual([dropped('b', 3)]);
    await expectOnce(moving, ids, 'retained');
  }, 15_000);

  it('nor with the deletion of the tenant, which waits for the move and then ends', async () => {
    const { moving, ids, id } = await countedAndSwitched();
    const runner = createDeleteRunner({ onlyTables: ['user_roles'], cancelSubscriptions: false });
    const run = (operationId: string, later = 0) =>
      runOperationInline(operationId, MINUTE, {
        now: new Date(Date.now() + later),
        clock: () => 0,
        seams: { runners: { delete: runner } },
      });
    await setStatus(moving, 'closed');
    const op = await createOperation(moving, 'delete');
    // One that has not asked the move to end yet is waited for no more than the one that waits.
    expect(await run(op.id)).toBe('queued');
    expect((await operationRow(op.id))?.progress).toMatchObject({ waiting: 'move_open' });
    expect(await drive(id)).toMatchObject(HELD);
    expect(await run(op.id, DELETE_MOVE_WAIT_MS + MINUTE)).toBe('queued');
    expect(await finish()).toEqual([dropped('main', 5)]);
    expect(await drive(id)).toMatchObject(DONE);
    const file = (await registered(moving)).find((f) => f.source === 'archive');
    expect(await run(op.id, 3 * DELETE_MOVE_WAIT_MS)).toBe('done');
    const kept = (await retainedLines(String(file?.object_key))).map((line) => String(line.id));
    expect(kept.sort()).toEqual([...ids].sort());
    for (const db of DBS) expect(live(db, moving)).toEqual([]);
  }, 15_000);

  it('a deletion past its line, and one of a tenant that does not move, are waited for', async () => {
    const { moving, stays } = await countedAndSwitched();
    for (const [tenantId, cursor] of [
      [moving, { removalStartedAt: NOW.toISOString() }],
      [stays, {}],
    ] as const) {
      const op = newId();
      multi.platform.psql(
        `insert into platform.tenant_operations (id, tenant_id, kind, state, cursor)
         values ('${op}', '${tenantId}', 'delete', 'queued', '${JSON.stringify(cursor)}')`,
      );
      expect(await finish()).toEqual([{ ...waits('main'), for: 'deletion' }]);
      multi.platform.psql(`delete from platform.tenant_operations where id = '${op}'`);
    }
    expect(await finish()).toEqual([dropped('main', 5)]);
  }, 15_000);

  /** Two tenants that were switched, each counted by a run that does not name the other one. */
  it.each([
    ['of one database', false],
    ['of two databases, switched past each other', true],
  ])('two runs %s, each with the tenant whose cleaning it holds back', async (_, past) => {
    const [first, second] = [await tenantIn('main'), await tenantIn(past ? 'b' : 'main')];
    const home = past ? 'b' : 'main';
    await plant('main', first, 3);
    await plant(home, second, 2, k - 1);
    await planMove(first, false, 'switched');
    await planMove(second, past, 'switched');
    plantRun('main', 'copied', { [first]: 3 });
    plantRun(home, 'copied', { [second]: 2 }, earlier);
    const answers = await finish();
    expect(answers).toHaveLength(2);
    expect(answers).toEqual(
      expect.arrayContaining([dropped('main', 3), dropped(home, 2, earlier)]),
    );
  });

  it('a run with other rows than it counted waits while they are cleaned away, and no longer', async () => {
    const [named, cleaned] = [await tenantIn('main'), await tenantIn('main')];
    await plant('main', named, 3);
    const ids = await plant('main', cleaned, 1);
    await planMove(named, false, 'switched');
    const cleaning = await planMove(cleaned, false, 'cleaning');
    plantRun('main', 'copied', { [named]: 3 });
    expect(await finish()).toEqual([waits('main')]);
    expect(runOf('main')).toMatchObject({ state: 'copied', cursor: {}, free: true });
    await writeTenant(lanes.main, cleaned, (tx) =>
      tx.query('delete from tenant.audit_log_v2 where id = any($1::uuid[])', [ids]),
    );
    await setMove(multi.env, cleaning, `state = 'done'`);
    expect(await finish()).toEqual([dropped('main', 3)]);
  });
});

describe('a move of another tenant', () => {
  /** What the count of a run meets: a reader holds the drop back from it until `meanwhile` is over. */
  const finishAround = async (meanwhile: () => Promise<unknown>) => {
    const answer = await multi.main.connect().begin(async (reader) => {
      await reader.unsafe(`lock table ${part} in access share mode`);
      const finished = finish();
      await pollUntil(async () => 'dropping' in (runOf('main').cursor as object));
      return { finished, after: meanwhile() };
    });
    await answer.after;
    return answer.finished;
  };

  it.each([
    ['cleaned from its database', 'done', false],
    ['given up on its way there', 'aborted', true],
  ])(
    'that was %s while the run counted (%s) explains other rows, once',
    async (_, end, back) => {
      const [named, other] = [await tenantIn('main'), await tenantIn(back ? 'b' : 'main')];
      await plant('main', named, 3);
      // Without a switched tenant that needs it the run would not come to its count at all.
      await planMove(named, false, 'switched');
      plantRun('main', 'copied', { [named]: 3 });
      // Its rows are committed only while the count waits for them: they are there, and then the move is over.
      const answers = await finishAround(async () => {
        await plant('main', other, 1);
        await planMove(other, back, end);
      });
      expect(answers).toEqual([waits('main')]);
      expect(runOf('main')).toMatchObject({ state: 'copied', cursor: {}, free: true });
      // Rows that are still there after that end are no longer explained by it.
      expect(await finish()).toMatchObject([{ outcome: 'refused', code: 'unexpected_rows' }]);
      expect(live('main', named)).toHaveLength(3);
      expect(live('main', other)).toHaveLength(1);
    },
    15_000,
  );

  // The time of an end is the one of its statement, not of its commit. Nothing is lost by that: the
  // rows went before the statement began, so a run claimed after it counts none of them.
  it('whose end was written before the claim and committed after it leaves nothing to explain', async () => {
    const named = await tenantIn('main');
    await plant('main', named, 3);
    await planMove(named, false, 'switched');
    const { moving, id } = await plannedCopy();
    await plant('main', moving, 1);
    await begin(id);
    await switchNow(id);
    await cleanupDue(id);
    const platform = platformRunner(multi.platform.connect());
    const blocker = platformRunner(multi.platform.connect());
    let ending: Promise<MoveRun> | undefined;
    const atEnd = new Promise<void>((reached) => {
      ending = drive(id, {}, async (point) => {
        if (point !== 'state done') return;
        await blocker.query('begin');
        await blocker.query('select from platform.tenant_moves where id = $1::uuid for share', [
          id,
        ]);
        reached();
      });
    });
    await atEnd;
    try {
      await pollUntil(async () => {
        const [row] = await platform.query<{ waits: boolean }>(
          `select exists (select from pg_stat_activity
                           where datname = current_database() and wait_event_type = 'Lock'
                             and query like '%update platform.tenant_moves%') as waits`,
        );
        return row?.waits;
      });
      plantRun('main', 'copied', { [named]: 3 });
      const claims = await platform.query<{ at: Date }>('select now() as at');
      expect(await finish()).toEqual([dropped('main', 3)]);
      await blocker.query('commit');
      expect(await ending).toMatchObject(DONE);
      const ended = await moveOf(multi.env, id);
      expect(claims.map(({ at }) => at > ended.updatedAt)).toEqual([true]);
    } finally {
      await blocker.query('rollback');
      await ending;
    }
  }, 15_000);

  it('is ended in no longer transaction of the platform: none is open at any step', async () => {
    const platform = platformRunner(multi.platform.connect());
    const seen: string[] = [];
    const open: string[] = [];
    const look = async (point: MovePoint) => {
      seen.push(point);
      const rows = await platform.query(
        `select from pg_stat_activity where datname = current_database()
            and pid <> pg_backend_pid() and state like 'idle in transaction%'`,
      );
      if (rows.length > 0) open.push(point);
    };
    const [cleaned, given] = [await plannedCopy(), await plannedCopy()];
    for (const { moving } of [cleaned, given]) await plant('main', moving, 1);
    await begin(cleaned.id);
    await switchNow(cleaned.id);
    await cleanupDue(cleaned.id);
    expect(await drive(cleaned.id, {}, look)).toMatchObject(DONE);
    await begin(given.id);
    await setMove(multi.env, given.id, `cursor = '{"abort_requested": true}'`);
    expect(await drive(given.id, {}, look)).toMatchObject({ state: 'aborted', error: null });
    expect(seen).toEqual(expect.arrayContaining([...CLEAN_POINTS, ...ABORT_POINTS]));
    expect(open).toEqual([]);
  }, 15_000);

  it('that needs a person holds a run and the cleaning that waits for it, until it is ended; staff see both', async () => {
    const { moving, id } = await plannedCopy();
    const ids = await plant('main', moving, 3);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    await begin(id);
    await switchNow(id);
    await cleanupDue(id);
    const stuck = await planMove(await tenantIn('main'), false, 'ready');
    await setMove(multi.env, stuck, `error = 'verify_failed'`);
    expect(await finish()).toEqual([waits('main')]);
    expect(await drive(id)).toMatchObject(HELD);
    const told = await DATABASE_MOVE_FAILED_RULE.evaluate({ now: new Date() });
    expect(told.map((one) => one.key).sort()).toEqual(
      [id, stuck].map((move) => `database_move_failed:${move}`).sort(),
    );
    expect(live('main', moving)).toHaveLength(3);

    expect(await abortMove(stuck, depsOf({}))).toMatchObject({ state: 'aborted' });
    expect(await finish()).toEqual([dropped('main', 3)]);
    expect(await drive(id)).toMatchObject(DONE);
    expect((await retained(moving)).sort()).toEqual([...ids].sort());
  }, 15_000);
});

describe('two moves that are given up towards each other', () => {
  it('end, also with a run of each target that was put back after they had begun', async () => {
    const [there, back] = [await tenantIn('main'), await tenantIn('b')];
    const [thereIds, backIds] = [await plant('main', there, 3), await plant('b', back, 2)];
    const moves = [await planMove(there), await planMove(back, true)];
    for (const id of moves) await driveTo(id, 'ready');
    expect([live('b', there), live('main', back)].map((ids) => ids.length)).toEqual([3, 2]);
    // The worst that could be left: each run once named the tenant that is on its way to its database.
    plantRun('b', 'failed', { [there]: 3 });
    plantRun('main', 'failed', { [back]: 2 });
    for (const db of DBS) {
      expect(await retryArchiveRun({ env: multi.env, databaseId: db, part })).toBe(true);
      expect(runOf(db)).toMatchObject({ state: 'queued', expected: {}, cursor: {} });
    }
    // Neither begins beside them, so neither names a tenant again: before the aborts are asked for, and
    // after a runner that ended right then.
    expect(await slice()).toEqual(NOTHING);
    for (const id of moves) await setMove(multi.env, id, `cursor = '{"abort_requested": true}'`);
    expect(await slice()).toEqual(NOTHING);
    for (const id of moves) {
      expect(await drive(id)).toMatchObject({ state: 'aborted', error: null });
    }
    for (const _ of DBS) expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    expect(runOf('b')).toMatchObject({ expected: { [back]: 2 } });
    expect(runOf('main')).toMatchObject({ expected: { [there]: 3 } });
    expect(await finish()).toEqual([dropped('b', 2), dropped('main', 3)]);
    await expectOnce(there, thereIds, 'retained');
    await expectOnce(back, backIds, 'retained');
  }, 15_000);
});

describe('a tenant deleted between the run of the source and the one of the target', () => {
  it('has the month in both files, whole, and each goes by its own time', async () => {
    const { moving, id } = await plannedCopy();
    const ids = await plant('main', moving, 3);
    plantRun('main');
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    await begin(id);
    await switchNow(id);
    expect(await finish()).toEqual([dropped('main', 3)]);
    await cleanupDue(id);
    expect(await drive(id)).toMatchObject(DONE);
    // The run of the target is made, and has not looked yet.
    plantRun('b');
    await setStatus(moving, 'closed');
    const op = await createOperation(moving, 'delete');
    const runner = createDeleteRunner({ onlyTables: ['user_roles'], cancelSubscriptions: false });
    expect(
      await runOperationInline(op.id, MINUTE, {
        clock: () => 0,
        seams: { runners: { delete: runner } },
      }),
    ).toBe('done');
    const files = async () => {
      const out: Record<string, string[]> = {};
      const removed = multi.platform.psql(
        `select object_key from platform.retained_archives
          where tenant_id = '${moving}' and removed_at is not null`,
      );
      for (const file of await registered(moving)) {
        if (removed.includes(file.object_key)) continue;
        const rows = (await retainedLines(file.object_key)).map((line) => String(line.id));
        const old = rows.filter((row) => ids.includes(row)).sort();
        if (old.length > 0) out[file.source] = [...(out[file.source] ?? []), ...old];
      }
      return out;
    };
    const whole = [...ids].sort();
    expect(await files()).toEqual({ archive: whole, deletion: whole });
    for (const db of DBS) expect(live(db, moving)).toEqual([]);

    // The run of the target finds nobody, writes no file over the archive's, and drops the empty part.
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    expect(runOf('b')).toMatchObject({ state: 'copied', expected: {} });
    expect(await finish()).toEqual([dropped('b', 0)]);
    expect(await files()).toEqual({ archive: whole, deletion: whole });

    const expire = () =>
      createRetainedExpiry()({
        now: new Date(),
        left: () => MINUTE,
        cursorPrefix: 'archive_move',
        tenantIds: [moving],
      });
    for (const [source, stays] of [
      ['archive', { deletion: whole }],
      ['deletion', {}],
    ] as const) {
      multi.platform.psql(
        `update platform.retained_archives set expires_at = now() - interval '1 minute'
          where tenant_id = '${moving}' and source = '${source}'`,
      );
      expect(await expire()).toMatchObject({ ran: true });
      expect(await files()).toEqual(stays);
    }
  }, 15_000);
});

describe('a cleaning and an abort', () => {
  it('ask again before each table: what a run has counted meanwhile stays', async () => {
    const moving = await tenantIn('main');
    await plant('main', moving, 3);
    const id = await planMove(moving);
    await driveTo(id, 'ready');
    await switchNow(id);
    await cleanupDue(id);
    const tables: string[] = [];
    const held = await drive(id, {}, async (point) => {
      if (!point.startsWith('table ')) return;
      tables.push(point);
      if (tables.length === 2) plantRun('main', 'copied', { [moving]: 3 });
    });
    expect(held).toMatchObject({ ...HELD, state: 'cleaning' });
    expect(tables).toHaveLength(2);
    expect(live('main', moving)).toHaveLength(3);
    // The run ends beside it, and the cleaning goes on, without the code of the wait.
    expect(await drive(id)).toMatchObject({ ...HELD, state: 'cleaning' });
    expect(await finish()).toEqual([dropped('main', 3)]);
    let error: string | null = 'none';
    const done = await drive(id, {}, async (point) => {
      if (point === 'source emptied') ({ error } = await moveOf(multi.env, id));
    });
    expect(done).toMatchObject(DONE);
    expect(error).toBeNull();
  }, 15_000);

  it('a run that lost counted rows to a cleaning is refused, and holds nothing up', async () => {
    const moving = await tenantIn('main');
    await plant('main', moving, 1);
    await setHosted(multi.env, moving, 'moved', 'active');
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${moving}'`);
    const id = await planMove(moving, false, 'cleaning');
    plantRun('main', 'copied', { [moving]: 3 });
    expect(await drive(id)).toMatchObject({ state: 'cleaning', error: 'archive_run_open' });
    expect(await finish()).toMatchObject([{ outcome: 'refused', code: 'unexpected_rows' }]);
    expect(attached('main')).toBe(true);
    expect(await drive(id)).toMatchObject(DONE);
  }, 15_000);

  it.each(['running', 'copied'])(
    'an abort leaves the target to a %s run that names the tenant',
    async (state) => {
      const moving = await tenantIn('main');
      const ids = await plant('main', moving, 3);
      const id = await planMove(moving);
      await driveTo(id, 'ready');
      plantRun('b', state, { [moving]: 2 });
      plantOldFile(moving, 2);
      const asked = {
        state: 'ready',
        error: 'archive_run_open',
        next: 'abort',
        at: expect.any(Date),
      };
      expect(await abortMove(id, depsOf({}))).toMatchObject(asked);
      expect(live('b', moving)).toHaveLength(3);
      // The run goes on beside the move that waits for it, and ends as its count says.
      if (state === 'running') expect(await slice()).toMatchObject({ detail: { copied: 1 } });
      expect(await finish()).toMatchObject([{ outcome: 'refused', code: 'unexpected_rows' }]);
      expect(await drive(id)).toMatchObject({ state: 'aborted', error: null });
      // The planted file is none to read.
      multi.platform.psql(
        `delete from platform.retained_archives where tenant_id = '${moving}' and removed_at is not null`,
      );
      await expectOnce(moving, ids, 'main');
    },
    15_000,
  );

  it('do not wait for a run that has ended, that has not begun or that does not name the tenant', async () => {
    const [moving, stays] = [await tenantIn('main'), await tenantIn('main')];
    await plant('main', moving, 1);
    const id = await planMove(moving);
    await driveTo(id, 'ready');
    await switchNow(id);
    await cleanupDue(id);
    plantRun('main', 'failed', { [moving]: 1 });
    plantRun('main', 'done', { [moving]: 1 }, earlier);
    plantRun('main', 'copied', { [stays]: 1 }, partOf(k - 2));
    plantRun('main', 'queued', {}, partOf(k - 3));
    plantRun('b', 'copied', { [moving]: 1 });
    expect(await drive(id)).toMatchObject(DONE);
  }, 15_000);
});

describe('the copy of a run', () => {
  it('that holds a cleaning back goes on after the switch, also for tenants that were switched away', async () => {
    const moveIds = new Map<string, string>();
    for (let n = 0; n < 2; n++) {
      const { moving, id } = await plannedCopy();
      moveIds.set(moving, id);
    }
    // In the order of their ids, which is that of the walk.
    const [open, later] = [...moveIds.keys()].sort() as [string, string];
    const ids = new Map<string, string[]>();
    for (const [n, t] of [open, later].entries()) ids.set(t, await plant('main', t, n + 3));
    plantRun('main');
    // The slice ends in the file of the first tenant.
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    let pages = 0;
    const stopped = await createArchiveSlice({
      pageSize: 1,
      rest: async () => {},
      store: () => ({
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          if (key.includes(open)) pages += 1;
        },
      }),
    })({
      now: new Date(),
      left: () => (pages > 0 ? 0 : MINUTE),
      cursorPrefix: 'archive_move',
    });
    expect(stopped.detail).toMatchObject({ stopped: 'budget' });
    expect(runOf('main')).toMatchObject({
      state: 'running',
      expected: {},
      cursor: { tenant: open },
    });
    const moves = [open, later].map((tenantId) => moveIds.get(tenantId) as string);
    for (const id of moves) {
      await begin(id);
      expect(await slice()).toEqual(NOTHING);
    }
    await switchNow(moves[0] as string);
    await cleanupDue(moves[0] as string);
    // The open file names its tenant as well; the second move is still before its switch.
    expect(await drive(moves[0] as string)).toMatchObject(HELD);
    expect(await slice()).toEqual(NOTHING);
    await switchNow(moves[1] as string);
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    expect(runOf('main')).toMatchObject({
      state: 'copied',
      expected: { [open]: 3, [later]: 4 },
    });
    expect(await finish()).toEqual([dropped('main', 7)]);
    for (const [tenantId, rows] of ids) {
      expect((await retained(tenantId)).sort()).toEqual([...rows].sort());
    }
    await cleanupDue(moves[1] as string);
    for (const id of moves) expect(await drive(id)).toMatchObject(DONE);
  }, 15_000);

  it('names a tenant that has a move before it reads a row of it, so a cleaning that begins meanwhile waits', async () => {
    const { moving, id } = await plannedCopy();
    const ids = await plant('main', moving, 3);
    plantRun('main');
    // The slice has looked at the tenant and reads its first page; the move goes through to its cleaning.
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    let met = false;
    let named: unknown;
    let cleaning: MoveRun | undefined;
    const copied = await createArchiveSlice({
      rest: async () => {},
      store: () => ({
        ...inner,
        async stat(key) {
          if (!met && key.includes(moving)) {
            met = true;
            named = runOf('main');
            await begin(id);
            await switchNow(id);
            await cleanupDue(id);
            cleaning = await drive(id);
          }
          return inner.stat(key);
        },
      }),
    })({ now: new Date(), left: () => MINUTE, cursorPrefix: 'archive_move' });
    // Before a byte of its file was written, and with nothing counted yet.
    expect(named).toMatchObject({ state: 'running', expected: {}, cursor: { tenant: moving } });
    expect(cleaning).toMatchObject(HELD);
    expect(live('main', moving)).toHaveLength(3);
    expect(copied).toMatchObject({ detail: { copied: 1 } });
    expect(runOf('main')).toMatchObject({ state: 'copied', expected: { [moving]: 3 } });
    expect(await finish()).toEqual([dropped('main', 3)]);
    expect(await drive(id)).toMatchObject(DONE);
    expect((await retained(moving)).sort()).toEqual([...ids].sort());
    expect(live('b', moving).sort()).toEqual([...ids].sort());
    expect(live('main', moving)).toEqual([]);
  }, 15_000);

  it('neither names nor counts a tenant whose cleaning began after the tenants were listed', async () => {
    const [open, later] = [await tenantIn('main'), await tenantIn('main')].sort() as [
      string,
      string,
    ];
    await plant('main', open, 2);
    const gone = await plant('main', later, 1);
    await planMove(open, false, 'switched');
    const cleaned = await planMove(later, false, 'switched');
    multi.platform.psql(`update platform.tenants set database_id = 'b' where id = '${later}'`);
    // A run that the first move needs, so it goes on beside both.
    plantRun('main', 'running');
    multi.platform.psql(
      `update platform.archive_runs set cursor = '{"tenant": "${open}", "attempt": 1}'`,
    );
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    let begun = false;
    const copied = await createArchiveSlice({
      rest: async () => {},
      store: () => ({
        ...inner,
        async writePending(key, position, bytes) {
          await inner.writePending(key, position, bytes);
          if (begun) return;
          begun = true;
          await setMove(multi.env, cleaned, `state = 'cleaning'`);
        },
      }),
    })({ now: new Date(), left: () => MINUTE, cursorPrefix: 'archive_move' });
    expect(begun).toBe(true);
    expect(copied).toMatchObject({ units: 1, detail: { copied: 1 } });
    expect(runOf('main')).toMatchObject({ state: 'copied', expected: { [open]: 2 }, cursor: {} });
    expect(runOf('main').expected).not.toHaveProperty(later);
    expect(await retained(later)).toEqual([]);
    // Its rows are still in the part: the drop waits until the cleaning has taken them.
    expect(await finish()).toEqual([waits('main')]);
    await writeTenant(lanes.main, later, (tx) =>
      tx.query('delete from tenant.audit_log_v2 where id = any($1::uuid[])', [gone]),
    );
    await setMove(multi.env, cleaned, `state = 'done'`);
    expect(await finish()).toEqual([dropped('main', 2)]);
    multi.platform.psql(`update platform.tenants set database_id = 'main' where id = '${later}'`);
  }, 15_000);

  // A run of code that gave copies no number names the tenant in its cursor and starts again, and gives
  // that name up before its first tenant is looked at. The move of the tenant has switched it already.
  const begunBefore = (moving: string, expected: Record<string, number> = {}): void => {
    plantRun('main', 'running', expected);
    multi.platform.psql(`update platform.archive_runs set cursor = '{"tenant": "${moving}"}'`);
  };
  async function switchedAway() {
    const { moving, id } = await plannedCopy();
    const ids = await plant('main', moving, 3);
    await begin(id);
    await switchNow(id);
    await cleanupDue(id);
    return { moving, ids, id };
  }

  it('that starts again beside the switched move of the tenant it named lets go of it, and then waits itself', async () => {
    const { moving, ids, id } = await switchedAway();
    begunBefore(moving);
    expect(await slice()).toMatchObject({ units: 0, detail: { rows: 0, stopped: 'move' } });
    expect(runOf('main')).toMatchObject({
      state: 'running',
      expected: {},
      cursor: { tenant: null, file: null, attempt: 2 },
      free: true,
    });
    expect(await retained(moving)).toEqual([]);
    // The run stands still while the old copy is there, and no name of it holds the cleaning back.
    expect(await slice()).toEqual(NOTHING);
    expect(await finish()).toEqual([]);
    expect(live('main', moving)).toHaveLength(3);
    expect(await drive(id)).toMatchObject(DONE);
    expect(await slice()).toMatchObject({ detail: { copied: 1 } });
    expect(runOf('main')).toMatchObject({ state: 'copied', expected: {} });
    expect(await finish()).toEqual([dropped('main', 0)]);
    await expectOnce(moving, ids, 'b');
  }, 15_000);

  it('that starts again and goes on for another move names and counts the tenant anew, and its cleaning waits', async () => {
    const { moving, ids, id } = await switchedAway();
    const other = await tenantIn('main');
    await plant('main', other, 2);
    await planMove(other, false, 'switched');
    begunBefore(moving, { [other]: 2 });
    expect(await slice()).toMatchObject({ units: 2, detail: { rows: 5, copied: 1 } });
    expect(runOf('main')).toMatchObject({
      state: 'copied',
      expected: { [moving]: 3, [other]: 2 },
      cursor: { attempt: 2 },
    });
    expect(await drive(id)).toMatchObject(HELD);
    expect(live('main', moving)).toHaveLength(3);
    expect(await finish()).toEqual([dropped('main', 5)]);
    expect(await drive(id)).toMatchObject(DONE);
    expect((await retained(moving)).sort()).toEqual([...ids].sort());
    expect(live('b', moving).sort()).toEqual([...ids].sort());
  }, 15_000);

  it('does not name a tenant without a move: its copy costs no write of its own', async () => {
    const [first, second] = [await tenantIn('main'), await tenantIn('main')];
    await plant('main', first, 1);
    await plant('main', second, 1);
    plantRun('main');
    const inner = opsStore() as Extract<OpsStore, { kind: 'local' }>;
    // The run's row when the copy of each tenant asks the store for the first time.
    const cursors = new Map<string, unknown>();
    const copied = await createArchiveSlice({
      rest: async () => {},
      store: () => ({
        ...inner,
        async stat(key) {
          const tenantId = [first, second].find((id) => key.includes(id));
          if (tenantId && !cursors.has(tenantId)) cursors.set(tenantId, runOf('main').cursor);
          return inner.stat(key);
        },
      }),
    })({ now: new Date(), left: () => MINUTE, cursorPrefix: 'archive_move' });
    expect(copied).toMatchObject({ detail: { copied: 1 } });
    // At the first tenant nothing is stored; at the second, still the file of the first.
    const [early, late] = [first, second].sort() as [string, string];
    expect(cursors.get(early)).toEqual({});
    expect(cursors.get(late)).toMatchObject({ tenant: early });
  });
});
