// TS10BS27: the job `recordTypeMoves.run` (docs/design/part-33.md 2.10 to 2.13; the head of
// `src/jobs/record-type-moves-run.ts`), through the real queue, in a scratch database of `moved`, with the
// product's own watch and phase, and requests written as staff write them. The settings of the moves
// are one row for the whole platform, so a case lays its own over the answer. What takes days or minutes
// is moved back in the rows, never waited for.
import { commitChange, type TenantDb, TenantMovingError } from '@erp/db';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections, withConn } from '@erp/db/testing';
import { defineJob, drainOnce, jobByName, jobEvent, namedAccountOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { type RecordTypeDef, RecordTypeMovingError } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { type ScratchQueue, scratchQueue } from '../../../db/src/testing.ts';
import { movedEnv, type ScratchTenantDatabase } from '../../../db/test/generated/support.ts';
import { write } from '../../../records/test/move/sql-support.ts';
import {
  registerRecordTypeMovesRunJob,
  runRecordTypeMoves,
} from '../../src/jobs/record-type-moves-run.ts';
import {
  RECORD_TYPE_MOVES_RUN_JOB,
  watchRecordTypeMoves,
} from '../../src/jobs/record-type-moves-watch.ts';
import {
  ageColumns,
  askedFor,
  asMigrator,
  createdTypes,
  type Extra,
  emptyShared,
  expectSame,
  fid,
  jsonType,
  moverContext,
  movesDatabase,
  movesTenant,
  moveUntil,
  newProcess,
  phaseAndVacuum,
  placementOf,
  platformRow,
  publishTypes,
  rewritePlacement,
  rowsIn,
  runMover,
  SHARED,
  seed,
  staffRequest,
  startMover,
  stateOf,
  storeOf,
  tableOfType,
  tracesOf,
  vals,
  watchContext,
  wholePlacement,
} from './record-type-moves-support.ts';

const seam = vi.hoisted(() => ({
  settings: {} as { autoSwitch?: boolean; quietFrom?: number; quietTo?: number },
  /** The types reported, in order. */
  reports: [] as string[],
  platformDown: false,
  /** Called around every commit of the mover with the name of its change. */
  commit: async (_when: 'before' | 'after', _name: string): Promise<void> => {},
}));
vi.mock('@erp/db', async (original) => {
  const actual = await original<typeof import('@erp/db')>();
  return {
    ...actual,
    commitChange: async (...args: Parameters<typeof actual.commitChange>) => {
      const [kind, name = ''] = args[1].action.split('.');
      if (kind !== 'recordTypeMoves') return actual.commitChange(...args);
      await seam.commit('before', name);
      const result = await actual.commitChange(...args);
      await seam.commit('after', name);
      return result;
    },
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        record_type_moves_for: async (tenantId: string) => {
          if (seam.platformDown) throw new Error('the platform does not answer');
          const answer = await api.record_type_moves_for(tenantId);
          return {
            ...answer,
            settings: { ...answer.settings, autoSwitch: false, ...seam.settings },
          };
        },
      };
    },
    reportPlacements: async (...args: Parameters<typeof actual.reportPlacements>) => {
      seam.reports.push(...args[1].map((k) => k.typeId));
      return actual.reportPlacements(...args);
    },
  };
});

let scratch: ScratchTenantDatabase;
beforeAll(async () => {
  scratch = await movesDatabase('erp_t10a_run_');
}, 120_000);
beforeEach(() => {
  resetJobs();
  registerRecordTypeMovesRunJob();
  seam.settings = {};
  seam.reports = [];
  seam.platformDown = false;
  seam.commit = async () => {};
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await closeJobsHarness();
  resetJobs();
  await scratch?.drop();
  await closeConnections();
}, 60_000);

// ---------- helpers ----------

const DAY_MS = 86_400_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const item = (more: Extra[] = [], key = 'x_item') => jsonType(key, [['x_name', 'text'], ...more]);
const tenantWith = (...types: RecordTypeDef[]) => movesTenant(scratch, types);
const watch = (db: TenantDb) => watchRecordTypeMoves(watchContext(db), { compared: newProcess() });
/** One run of the handler alone, with 20 s unless told otherwise. */
const step = (db: TenantDb, over: Parameters<typeof moverContext>[1] = {}) =>
  runRecordTypeMoves(moverContext(db, over));

/** A tenant with one type of `n` records in `state`. */
async function typeIn(state: 'created' | 'ready' | 'moved', n = 20, type = item()) {
  const db = await tenantWith(type);
  await createdTypes(db, n, type);
  if (state !== 'created') await moveUntil(db, 'ready', type);
  if (state === 'moved') await confirmed(db, type);
  return { db, type };
}
/** Staff say "Move now", and the type is moved. */
async function confirmed(db: TenantDb, type: RecordTypeDef): Promise<void> {
  await staffRequest(db, type, 'confirmed');
  await moveUntil(db, 'moved', type);
}
/** What the log said of one event, as it was written. */
const linesOf = (event: string): Record<string, unknown>[] =>
  vi
    .mocked(console.log)
    .mock.calls.map((c) => String(c[0]))
    .filter((l) => l.startsWith(`typemove.${event} `))
    .map((l) => JSON.parse(l.slice(l.indexOf('{'))));
const actionsOf = async (db: TenantDb, type: RecordTypeDef) =>
  (await tracesOf(db, type)).audit.map((a) => a.action.split('.')[1] as string);
const outcomes = (ran: { outcome: string }[]) => ran.map((r) => r.outcome);
/** The handler's answers until it wants no run at once; what it asked for last. */
async function steps(db: TenantDb, most: number): Promise<{ runs: number; last: unknown }> {
  for (let runs = 1; ; runs += 1) {
    const last = await step(db);
    const again = last && 'again' in last ? last.again : undefined;
    if (!again || again.afterSeconds !== undefined) return { runs, last };
    if (runs >= most) throw new Error(`still at work after ${runs} runs`);
  }
}
/** Notes `ids` again, without another value. */
const touchAll = (db: TenantDb, type: RecordTypeDef) =>
  write(db, (tx) =>
    tx.query(
      `update tenant.records_v2 set version = version + 1
        where tenant_id = $1::uuid and type_id = $2::uuid`,
      [tx.tenantId, type.id],
    ),
  );
const setPlatform = (db: TenantDb, type: RecordTypeDef, set: string) =>
  withConn(
    'migrator',
    'platform',
    (c) =>
      c.query(
        `update platform.record_type_moves set ${set} where tenant_id = $1::uuid and type_id = $2::uuid`,
        [db.tenantId, type.id],
      ),
    movedEnv(),
  );
/** Runs `fn` while another session holds the tenant's records lock. */
const whileLocked = <T>(db: TenantDb, lock: string, fn: () => Promise<T>): Promise<T> =>
  asMigrator(db, async (c) => {
    await c.query('begin');
    await c.query(`select ${lock}(hashtextextended('erp.records:' || $1::uuid::text, 0))`, [
      db.tenantId,
    ]);
    try {
      return await fn();
    } finally {
      await c.query('rollback');
    }
  });
const SAVED = (type: RecordTypeDef, name: string) => ({ values: vals(type, { x_name: name }) });

describe('from created to moved', () => {
  it('from created to ready in slices, each reported', async () => {
    const { db, type } = await typeIn('created', 30);
    seam.reports = [];
    const ran = await runMover(db);
    // The start, the copy, the catch-up with the line, the check; then it waits for its vacuum.
    expect(outcomes(ran)).toEqual(['again', 'again', 'again', 'done']);
    expect(seam.reports).toEqual(ran.map(() => type.id));
    expect(await platformRow(db, type)).toMatchObject({ state: 'copying', type_key: 'x_item' });
    expect((await stateOf(db, type)).progress).toMatchObject({ stage: 'checked', copied: 30 });
    // Nothing but the phase can help it, and no run is asked for.
    expect(await step(db)).toBeUndefined();
    expect((await stateOf(db, type)).state).toBe('copying');

    await phaseAndVacuum(db);
    await moveUntil(db, 'ready', type);
    expect(await platformRow(db, type)).toMatchObject({ state: 'ready' });
    expect(linesOf('ready')).toEqual([{ tenantId: db.tenantId, typeId: type.id, rows: 30 }]);
    await expectSame(db, type, await tableOfType(db, type), 30);
  }, 120_000);

  it('a confirmation moves it, and the platform row shows moved with the window', async () => {
    const { db, type } = await typeIn('ready', 30);
    // Without one it is caught up, by one run each time it is started.
    await storeOf(db, [type]).create(type.id, SAVED(type, 'later'));
    const before = await actionsOf(db, type);
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect((await actionsOf(db, type)).slice(before.length)).toEqual(['catchUp', 'slice']);
    expect((await stateOf(db, type)).state).toBe('ready');

    await confirmed(db, type);
    const row = await platformRow(db, type);
    expect(row).toMatchObject({ state: 'moved', last_error: null });
    expect(row?.moved_at).not.toBeNull();
    const { windowMs } = (await stateOf(db, type)).progress;
    expect(row?.window_ms).toBe(windowMs);
    expect(windowMs).toBeLessThan(6_000);
    expect(linesOf('moved')).toHaveLength(1);
    await expectSame(db, type, await tableOfType(db, type), 31);
    // It is done: another start finds nothing and reports nothing.
    seam.reports = [];
    const whole = await wholePlacement(db, type);
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect(seam.reports).toEqual([]);
    expect(await wholePlacement(db, type)).toBe(whole);
  }, 120_000);

  it('auto switch moves it in the quiet hours only', async () => {
    const { db, type } = await typeIn('ready');
    const hour = new Date().getUTCHours();
    const quiet = (from: number, to: number) => {
      seam.settings = {
        autoSwitch: true,
        quietFrom: (hour + from) % 24,
        quietTo: (hour + to) % 24,
      };
    };
    quiet(3, 6);
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect((await stateOf(db, type)).state).toBe('ready');
    quiet(23, 2);
    seam.settings.autoSwitch = false;
    await runMover(db);
    expect((await stateOf(db, type)).state).toBe('ready');
    seam.settings.autoSwitch = true;
    await moveUntil(db, 'moved', type);
  }, 120_000);

  it('a click right after ready counts with the tenant clock ahead', async () => {
    const { db, type } = await typeIn('ready');
    await rewritePlacement(db, type, { ready_at: ago(-300_000) });
    await confirmed(db, type);
  }, 120_000);

  it('two types of one workspace take turns', async () => {
    const types = [item(), item([], 'x_other')].sort((a, b) => (a.id < b.id ? -1 : 1));
    const [first, second] = types as [RecordTypeDef, RecordTypeDef];
    const db = await tenantWith(first, second);
    await createdTypes(db, 20, first, second);
    seam.reports = [];
    await runMover(db);
    expect(seam.reports).toEqual(Array.from({ length: 4 }, () => [first.id, second.id]).flat());
    await moveUntil(db, 'ready', first, second);
    for (const type of types) await staffRequest(db, type, 'confirmed');
    await moveUntil(db, 'moved', first, second);
  }, 120_000);

  it('a type that waits for staff gets its turn beside one on its way, but not each time', async () => {
    const [waiting, other] = [item(), item([], 'x_other')];
    const db = await tenantWith(waiting, other);
    await createdTypes(db, 5, waiting);
    await moveUntil(db, 'ready', waiting);
    await createdTypes(db, 5, other);
    const { progress } = await stateOf(db, waiting);
    await rewritePlacement(db, waiting, { progress: { ...progress, sliceAt: ago(600_000) } });
    seam.reports = [];
    await runMover(db);
    expect(seam.reports.filter((id) => id === waiting.id)).toHaveLength(1);
    expect((await stateOf(db, other)).progress.stage).toBe('checked');
  }, 120_000);

  it('under constant saves the window opens, and 5,001 noted ids are worked off first', async () => {
    const { db, type } = await typeIn('ready', 5_001);
    await touchAll(db, type);
    await staffRequest(db, type, 'confirmed');
    const before = (await actionsOf(db, type)).length;
    const store = storeOf(db, [type]);
    let running = true;
    let saves = 0;
    const saving = (async () => {
      while (running) {
        try {
          await store.create(type.id, SAVED(type, `save ${saves}`));
          saves += 1;
        } catch (error) {
          if (!(error instanceof RecordTypeMovingError)) throw error;
        }
      }
    })();
    try {
      // By the handler: the queue is never idle while the saves write their events.
      for (let runs = 0; (await stateOf(db, type)).state !== 'moved'; runs += 1) {
        if (runs > 50) throw new Error('no window');
        if (!(await step(db))) await phaseAndVacuum(db);
      }
    } finally {
      running = false;
      await saving;
    }
    const actions = (await actionsOf(db, type)).slice(before);
    expect(actions).toContain('openWindow');
    expect(actions.indexOf('drawLine')).toBeGreaterThanOrEqual(0);
    expect(actions.indexOf('drawLine')).toBeLessThan(actions.indexOf('openWindow'));
    expect(saves).toBeGreaterThan(20);
    expect(await rowsIn(db, type, await tableOfType(db, type))).toBe(5_001 + saves);
  }, 180_000);

  it('in drain mode a type is moved within the 12 seconds of a minute', async () => {
    const { db, type } = await typeIn('ready', 200);
    let queue: ScratchQueue | undefined;
    try {
      queue = await scratchQueue({ databaseId: scratch.id });
      const { schema } = queue;
      await staffRequest(db, type, 'confirmed');
      await phaseAndVacuum(db);
      await startMover(db);
      // As `clientDrain` of routes/cron.ts calls it, on a queue of this test.
      const result = await drainOnce({
        budgetMs: 12_000,
        role: 'client',
        kind: 'worker',
        queues: ['interactive', 'automation', 'bulk', 'pdf'],
        dispatch: true,
        schema,
        databaseIds: [scratch.id],
        tenantIds: [db.tenantId],
        workerIds: [],
      });
      expect(result).toMatchObject({ ran: true, failed: 0 });
      expect(result.ms).toBeLessThan(12_000);
      expect((await stateOf(db, type)).state).toBe('moved');
      expect(await platformRow(db, type)).toMatchObject({ state: 'moved' });
    } finally {
      await queue?.drop();
    }
  }, 120_000);

  it('a move of one workspace does not hold up a short job of another', async () => {
    const { db, type } = await typeIn('created');
    const other = await tenantWith(item());
    const order: string[] = [];
    seam.commit = async (when, name) => {
      if (when === 'after' && name === 'slice') order.push('slice');
    };
    const short = defineJob({
      name: 'test.short',
      queue: 'bulk',
      feature: 'core',
      handler: async () => {
        order.push('short');
      },
    });
    await startMover(db);
    await commitChange(other, {
      actor: { userId: null, staffId: null, requestId: 'test.short' },
      action: 'test.short',
      object: { kind: 'test', id: other.tenantId },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [jobEvent(short, {})],
    });
    await runJobsUntilIdle({ tenantIds: [db.tenantId, other.tenantId] });
    // Queued behind the first slice, it waits for that one alone.
    expect(order.filter((o) => o === 'slice')).toHaveLength(4);
    expect(order.indexOf('short')).toBeLessThanOrEqual(1);
    expect((await stateOf(db, type)).progress.stage).toBe('checked');
  }, 120_000);
});

describe('the window', () => {
  it('a window that finds no room says so and after an hour raises its code', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    const tight = { remainingMs: () => 9_400 };
    await phaseAndVacuum(db);
    // The counts need no room of that size.
    expect(await step(db, tight)).toEqual({ again: {} });
    expect(await step(db, tight)).toEqual({ again: { afterSeconds: 5 } });
    const [line] = linesOf('window_waiting');
    expect(line).toMatchObject({ tenantId: db.tenantId, typeId: type.id, reason: 'time' });
    expect(line?.seconds).toBeLessThan(60);
    expect((await stateOf(db, type)).code).toBeNull();

    const { progress } = await stateOf(db, type);
    const answered = { ...progress.answered, confirmedAt: new Date(0).toISOString() };
    await rewritePlacement(db, type, {
      ready_at: ago(3 * 3_600_000),
      progress: { ...progress, answered },
    });
    await setPlatform(db, type, `confirmed_at = now() - interval '61 minutes'`);
    for (let run = 0; run < 2; run++) {
      expect(await step(db, tight)).toEqual({ again: { afterSeconds: 5 } });
    }
    expect(linesOf('window_waiting').at(-1)?.seconds).toBeGreaterThanOrEqual(3_600);
    expect(await platformRow(db, type)).toMatchObject({
      state: 'ready',
      last_error: { code: 'window_waiting' },
    });
    expect((await actionsOf(db, type)).filter((a) => a === 'windowWaiting')).toHaveLength(1);

    await moveUntil(db, 'moved', type);
    expect((await stateOf(db, type)).code).toBeNull();
    expect(await platformRow(db, type)).toMatchObject({ state: 'moved', last_error: null });
  }, 120_000);

  it('a type without room for its window leaves the run to another one and keeps its place', async () => {
    const [waiting, other] = [item(), item([], 'x_other')];
    const db = await tenantWith(waiting, other);
    await createdTypes(db, 5, waiting);
    await moveUntil(db, 'ready', waiting);
    await createdTypes(db, 5, other);
    await staffRequest(db, waiting, 'confirmed');
    const tight = { remainingMs: () => 9_400 };
    const { progress } = await stateOf(db, waiting);
    const counted = { ...progress, countedAt: ago(0), sliceAt: ago(60_000) };
    await rewritePlacement(db, waiting, { progress: counted });
    const { progress: younger } = await stateOf(db, other);
    await rewritePlacement(db, other, { progress: { ...younger, sliceAt: ago(30_000) } });
    const before = await wholePlacement(db, waiting);
    expect(await step(db, tight)).toEqual({ again: {} });
    expect((await stateOf(db, other)).state).toBe('copying');
    expect(await wholePlacement(db, waiting)).toBe(before);
    expect(linesOf('window_waiting')).toHaveLength(1);
    // With room it is the first.
    await step(db);
    expect((await stateOf(db, waiting)).state).toBe('moved');
  }, 120_000);

  it('a writer that holds the lock for long ends a run without a failed window and the next run goes on', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    expect(await step(db)).toEqual({ again: {} });
    const held = await whileLocked(db, 'pg_advisory_xact_lock_shared', () => step(db));
    expect(held).toEqual({ again: { afterSeconds: 5 } });
    expect(await placementOf(db, type)).toMatchObject({ state: 'ready', failed_windows: 0 });
    expect(linesOf('window_waiting')).toEqual([expect.objectContaining({ reason: 'fence' })]);
    await step(db);
    expect(await placementOf(db, type)).toMatchObject({ state: 'moved', failed_windows: 0 });
  }, 120_000);

  it('a table that needs a vacuum again keeps the window shut and no run going', async () => {
    const { db, type } = await typeIn('ready', 200);
    await touchAll(db, type);
    // Catches up, which writes every row of the table.
    expect(await step(db)).toBeUndefined();
    await staffRequest(db, type, 'confirmed');
    expect(await step(db)).toBeUndefined();
    expect(linesOf('window_waiting')).toEqual([expect.objectContaining({ reason: 'vacuum' })]);
    expect((await stateOf(db, type)).state).toBe('ready');
    await moveUntil(db, 'moved', type);
  }, 120_000);

  it('killed in the window, saves work again within 120 seconds', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    let dead = false;
    seam.commit = async (when, name) => {
      if (when === 'after' && name === 'openWindow') dead = true;
      if (dead) throw new Error('killed');
    };
    await step(db);
    await expect(step(db)).rejects.toThrow('killed');
    seam.commit = async () => {};
    expect((await stateOf(db, type)).state).toBe('switching');
    const save = () => storeOf(db, [type]).create(type.id, SAVED(type, 'after'));
    await expect(save()).rejects.toThrow(RecordTypeMovingError);

    // The event of the next run was committed with the switch, due half a minute later.
    const due = (set = '') =>
      withConn(
        'dispatch',
        scratch.target,
        (c) =>
          c.query<{ seconds: number }>(
            set ||
              `select extract(epoch from run_at - now())::float8 as seconds from jobs.due
                where tenant_id = $1::uuid and topic = 'job.recordTypeMoves.run' and run_at > now()`,
            [db.tenantId],
          ),
        scratch.env,
      );
    const [next] = await due();
    expect(next?.seconds).toBeGreaterThan(25);
    expect(next?.seconds).toBeLessThanOrEqual(30);
    // A run that comes too early looks once more when the window is stale.
    const early = (await step(db)) as { again: { afterSeconds: number } };
    expect(early.again.afterSeconds).toBeGreaterThan(15);
    expect(early.again.afterSeconds).toBeLessThanOrEqual(26);

    await rewritePlacement(db, type, { switch_started_at: ago(30_000) });
    await due(
      `update jobs.due set run_at = now() where tenant_id = $1::uuid and topic = 'job.recordTypeMoves.run'`,
    );
    let back = false;
    seam.commit = async (when, name) => {
      if (when !== 'after' || name !== 'resetWindow') return;
      await save();
      back = true;
    };
    await runJobsUntilIdle({ tenantIds: [db.tenantId] });
    expect(back).toBe(true);
    expect(linesOf('window_abandoned')).toEqual([
      expect.objectContaining({ typeId: type.id, reason: 'stale', failedWindows: 1 }),
    ]);
    // The confirmation still stands, so the move goes on by itself.
    await moveUntil(db, 'moved', type);
  }, 120_000);
});

describe('requests of staff', () => {
  it('a cancel arriving at any stage wins until the window', async () => {
    const stages: [name: string, bring: (db: TenantDb, type: RecordTypeDef) => Promise<unknown>][] =
      [
        ['planned', async (db, type) => askedFor(db, type)],
        ['created', async (db, type) => createdTypes(db, 20, type)],
        ...[1, 2, 3, 4].map((n): (typeof stages)[number] => [
          'copying',
          async (db, type) => {
            await createdTypes(db, 20, type);
            for (let run = 0; run < n; run++) await step(db);
          },
        ]),
        [
          'ready',
          async (db, type) => {
            await createdTypes(db, 20, type);
            await moveUntil(db, 'ready', type);
            await staffRequest(db, type, 'confirmed');
          },
        ],
      ];
    for (const [name, bring] of stages) {
      const type = item();
      const db = await tenantWith(type);
      await bring(db, type);
      expect((await stateOf(db, type)).state).toBe(name);
      await staffRequest(db, type, 'cancel_requested');
      expect(outcomes(await runMover(db)), name).toEqual(['done']);
      const { state, progress } = await stateOf(db, type);
      expect([state, progress.emptying], name).toEqual(['cancelled', false]);
      expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled', last_error: null });
      if (name !== 'planned') {
        expect(await rowsIn(db, type, await tableOfType(db, type))).toBe(0);
      }
      expect(await rowsIn(db, type, SHARED)).toBe(name === 'planned' ? 0 : 20);
      expect(outcomes(await runMover(db)), name).toEqual(['done']);
    }

    // Once the window is open it is too late, and the cancel is no work for ever.
    const { db, type } = await typeIn('ready');
    seam.commit = async (when, name) => {
      if (when === 'after' && name === 'openWindow') {
        await staffRequest(db, type, 'cancel_requested');
      }
    };
    await confirmed(db, type);
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect((await stateOf(db, type)).state).toBe('moved');
  }, 240_000);

  it('a failed move is retried on request', async () => {
    const type = item([['x_size', 'number']]);
    const db = await tenantWith(type);
    const rows = await seed(db, type, [
      vals(type, { x_name: 'good', x_size: 1 }),
      vals(type, { x_name: 'bad', x_size: 2 }),
    ]);
    const bad = rows[1]?.id as string;
    const setSize = (value: unknown) =>
      write(db, (tx) =>
        tx.query(
          `update tenant.records_v2 set data = data || $4::jsonb
            where tenant_id = $1::uuid and type_id = $2::uuid and id = $3::uuid`,
          [tx.tenantId, type.id, bad, JSON.stringify({ [fid(type, 'x_size')]: value })],
        ),
      );
    await setSize('many');
    await askedFor(db, type);
    await phaseAndVacuum(db);
    const ran = await runMover(db);
    expect(outcomes(ran)).toEqual(['again', 'done']);
    const error = { code: 'value_not_castable', recordId: bad, fieldId: fid(type, 'x_size') };
    expect(await platformRow(db, type)).toMatchObject({ state: 'failed', last_error: error });
    expect(linesOf('failed')).toEqual([{ tenantId: db.tenantId, typeId: type.id, ...error }]);
    // Nobody asked: it stays.
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect((await stateOf(db, type)).state).toBe('failed');

    await setSize(3);
    await staffRequest(db, type, 'retry_requested');
    await moveUntil(db, 'ready', type);
    expect((await stateOf(db, type)).code).toBeNull();
    await expectSame(db, type, await tableOfType(db, type), 2);
  }, 120_000);

  it('a type prepared again or retried needs a new confirmation', async () => {
    const waits = async (db: TenantDb, type: RecordTypeDef) => {
      await moveUntil(db, 'ready', type);
      await phaseAndVacuum(db);
      expect(outcomes(await runMover(db))).toEqual(['done']);
      expect((await stateOf(db, type)).state).toBe('ready');
      await confirmed(db, type);
    };
    // Confirmed, and then cancelled before the run, and asked for again.
    const again = await typeIn('ready');
    await staffRequest(again.db, again.type, 'confirmed');
    await staffRequest(again.db, again.type, 'cancel_requested');
    await runMover(again.db);
    expect((await stateOf(again.db, again.type)).state).toBe('cancelled');
    await askedFor(again.db, again.type);
    await phaseAndVacuum(again.db);
    expect((await platformRow(again.db, again.type))?.confirmed_at).not.toBeNull();
    await waits(again.db, again.type);

    // Confirmed, failed and retried.
    const retried = await typeIn('ready');
    await staffRequest(retried.db, retried.type, 'confirmed');
    await asMigrator(retried.db, (c) =>
      c.query(
        `update tenant.record_type_placements set state = 'failed',
                last_error = '{"code": "window_timeout"}' where type_id = $1::uuid`,
        [retried.type.id],
      ),
    );
    await staffRequest(retried.db, retried.type, 'retry_requested');
    await waits(retried.db, retried.type);
  }, 240_000);

  it('after the storage revert a cancel still ends a planned, a flagged and a failed type, and nothing else runs', async () => {
    const [planned, flagged, failed, created, moved] = ['a', 'b', 'c', 'd', 'e'].map((k) =>
      item([], `x_${k}`),
    ) as [RecordTypeDef, RecordTypeDef, RecordTypeDef, RecordTypeDef, RecordTypeDef];
    const db = await tenantWith(planned, flagged, failed, created, moved);
    await createdTypes(db, 5, moved);
    await moveUntil(db, 'ready', moved);
    await confirmed(db, moved);
    await rewritePlacement(db, moved, { moved_at: ago(8 * DAY_MS) });
    await createdTypes(db, 5, failed, created);
    await asMigrator(db, async (c) => {
      for (const state of ['copying', 'failed']) {
        await c.query(
          'update tenant.record_type_placements set state = $2 where type_id = $1::uuid',
          [failed.id, state],
        );
      }
      await c.query(
        `insert into tenant.record_type_placements (tenant_id, type_id, state, flagged_at)
         values ($1::uuid, $2::uuid, 'flagged', now())`,
        [db.tenantId, flagged.id],
      );
    });
    await askedFor(db, planned);
    await setRecordStorage(db.tenantId, 'copying');
    const untouched = [await wholePlacement(db, created), await wholePlacement(db, moved)];
    expect(outcomes(await runMover(db))).toEqual(['done']);
    for (const type of [planned, flagged, failed]) {
      await staffRequest(db, type, 'cancel_requested');
    }
    // The cancel of a type that only waits is the watch's.
    await watch(db);
    const ran = await runMover(db);
    expect(ran.length).toBeLessThanOrEqual(4);
    expect(ran.at(-1)?.outcome).toBe('done');
    expect((await stateOf(db, planned)).state).toBe('cancelled');
    expect((await stateOf(db, failed)).state).toBe('cancelled');
    expect((await stateOf(db, flagged)).progress.withdrawn).toBeDefined();
    for (const type of [planned, flagged, failed]) {
      expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled' });
    }
    expect([await wholePlacement(db, created), await wholePlacement(db, moved)]).toEqual(untouched);
  }, 120_000);

  it('a type that left the configuration is cancelled before it moved and cleaned after', async () => {
    const [before, after, stays] = [item(), item([], 'x_after'), item([], 'x_stays')];
    const db = await tenantWith(before, after, stays);
    await createdTypes(db, 5, after);
    await moveUntil(db, 'ready', after);
    await confirmed(db, after);
    await createdTypes(db, 5, before);
    await step(db);
    expect((await stateOf(db, before)).state).toBe('copying');
    await publishTypes(db, [stays]);
    await rewritePlacement(db, after, { moved_at: ago(8 * DAY_MS) });

    expect((await runMover(db)).at(-1)?.outcome).toBe('done');
    expect(await stateOf(db, before)).toMatchObject({ state: 'cancelled', code: 'unknown_type' });
    expect(await platformRow(db, before)).toMatchObject({
      state: 'cancelled',
      last_error: { code: 'unknown_type' },
    });
    expect(await rowsIn(db, before, await tableOfType(db, before))).toBe(0);
    expect((await stateOf(db, after)).state).toBe('moved');
    expect(await rowsIn(db, after, SHARED)).toBe(0);
    expect(await rowsIn(db, after, await tableOfType(db, after))).toBe(5);

    // Published again: the old request is answered, a new one is not.
    await publishTypes(db, [stays, before]);
    await watch(db);
    expect((await stateOf(db, before)).state).toBe('cancelled');
    await askedFor(db, before);
    await moveUntil(db, 'ready', before);
  }, 180_000);
});

describe('runs that stop, meet or wait', () => {
  it('a job killed at any slice is followed by one that ends the move', async () => {
    const { db, type } = await typeIn('created', 20);
    await staffRequest(db, type, 'confirmed');
    const met = new Set<string>();
    let aborted = new AbortController();
    /** Dies once before and once after each kind of change; the window may be lost twice at most. */
    seam.commit = async (when, name) => {
      const here = `${when} ${name}`;
      const inWindow = name.startsWith('window') || here === 'before moved';
      if (!aborted.signal.aborted && !met.has(here) && !inWindow) {
        met.add(here);
        aborted.abort();
      }
      // Whatever a dead run still tries is not written.
      if (aborted.signal.aborted) throw new Error('killed');
    };
    let runs = 0;
    for (; (await stateOf(db, type)).state !== 'moved'; runs += 1) {
      if (runs > 150) throw new Error(`not moved: ${JSON.stringify(await stateOf(db, type))}`);
      aborted = new AbortController();
      const { signal } = aborted;
      const died = await step(db, {
        signal,
        remainingMs: () => (signal.aborted ? 0 : 20_000),
      }).then(
        () => false,
        (error: Error) => error.message === 'killed',
      );
      const { state, progress } = await stateOf(db, type);
      if (state === 'switching')
        await rewritePlacement(db, type, { switch_started_at: ago(30_000) });
      if (!died && state !== 'moved' && progress.sliceAt) await phaseAndVacuum(db);
    }
    for (const name of ['startCopy', 'copy', 'startCheck', 'check', 'finishCheck', 'count']) {
      expect([...met], name).toEqual(expect.arrayContaining([`before ${name}`, `after ${name}`]));
    }
    expect([...met]).toEqual(expect.arrayContaining(['after openWindow', 'after moved']));
    expect((await actionsOf(db, type)).filter((a) => a === 'moved')).toHaveLength(1);
    await expectSame(db, type, await tableOfType(db, type), 20);
    seam.commit = async () => {};
    expect(outcomes(await runMover(db))).toEqual(['done']);
  }, 180_000);

  it('a job run twice at once moves the type once', async () => {
    const { db, type } = await typeIn('created', 30);
    await staffRequest(db, type, 'confirmed');
    let pairs = 0;
    for (; (await stateOf(db, type)).state !== 'moved'; pairs += 1) {
      if (pairs > 40) throw new Error('not moved');
      // Both have looked before one of them does its slice.
      let here = 0;
      let go = (): void => {};
      const both = new Promise<void>((resolve) => {
        go = resolve;
      });
      const options = {
        schemaOf: async () => {
          here += 1;
          if (here === 2) go();
          await both;
          return { types: [type] };
        },
      };
      const answers = await Promise.all(
        [1, 2].map(() => runRecordTypeMoves(moverContext(db), options)),
      );
      // At most one of them goes on.
      expect(answers.filter((a) => a && 'again' in a).length).toBeLessThanOrEqual(1);
      const { progress, state } = await stateOf(db, type);
      if (progress.stage === 'checked' || state === 'ready') await phaseAndVacuum(db);
    }
    const actions = await actionsOf(db, type);
    for (const once of ['startCopy', 'startCheck', 'openWindow', 'moved']) {
      expect(
        actions.filter((a) => a === once),
        once,
      ).toHaveLength(1);
    }
    await expectSame(db, type, await tableOfType(db, type), 30);
  }, 120_000);

  it('a run that finds the placement locked by another one ends, and no window counts as failed', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    await step(db);
    const before = await wholePlacement(db, type);
    const locked = await asMigrator(db, async (c) => {
      await c.query('begin');
      await c.query(
        'select 1 from tenant.record_type_placements where type_id = $1::uuid for update',
        [type.id],
      );
      vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '700');
      return step(db).finally(() => {
        vi.unstubAllEnvs();
        return c.query('rollback');
      });
    });
    expect(locked).toBeUndefined();
    expect(await wholePlacement(db, type)).toBe(before);
    await moveUntil(db, 'moved', type);
  }, 120_000);

  it('while the workspace is moved to another database a run waits a minute and fails nothing', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    await step(db);
    const before = await wholePlacement(db, type);
    seam.commit = async () => {
      throw new TenantMovingError(db.tenantId, scratch.id);
    };
    expect(await step(db)).toEqual({ again: { afterSeconds: 60 } });
    expect(await wholePlacement(db, type)).toBe(before);
    seam.commit = async () => {};
    await moveUntil(db, 'moved', type);
  }, 120_000);

  it('a workspace that begins to be moved in an open window costs one failed window and no more', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    await step(db);
    let refused = false;
    seam.commit = async (when, name) => {
      if (refused) throw new TenantMovingError(db.tenantId, scratch.id);
      refused = when === 'after' && name === 'openWindow';
    };
    expect(await step(db)).toEqual({ again: { afterSeconds: 60 } });
    expect((await stateOf(db, type)).state).toBe('switching');
    // As long as the workspace is on its way, the window only grows old.
    await rewritePlacement(db, type, { switch_started_at: ago(60_000) });
    for (let run = 0; run < 4; run++) {
      expect(await step(db)).toEqual({ again: { afterSeconds: 60 } });
    }
    expect(await placementOf(db, type)).toMatchObject({ state: 'switching', failed_windows: 0 });
    seam.commit = async () => {};
    await step(db);
    expect(await placementOf(db, type)).toMatchObject({ state: 'ready', failed_windows: 1 });
    // The next window ends the move, and with it the count.
    await moveUntil(db, 'moved', type);
    expect(await placementOf(db, type)).toMatchObject({ failed_windows: 0 });
  }, 120_000);

  it('a type that fails in a run that another one overtook is in the log', async () => {
    const { db, type } = await typeIn('ready');
    await staffRequest(db, type, 'confirmed');
    await phaseAndVacuum(db);
    await step(db);
    await rewritePlacement(db, type, { failed_windows: 2 });
    let broken = false;
    seam.commit = async (when, name) => {
      if (when !== 'before') return;
      if (name === 'windowNotes' && !broken) {
        broken = true;
        throw new Error('the database said no');
      }
      if (name !== 'slice') return;
      // Another run has noted its slice by now.
      const { progress } = await stateOf(db, type);
      await rewritePlacement(db, type, { progress: { ...progress, sliceAt: ago(-1_000) } });
    };
    expect(await step(db)).toBeUndefined();
    expect((await stateOf(db, type)).state).toBe('failed');
    expect(linesOf('failed')).toEqual([
      { tenantId: db.tenantId, typeId: type.id, code: 'check_failed' },
    ]);
  }, 120_000);

  it('a slice held up by the swap of a restore goes on after a minute', async () => {
    const { db, type } = await typeIn('created');
    await step(db);
    const before = await wholePlacement(db, type);
    const held = await whileLocked(db, 'pg_advisory_xact_lock', () => {
      vi.stubEnv('TENANT_STATEMENT_TIMEOUT_MS', '700');
      return step(db).finally(() => vi.unstubAllEnvs());
    });
    expect(held).toEqual({ again: { afterSeconds: 60 } });
    expect(await wholePlacement(db, type)).toBe(before);
    expect(await step(db)).toEqual({ again: {} });
  }, 120_000);

  it('without an answer of the platform nothing is done, and the queue tries again', async () => {
    const { db, type } = await typeIn('created');
    const before = await wholePlacement(db, type);
    seam.platformDown = true;
    await expect(step(db)).rejects.toThrow('the platform does not answer');
    expect(await wholePlacement(db, type)).toBe(before);
  }, 60_000);

  it('a type whose slice ends with an error is reported and leaves the next turn to the others', async () => {
    const types = [item(), item([], 'x_other')].sort((a, b) => (a.id < b.id ? -1 : 1));
    const [broken, whole] = types as [RecordTypeDef, RecordTypeDef];
    const db = await tenantWith(broken, whole);
    await createdTypes(db, 5, broken, whole);
    let fails = true;
    seam.commit = async (_when, name) => {
      if (fails && name === 'empty') {
        fails = false;
        throw new Error('the database said no');
      }
    };
    seam.reports = [];
    await expect(step(db)).rejects.toThrow('the database said no');
    expect(seam.reports).toEqual([broken.id]);
    await step(db);
    expect((await stateOf(db, whole)).state).toBe('copying');
  }, 60_000);
});

describe('after the move', () => {
  it('after seven days it cleans', async () => {
    const { db, type } = await typeIn('moved', 30);
    await rewritePlacement(db, type, { moved_at: ago(7 * DAY_MS - 60_000) });
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect(await rowsIn(db, type, SHARED)).toBe(30);

    await rewritePlacement(db, type, { moved_at: ago(7 * DAY_MS + 60_000) });
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect(await rowsIn(db, type, SHARED)).toBe(0);
    expect(await rowsIn(db, type, await tableOfType(db, type))).toBe(30);
    expect((await platformRow(db, type))?.cleaned_at).not.toBeNull();
  }, 120_000);

  it('work left by a stopped cancel, a strip and an old value that did not fit is finished, and none of it runs for ever', async () => {
    // A cancel that stopped after its first change.
    const stopped = await typeIn('ready');
    await staffRequest(stopped.db, stopped.type, 'cancel_requested');
    let dead = false;
    seam.commit = async (when, name) => {
      if (dead) throw new Error('killed');
      dead = when === 'after' && name === 'cancel';
    };
    await expect(step(stopped.db)).rejects.toThrow('killed');
    seam.commit = async () => {};
    expect((await stateOf(stopped.db, stopped.type)).progress.emptying).toBe(true);
    expect(outcomes(await runMover(stopped.db))).toEqual(['done']);
    expect((await stateOf(stopped.db, stopped.type)).progress.emptying).toBe(false);

    // Two fields added to a moved type: one value fits its column, one does not.
    const { db, type } = await typeIn('moved', 3);
    await emptyShared(db, type);
    const late = jsonType('late', [
      ['x_size', 'number'],
      ['x_tag', 'text'],
    ]).fields;
    const now = { ...type, fields: [...type.fields, ...late] };
    const [size, tag] = [fid(now, 'x_size'), fid(now, 'x_tag')];
    const table = await tableOfType(db, type);
    const put = (values: Record<string, unknown>) =>
      asMigrator(db, (c) =>
        c.query(
          `update tenant."${table}" set extra = extra || $2::jsonb where type_id = $1::uuid`,
          [type.id, JSON.stringify(values)],
        ),
      );
    await put({ [size]: 'many', [tag]: 'a' });
    await publishTypes(db, [now]);
    await watch(db);
    await phaseAndVacuum(db);
    const columns = async () =>
      asMigrator(db, async (c) =>
        Object.fromEntries(
          (
            await c.query<{ id: string; state: string }>(
              `select field_id::text as id, state from tenant.record_type_columns
                where type_id = $1::uuid and field_id = any($2::uuid[])`,
              [type.id, [size, tag]],
            )
          ).map((r) => [r.id, r.state]),
        ),
      );
    // Filled; the column of the good field only settles, and the run comes back for it.
    const filled = await steps(db, 3);
    expect(filled.last).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect((filled.last as { again: { afterSeconds: number } }).again.afterSeconds).toBeLessThan(
      36,
    );
    expect((await stateOf(db, type)).progress.unfit).toHaveProperty(size);
    await ageColumns(db, type, 40);
    expect((await steps(db, 3)).last).toEqual({ again: { afterSeconds: expect.any(Number) } });
    expect(await columns()).toEqual({ [size]: 'filling', [tag]: 'live' });
    await ageColumns(db, type, 40);
    // The strip, and then nothing: the other value waits for its day.
    expect(await steps(db, 3)).toEqual({ runs: expect.any(Number), last: undefined });
    expect((await stateOf(db, type)).progress.strip).toBeUndefined();
    expect(outcomes(await runMover(db))).toEqual(['done']);

    const dayOld = async () => {
      const { progress } = await stateOf(db, type);
      const unfit = Object.fromEntries(
        Object.entries(progress.unfit ?? {}).map(([id, v]) => [
          id,
          { ...v, at: ago(25 * 3_600_000) },
        ]),
      );
      await rewritePlacement(db, type, { progress: { ...progress, unfit } });
    };
    // A day later it still does not fit: one run, and another day.
    await dayOld();
    expect(outcomes(await runMover(db))).toEqual(['done']);
    expect((await columns())[size]).toBe('filling');
    // It was put right.
    await put({ [size]: 7 });
    await dayOld();
    await steps(db, 3);
    await ageColumns(db, type, 40);
    await steps(db, 3);
    await ageColumns(db, type, 40);
    expect((await steps(db, 3)).last).toBeUndefined();
    expect((await columns())[size]).toBe('live');
    expect((await stateOf(db, type)).code).toBeNull();
    const [row] = await asMigrator(db, (c) =>
      c.query<{ extra: unknown }>(`select extra from tenant."${table}" where type_id = $1::uuid`, [
        type.id,
      ]),
    );
    expect(row?.extra).toEqual({});
  }, 180_000);
});

it('is a job of the queue bulk that goes on for an account that is shut', () => {
  registerRecordTypeMovesRunJob();
  const job = jobByName(RECORD_TYPE_MOVES_RUN_JOB);
  expect(job).toMatchObject({ queue: 'bulk', feature: 'core' });
  expect(job && namedAccountOf(job)).toBe('records');
});
