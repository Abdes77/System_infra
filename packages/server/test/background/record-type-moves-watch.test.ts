// TS10BS26: the job `recordTypeMoves.watch` (docs/design/part-33.md 2.7, 2.11, 2.13; the head of
// `src/jobs/record-type-moves-watch.ts`). In a scratch database of `moved`, with the product's own phase,
// published configurations and requests written as staff write them. The settings of the moves are one
// row for the whole platform, which other files read meanwhile, so a case lays its own over the answer.
import { commitChange, getTenantDb, type TenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import { setRecordStorage } from '@erp/db/storage';
import { closeConnections } from '@erp/db/testing';
import { jobByName, registeredSchedules } from '@erp/jobs';
import { resetJobs } from '@erp/jobs/testing';
import { cancelMove, type RecordTypeDef, TYPE_MOVE_MAX_COLUMNS } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generatedTablesIn,
  type ScratchTenantDatabase,
} from '../../../db/test/generated/support.ts';
import {
  plannedColumns,
  RECORD_TYPE_MOVES_WATCH_JOB,
  registerRecordTypeMovesWatchJob,
  type WatchOptions,
  watchRecordTypeMoves,
} from '../../src/jobs/record-type-moves-watch.ts';
import { refreshRecordCounts } from '../../src/jobs/records-counts.ts';
import { defaultSchemaOf } from '../../src/usage-sweep.ts';
import {
  asMigrator,
  columnsAsked,
  contextOf,
  countedDb,
  type Extra,
  fid,
  jsonType,
  movesDatabase,
  movesTenant,
  moveType,
  named,
  newProcess,
  platformRow,
  publishTypes,
  rewritePlacement,
  runPhase,
  seed,
  setCount,
  setState,
  staffRequest,
  stateOf,
  tracesOf,
  watchContext,
  wholePlacement,
  writtenOf,
} from './record-type-moves-support.ts';

const seam = vi.hoisted(() => ({
  settings: {} as { maxTablesPerDatabase?: number },
  /** The calls of `record_type_moves_for`, and the types reported. */
  looks: 0,
  reports: [] as string[],
  /** A report that never arrives, as when the process dies before it. */
  lost: (_typeId: string): boolean => false,
}));
vi.mock('@erp/db', async (original) => {
  const actual = await original<typeof import('@erp/db')>();
  return {
    ...actual,
    platformApi: (...args: Parameters<typeof actual.platformApi>) => {
      const api = actual.platformApi(...args);
      return {
        ...api,
        record_type_moves_for: async (tenantId: string) => {
          seam.looks += 1;
          const answer = await api.record_type_moves_for(tenantId);
          return { ...answer, settings: { ...answer.settings, ...seam.settings } };
        },
      };
    },
    reportPlacements: async (...args: Parameters<typeof actual.reportPlacements>) => {
      for (const { typeId } of args[1]) {
        if (seam.lost(typeId)) throw new Error('the report was lost');
        seam.reports.push(typeId);
      }
      return actual.reportPlacements(...args);
    },
  };
});

let scratch: ScratchTenantDatabase;
beforeAll(async () => {
  scratch = await movesDatabase('erp_t10a_watch_');
}, 120_000);
beforeEach(() => {
  seam.settings = {};
  seam.lost = () => false;
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => {
  await scratch?.drop();
  await closeConnections();
}, 60_000);

const LARGE = 800_000;
const DAY_MS = 86_400_000;
const daysAgo = (n: number) => new Date(Date.now() - n * DAY_MS).toISOString();
const item = (more: Extra[] = [], key = 'x_item') => jsonType(key, [['x_name', 'text'], ...more]);
const withField = (type: RecordTypeDef, ...extra: Extra[]): RecordTypeDef => ({
  ...type,
  fields: [...type.fields, ...jsonType('late', extra).fields],
});
/** The type with one field of another type under the same id. */
const retyped = (type: RecordTypeDef, key: string, to: 'text' | 'number'): RecordTypeDef => ({
  ...type,
  fields: type.fields.map((f) => (f.key === key ? { ...f, type: to, indexed: true } : f)),
});

/** Publishes such a type the way a field takes another type: it is removed, and comes back. */
async function publishRetyped(db: TenantDb, type: RecordTypeDef, ...keys: string[]): Promise<void> {
  const fields = type.fields.filter((f) => !keys.includes(f.key));
  await publishTypes(db, [{ ...type, fields }]);
  await publishTypes(db, [type]);
}

/** One run, in a process of its own unless told otherwise. */
const watch = (db: TenantDb, options: WatchOptions = {}): Promise<void> =>
  watchRecordTypeMoves(watchContext(db), { compared: newProcess(), ...options });
const tenantWith = (...types: RecordTypeDef[]) => movesTenant(scratch, types);
const plansWritten = async (db: TenantDb, type: RecordTypeDef) =>
  (await tracesOf(db, type)).audit.filter(
    (a) => a.action === 'recordTypeMoves.flag' && a.detail.state === 'planned',
  ).length;
/** The phase makes what the platform row says is pending; nothing of it fails. */
async function phase(db: TenantDb): Promise<string[]> {
  const { applied, failed } = await runPhase(db);
  expect(failed).toEqual([]);
  return applied;
}
/** The database is as full as it may be: with the tables there are, at least one. */
async function fill(): Promise<void> {
  const db = await tenantWith(item());
  const tables = () => asMigrator(db, (c) => generatedTablesIn(c));
  if ((await tables()).length === 0) await moveType(db, item());
  seam.settings = { maxTablesPerDatabase: (await tables()).length };
}
/** A type that was planned and cancelled by staff before its table was made. */
async function cancelled(db: TenantDb, type: RecordTypeDef): Promise<void> {
  const at = await staffRequest(db, type, 'cancel_requested');
  expect((await cancelMove(contextOf(db, type), at)).more).toBe(false);
}

describe('finding and planning', () => {
  it('a type at the threshold is planned, and the phase makes its table', async () => {
    vi.stubEnv('TYPE_MOVE_FLAG_AT', '3');
    vi.stubEnv('TYPE_MOVE_STAFF_MIN', '2');
    const type = item([['x_size', 'number', { indexed: true }]]);
    const db = await tenantWith(type);
    await seed(db, type, named(type, 3, 'x_name'));
    // As it runs in the product: the counts, and with them the look at the large types.
    const handler = refreshRecordCounts;
    const lines = vi.mocked(console.log);
    await handler(jobContext(db));

    expect((await stateOf(db, type)).state).toBe('planned');
    const line = lines.mock.calls.map((c) => String(c[0])).find((l) => l.startsWith('typemove.'));
    expect(JSON.parse(line?.slice('typemove.flagged '.length) as string)).toEqual({
      tenantId: db.tenantId,
      count: 1,
      types: [{ typeId: type.id, liveCount: 3 }],
    });
    const { plan, rows } = await columnsAsked(db, type);
    expect([...plan.keys()]).toEqual(type.fields.map((f) => f.id));
    expect(rows.get(fid(type, 'x_size'))).toMatchObject({
      kind: 'numeric',
      state: 'requested',
      index: 'requested',
    });
    expect(rows.get(fid(type, 'x_name'))).toMatchObject({ kind: 'text', index: 'none' });
    expect(await platformRow(db, type)).toMatchObject({
      state: 'planned',
      ddl_pending: true,
      type_key: 'x_item',
      live_count: '3',
    });

    expect(await phase(db)).toHaveLength(1);
    expect((await stateOf(db, type)).state).toBe('created');
    // Now there is something to move: the mover is started, once a run.
    expect((await writtenOf(db)).starts).toBe(0);
    await watch(db);
    expect((await writtenOf(db)).starts).toBe(1);
  }, 60_000);

  it('one below it is left alone', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE - 1);
    await watch(db);
    expect(await wholePlacement(db, type)).toBeNull();
    expect(await platformRow(db, type)).toBeNull();
    await setCount(db, type, LARGE);
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('planned');
  }, 60_000);

  it('a formula over another type gets its column in the plan', async () => {
    const order = item([], 'x_order');
    const line = jsonType('x_line', [
      ['x_name', 'text'],
      ['x_parent', 'reference', { targetTypeId: order.id, indexed: true }],
      ['x_amount', 'number'],
    ]);
    const total = { computed: { formula: 'SUM(x_line.x_amount)', stored: true } };
    const type = withField(order, ['x_total', 'number', total]);
    const db = await tenantWith(type, line);
    await setCount(db, type, LARGE);
    await watch(db);
    expect((await columnsAsked(db, type)).plan.get(fid(type, 'x_total'))).toMatchObject({
      kind: 'numeric',
    });
  }, 60_000);

  it('a tenant that is not split waits', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await staffRequest(db, type, 'requested');
    await setLayout(db, 'copying');
    await watch(db);
    expect(await wholePlacement(db, type)).toBeNull();
    expect(await platformRow(db, type)).toMatchObject({ state: 'requested', reported_at: null });
    await setLayout(db, 'split');
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('planned');
  }, 60_000);

  it('two runs at once plan once', async () => {
    const type = item([['x_size', 'number']]);
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    let here = 0;
    let go = (): void => {};
    const both = new Promise<void>((resolve) => {
      go = resolve;
    });
    // Both have looked, and found the type without a placement, before one of them writes.
    const schemaOf = async (tenantId: string) => {
      here += 1;
      if (here === 2) go();
      await both;
      return defaultSchemaOf(tenantId);
    };
    await Promise.all([watch(db, { schemaOf }), watch(db, { schemaOf })]);
    expect(await plansWritten(db, type)).toBe(1);
    expect((await stateOf(db, type)).state).toBe('planned');
    expect((await columnsAsked(db, type)).rows.size).toBe(2);
  }, 60_000);

  it('an error of one type does not keep the next one from its turn', async () => {
    const [broken, whole] = [item(), item([], 'x_other')].sort((a, b) => (a.id < b.id ? -1 : 1));
    const db = await tenantWith(broken as RecordTypeDef, whole as RecordTypeDef);
    await staffRequest(db, broken as RecordTypeDef, 'requested');
    await setCount(db, broken as RecordTypeDef, 10);
    await watch(db);
    // A plan nobody can read: the type cannot be planned again.
    await rewritePlacement(db, broken as RecordTypeDef, { plan: { v: 2 } });
    await staffRequest(db, broken as RecordTypeDef, 'requested');
    for (const type of [broken, whole]) await setCount(db, type as RecordTypeDef, LARGE);
    await expect(watch(db)).rejects.toThrow(/plan refused/);
    expect((await stateOf(db, whole as RecordTypeDef)).state).toBe('planned');
    expect(await platformRow(db, whole as RecordTypeDef)).toMatchObject({ state: 'planned' });
  }, 60_000);
});

describe('requests of staff', () => {
  it('a staff request is planned from 25,000 on and refused below with too_small', async () => {
    const [small, enough] = [item(), item([], 'x_enough')];
    const db = await tenantWith(small, enough);
    await setCount(db, small, 24_999);
    await setCount(db, enough, 25_000);
    for (const type of [small, enough]) await staffRequest(db, type, 'requested');
    await watch(db);
    expect((await stateOf(db, enough)).state).toBe('planned');
    expect(await platformRow(db, small)).toMatchObject({
      state: 'cancelled',
      last_error: { code: 'too_small' },
      type_key: 'x_item',
    });
    // Answered once, and not again when the type has grown to the size of a request.
    await setCount(db, small, 30_000);
    const row = await wholePlacement(db, small);
    await watch(db);
    expect(await wholePlacement(db, small)).toBe(row);
    await staffRequest(db, small, 'requested');
    await watch(db);
    expect((await stateOf(db, small)).state).toBe('planned');
  }, 60_000);

  it('an unknown type is refused once', async () => {
    const db = await tenantWith(item());
    const gone = item([], 'x_gone');
    await setCount(db, gone, LARGE);
    // Its size alone is no reason to write anything.
    await watch(db);
    expect(await wholePlacement(db, gone)).toBeNull();
    await staffRequest(db, gone, 'requested');
    await watch(db);
    expect(await platformRow(db, gone)).toMatchObject({
      state: 'cancelled',
      last_error: { code: 'unknown_type' },
      type_key: null,
    });
    const before = [await wholePlacement(db, gone), await writtenOf(db)];
    await watch(db);
    expect([await wholePlacement(db, gone), await writtenOf(db)]).toEqual(before);
  }, 60_000);

  it('a request cancelled before it was looked at is never planned, split or not', async () => {
    for (const layout of ['split', 'copying'] as const) {
      const [type, asked] = [item(), item([], 'x_asked')];
      const db = await tenantWith(type, asked);
      for (const t of [type, asked]) await setCount(db, t, 30_000);
      await staffRequest(db, type, 'requested');
      await staffRequest(db, type, 'cancel_requested');
      await setLayout(db, layout);
      for (let run = 0; run < 2; run++) await watch(db);
      expect((await stateOf(db, type)).state).toBe('flagged');
      expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled', last_error: null });
      expect(await plansWritten(db, type)).toBe(0);
      // Not by its size either.
      await setCount(db, type, LARGE);
      await watch(db);
      expect((await stateOf(db, type)).state).toBe('flagged');
    }
  }, 60_000);

  it('a cancelled type is planned again only after a new request', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    await cancelled(db, type);
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('cancelled');
    expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled' });
    await staffRequest(db, type, 'requested');
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('planned');
    expect(await plansWritten(db, type)).toBe(2);
  }, 60_000);

  it('a type moved back is not planned again by its size', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type);
    for (const state of ['reverting', 'reverted']) await setState(db, type, state);
    // As the way back leaves it: no request was ever answered.
    const progress = { withdrawn: { code: null, at: new Date(0).toISOString() } };
    await rewritePlacement(db, type, { progress });
    await setCount(db, type, 2 * LARGE);
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('reverted');
    await staffRequest(db, type, 'requested');
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('planned');
    expect(await phase(db)).toEqual([]);
    expect((await stateOf(db, type)).state).toBe('created');
  }, 60_000);

  it('a type cancelled and asked again goes on, though the old cancel still stands on the platform row', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    await cancelled(db, type);
    await staffRequest(db, type, 'requested');
    for (let run = 0; run < 3; run++) await watch(db);
    expect((await stateOf(db, type)).state).toBe('planned');
    // Nothing for the mover either: the cancel is answered.
    expect((await writtenOf(db)).starts).toBe(0);
    await phase(db);
    await watch(db);
    expect((await stateOf(db, type)).state).toBe('created');
  }, 60_000);

  it('a cancel given between the look and the plan still cancels', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, 30_000);
    await staffRequest(db, type, 'requested');
    let cancel = new Date(0);
    await watch(db, {
      schemaOf: async (tenantId) => {
        cancel = await staffRequest(db, type, 'cancel_requested');
        return defaultSchemaOf(tenantId);
      },
    });
    expect((await stateOf(db, type)).state).toBe('planned');
    await watch(db);
    expect((await writtenOf(db)).starts).toBe(1);
    await cancelMove(contextOf(db, type), cancel);
    expect((await stateOf(db, type)).state).toBe('cancelled');
  }, 60_000);

  it('a request on a type whose cancel is still being emptied is refused once that is done', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, 30_000);
    await staffRequest(db, type, 'requested');
    await watch(db);
    await phase(db);
    const at = await staffRequest(db, type, 'cancel_requested');
    // The run of the mover ends after the first change.
    let left = 0;
    const budget = { remainingMs: () => 0, expired: () => left++ >= 0 };
    expect(await cancelMove(contextOf(db, type, { budget }), at)).toEqual({ more: true });
    await setCount(db, type, 10);
    await staffRequest(db, type, 'requested');
    await watch(db);
    expect(await stateOf(db, type)).toMatchObject({
      state: 'cancelled',
      progress: { emptying: true },
    });
    expect((await writtenOf(db)).starts).toBe(1);
    await cancelMove(contextOf(db, type), at);
    await watch(db);
    expect(await platformRow(db, type)).toMatchObject({
      state: 'cancelled',
      last_error: { code: 'too_small' },
    });
  }, 60_000);

  it('a failed type asked to try again, and a window left open, start the mover', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type, { until: 'switching' });
    await rewritePlacement(db, type, { switch_started_at: daysAgo(1), failed_windows: 0 });
    await watch(db);
    expect(await stateOf(db, type)).toMatchObject({ state: 'ready' });
    expect(JSON.parse((await wholePlacement(db, type)) as string)).toMatchObject({
      failed_windows: 1,
    });
    expect((await writtenOf(db)).starts).toBe(1);
    // A slice of a moment ago: the mover is at work.
    const { progress } = await stateOf(db, type);
    const sliceAt = new Date().toISOString();
    await rewritePlacement(db, type, { progress: { ...progress, sliceAt } });
    await watch(db);
    expect((await writtenOf(db)).starts).toBe(1);
    await rewritePlacement(db, type, { state: 'failed', progress, updated_at: daysAgo(30) });
    await watch(db);
    expect((await writtenOf(db)).starts).toBe(1);
    await staffRequest(db, type, 'retry_requested');
    await watch(db);
    expect((await writtenOf(db)).starts).toBe(2);
    expect(await platformRow(db, type)).toMatchObject({ state: 'failed' });
  }, 60_000);

  it('the third window left open fails the type, and the log says so', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type, { until: 'switching' });
    const failures = () =>
      vi
        .mocked(console.log)
        .mock.calls.map((c) => String(c[0]))
        .filter((line) => line.startsWith('typemove.failed '));
    for (const failed_windows of [1, 2]) {
      await rewritePlacement(db, type, {
        state: 'switching',
        switch_started_at: daysAgo(1),
        failed_windows,
      });
      expect(failures()).toEqual([]);
      await watch(db);
    }
    expect(await stateOf(db, type)).toMatchObject({ state: 'failed', code: 'window_timeout' });
    const fields = { tenantId: db.tenantId, typeId: type.id, code: 'window_timeout' };
    expect(failures()).toEqual([`typemove.failed ${JSON.stringify(fields)}`]);
    expect(await platformRow(db, type)).toMatchObject({
      state: 'failed',
      last_error: { code: 'window_timeout' },
    });
  }, 60_000);
});

describe('the cap on generated tables', () => {
  it('at the cap it waits, and goes on when the cap is raised', async () => {
    await fill();
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    expect(await stateOf(db, type)).toMatchObject({ state: 'flagged', code: 'table_cap' });
    expect(await platformRow(db, type)).toMatchObject({
      state: 'flagged',
      last_error: { code: 'table_cap' },
    });
    seam.settings = { maxTablesPerDatabase: 1_000 };
    await watch(db);
    expect(await stateOf(db, type)).toMatchObject({ state: 'planned', code: null });
  }, 60_000);

  it('a second run at the cap leaves rev and updated_at as they are', async () => {
    await fill();
    const [large, asked] = [item(), item([], 'x_asked')];
    const db = await tenantWith(large, asked);
    await setCount(db, large, LARGE);
    await setCount(db, asked, 30_000);
    await staffRequest(db, asked, 'requested');
    await watch(db);
    const rows = () => Promise.all([large, asked].map((t) => wholePlacement(db, t)));
    const before = [await rows(), await writtenOf(db)];
    await watch(db);
    expect([await rows(), await writtenOf(db)]).toEqual(before);
  }, 60_000);

  it('a refused type asked again at the cap is shown as flagged with table_cap', async () => {
    await fill();
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, 10);
    await staffRequest(db, type, 'requested');
    await watch(db);
    expect(await platformRow(db, type)).toMatchObject({ last_error: { code: 'too_small' } });
    await setCount(db, type, 30_000);
    await staffRequest(db, type, 'requested');
    await watch(db);
    expect(await platformRow(db, type)).toMatchObject({
      state: 'flagged',
      last_error: { code: 'table_cap' },
    });
    // A cancel of a type that waits is answered at once, and stays answered.
    await staffRequest(db, type, 'cancel_requested');
    await watch(db);
    expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled', last_error: null });
  }, 60_000);

  it('a type that waits by its size is withdrawn by a cancel', async () => {
    await fill();
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    await staffRequest(db, type, 'cancel_requested');
    seam.settings = { maxTablesPerDatabase: 1_000 };
    for (let run = 0; run < 2; run++) await watch(db);
    expect((await stateOf(db, type)).state).toBe('flagged');
    expect(await platformRow(db, type)).toMatchObject({ state: 'cancelled', last_error: null });
  }, 60_000);
});

describe('planning again', () => {
  it('a type planned again starts without its old error and its failed windows', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, 30_000);
    await staffRequest(db, type, 'requested');
    await watch(db);
    await cancelled(db, type);
    const { progress } = await stateOf(db, type);
    await rewritePlacement(db, type, {
      last_error: { code: 'check_failed' },
      failed_windows: 2,
      progress: { ...progress, emptying: true, cursor: newId() },
    });
    await staffRequest(db, type, 'requested');
    await watch(db);
    const row = JSON.parse((await wholePlacement(db, type)) as string);
    expect(row).toMatchObject({ state: 'planned', last_error: null, failed_windows: 0 });
    expect(row.progress).not.toHaveProperty('emptying');
    expect(row.progress).not.toHaveProperty('withdrawn');
    expect(row.progress).not.toHaveProperty('cursor');
  }, 60_000);

  it('a type planned again keeps the column of a field that took another type and asks for no index there', async () => {
    const type = item([
      ['x_size', 'number'],
      ['x_notes', 'longText'],
    ]);
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    await phase(db);
    await cancelled(db, type);
    const since = retyped(retyped(type, 'x_size', 'text'), 'x_notes', 'text');
    const late = withField(since, ['x_late', 'number', { indexed: true }]);
    await publishRetyped(db, late, 'x_size', 'x_notes');
    await staffRequest(db, type, 'requested');
    await watch(db);
    const { plan, rows } = await columnsAsked(db, type);
    const [size, notes] = [fid(type, 'x_size'), fid(type, 'x_notes')];
    expect([...plan.keys()]).toEqual(late.fields.map((f) => f.id));
    expect(plan.get(size)).toMatchObject({ kind: 'numeric', text: false, indexed: false });
    expect(plan.get(notes)).toMatchObject({ kind: 'text', text: false, indexed: false });
    expect(rows.get(size)).toMatchObject({ kind: 'numeric', state: 'live', index: 'none' });
    expect(rows.get(fid(late, 'x_late'))).toMatchObject({ state: 'requested', index: 'requested' });
    await phase(db);
    expect(await stateOf(db, type)).toMatchObject({ state: 'created', code: null });
    expect((await columnsAsked(db, type)).rows.get(notes)).toMatchObject({ index: 'none' });
  }, 60_000);

  it('a column that was never made takes the kind the field has now', async () => {
    const type = item([['x_size', 'number']]);
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    await watch(db);
    await cancelled(db, type);
    await publishRetyped(db, retyped(type, 'x_size', 'text'), 'x_size');
    await staffRequest(db, type, 'requested');
    await watch(db);
    const { plan, rows } = await columnsAsked(db, type);
    expect(plan.get(fid(type, 'x_size'))).toMatchObject({
      kind: 'text',
      text: true,
      indexed: true,
    });
    expect(rows.get(fid(type, 'x_size'))).toMatchObject({ kind: 'text', index: 'requested' });
    await phase(db);
    expect(await stateOf(db, type)).toMatchObject({ state: 'created', code: null });
  }, 60_000);

  it('the plan keeps the place of every column, and a field that left as it was', () => {
    const type = item([['x_size', 'number', { indexed: true }]]);
    const [name, size] = type.fields.map((f) => f.id) as [string, string];
    const column = (fieldId: string, indexed = false) =>
      ({ fieldId, kind: 'numeric', text: false, indexed }) as const;
    const gone = column(newId(), true);
    const made = (fieldId: string) => ({ ...column(fieldId), state: 'live' as const });
    const wanted = [
      { fieldId: name, kind: 'text', text: true, indexed: false } as const,
      column(size, true),
    ];
    expect(
      plannedColumns([gone, column(size)], [made(gone.fieldId), made(size)], type, wanted),
    ).toEqual([gone, column(size, true), wanted[0]]);
    const many = Array.from({ length: TYPE_MOVE_MAX_COLUMNS }, () => column(newId()));
    expect(plannedColumns(many, [], type, wanted)).toEqual(many);
  });
});

describe('moved types', () => {
  it('new and newly indexed fields of a moved type are requested', async () => {
    const type = item([['x_size', 'number']]);
    const db = await tenantWith(type);
    await moveType(db, type);
    const late = withField(
      {
        ...type,
        fields: type.fields.map((f) => (f.key === 'x_size' ? { ...f, indexed: true } : f)),
      },
      ['x_late', 'date', { indexed: true }],
    );
    await publishTypes(db, [late]);
    await watch(db);
    const { plan, rows } = await columnsAsked(db, type);
    expect(rows.get(fid(late, 'x_late'))).toMatchObject({ state: 'requested', index: 'requested' });
    expect(rows.get(fid(type, 'x_size'))).toMatchObject({ state: 'live', index: 'requested' });
    expect(plan.get(fid(late, 'x_late'))).toMatchObject({ kind: 'date', indexed: true });
    expect(await platformRow(db, type)).toMatchObject({ state: 'moved', ddl_pending: true });
    // The type leaves the configuration: it is served, and nothing is asked for.
    await publishTypes(db, [item([], 'x_other')]);
    const before = await wholePlacement(db, type);
    await watch(db);
    expect(await wholePlacement(db, type)).toBe(before);
  }, 60_000);

  it('a settled move is left alone after seven days', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type);
    const compared = newProcess();
    const reported = async () => {
      seam.reports = [];
      await watch(db, { compared });
      return seam.reports;
    };
    expect(await reported()).toEqual([type.id]);
    await rewritePlacement(db, type, {
      moved_at: daysAgo(20),
      cleaned_at: daysAgo(12),
      updated_at: daysAgo(6.9),
    });
    expect(await reported()).toEqual([type.id]);
    await rewritePlacement(db, type, { updated_at: daysAgo(7.1) });
    expect(await reported()).toEqual([]);
    expect((await writtenOf(db)).starts).toBe(0);
    // Not cleaned yet: that is work, however long nothing changed.
    await rewritePlacement(db, type, { cleaned_at: null });
    expect(await reported()).toEqual([type.id]);
    expect((await writtenOf(db)).starts).toBe(1);
  }, 60_000);

  it('a field added thirty days after the move gets its column and index', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type);
    const [first, second] = [newProcess(), newProcess()];
    await watch(db, { compared: first });
    const old = { moved_at: daysAgo(30), cleaned_at: daysAgo(22), updated_at: daysAgo(22) };
    await rewritePlacement(db, type, old);
    // Another process looked last.
    await watch(db, { compared: second });
    const late = withField(type, ['x_late', 'number', { indexed: true }]);
    await publishTypes(db, [late]);
    await watch(db, { compared: first });
    expect(await platformRow(db, type)).toMatchObject({ ddl_pending: true });
    await phase(db);
    expect((await columnsAsked(db, type)).rows.get(fid(late, 'x_late'))).toMatchObject({
      state: 'added',
      index: 'ready',
    });
    // The column is filled by the mover.
    await watch(db, { compared: second });
    expect((await writtenOf(db)).starts).toBe(1);
  }, 60_000);

  it('a publish that changes no column leaves the placement row as it is', async () => {
    const type = item();
    const db = await tenantWith(type);
    await moveType(db, type);
    await rewritePlacement(db, type, { cleaned_at: daysAgo(1), updated_at: daysAgo(30) });
    const before = await wholePlacement(db, type);
    const processes = [newProcess(), newProcess()];
    for (const compared of processes) await watch(db, { compared });
    await publishTypes(db, [type, item([], 'x_other')]);
    const written = await writtenOf(db);
    for (const compared of processes) await watch(db, { compared });
    expect(await wholePlacement(db, type)).toBe(before);
    expect(await writtenOf(db)).toEqual(written);
  }, 60_000);
});

describe('what a run costs and reports', () => {
  it('a run without work writes nothing: one read, one platform call', async () => {
    const [type, plain] = [item(), item([], 'x_plain')];
    const db = await tenantWith(type, plain);
    await setCount(db, plain, LARGE - 1);
    await moveType(db, type);
    const settled = { moved_at: daysAgo(40), cleaned_at: daysAgo(30), updated_at: daysAgo(30) };
    await rewritePlacement(db, type, settled);
    const compared = newProcess();
    await watch(db, { compared });
    const before = [
      await wholePlacement(db, type),
      await platformRow(db, type),
      await writtenOf(db),
    ];
    const counted = countedDb(db);
    Object.assign(seam, { looks: 0, reports: [] });
    const schemaOf = vi.fn(defaultSchemaOf);
    await watchRecordTypeMoves(watchContext(counted.db), { compared, schemaOf });
    expect(counted.seen).toEqual({ reads: 1, statements: 1 });
    expect(seam).toMatchObject({ looks: 1, reports: [] });
    expect(schemaOf).not.toHaveBeenCalled();
    expect([
      await wholePlacement(db, type),
      await platformRow(db, type),
      await writtenOf(db),
    ]).toEqual(before);
  }, 60_000);

  it('every placement is mirrored after a change', async () => {
    const types = [item(), item([], 'x_small'), item([], 'x_asked'), item([], 'x_old')] as const;
    const [large, small, asked, old] = types;
    const db = await tenantWith(...types);
    await setCount(db, large, LARGE);
    await setCount(db, asked, 25_000);
    for (const type of [small, asked]) await staffRequest(db, type, 'requested');
    await moveType(db, old);
    // The first report that fails does not keep the others from theirs.
    seam.lost = (typeId) => typeId === [...types].map((t) => t.id).sort()[0];
    await expect(watch(db)).rejects.toThrow('the report was lost');
    seam.lost = () => false;
    seam.reports = [];
    await watch(db);
    expect([...seam.reports].sort()).toEqual(types.map((t) => t.id).sort());
    const shown = await Promise.all(types.map((t) => platformRow(db, t)));
    expect(shown.map((r) => [r?.type_key, r?.state, r?.ddl_pending])).toEqual([
      ['x_item', 'planned', true],
      ['x_small', 'cancelled', false],
      ['x_asked', 'planned', true],
      ['x_old', 'moved', false],
    ]);
    // Ids, the short key, counts and codes; no label.
    expect(JSON.stringify(shown)).not.toMatch(/label/i);
  }, 60_000);

  it('killed between the change and its report, the next run reports it', async () => {
    const type = item();
    const db = await tenantWith(type);
    await setCount(db, type, LARGE);
    const compared = newProcess();
    const killed = async () => {
      seam.lost = () => true;
      await expect(watch(db, { compared })).rejects.toThrow('the report was lost');
      seam.lost = () => false;
    };
    await killed();
    expect((await stateOf(db, type)).state).toBe('planned');
    expect(await platformRow(db, type)).toBeNull();
    await watch(db, { compared });
    expect(await platformRow(db, type)).toMatchObject({ state: 'planned', ddl_pending: true });
    expect(await plansWritten(db, type)).toBe(1);
    await phase(db);

    // The switch, whose report never came.
    for (const state of ['copying', 'ready', 'switching', 'moved']) await setState(db, type, state);
    await rewritePlacement(db, type, { moved_at: daysAgo(1) });
    await killed();
    expect(await platformRow(db, type)).toMatchObject({ state: 'created' });
    await watch(db, { compared });
    expect(await platformRow(db, type)).toMatchObject({ state: 'moved' });

    // A column that was asked for.
    await publishTypes(db, [withField(type, ['x_late', 'number'])]);
    await killed();
    expect(await platformRow(db, type)).toMatchObject({ ddl_pending: false });
    await watch(db, { compared });
    expect(await platformRow(db, type)).toMatchObject({ ddl_pending: true });

    // The cleaning.
    await rewritePlacement(db, type, { cleaned_at: daysAgo(0) });
    await killed();
    expect(await platformRow(db, type)).toMatchObject({ cleaned_at: null });
    await watch(db, { compared });
    expect((await platformRow(db, type))?.cleaned_at).not.toBeNull();
  }, 60_000);

  it('the count job looks at a large workspace within ten minutes and costs an ordinary one no statement more', async () => {
    const run = async (db: TenantDb) => {
      const counted = countedDb(db);
      Object.assign(seam, { looks: 0 });
      await refreshRecordCounts(jobContext(counted.db));
      return { ...counted.seen, looks: seam.looks };
    };
    const type = item();
    const ordinary = await tenantWith(type);
    await seed(ordinary, type, named(type, 2, 'x_name'));
    await run(ordinary);
    // The two statements the count job had before.
    expect(await run(ordinary)).toEqual({ reads: 1, statements: 2, looks: 0 });
    const empty = await tenantWith(item());
    expect(await run(empty)).toEqual({ reads: 1, statements: 2, looks: 0 });

    vi.stubEnv('TYPE_MOVE_STAFF_MIN', '2');
    expect(await run(ordinary)).toEqual({ reads: 2, statements: 3, looks: 1 });
    vi.unstubAllEnvs();
    await moveType(ordinary, type, { empty: true });
    // The first look at a moved type compares its columns, for which a counted handle is not made.
    await refreshRecordCounts(jobContext(ordinary));
    expect((await run(ordinary)).looks).toBe(1);
    expect(await platformRow(ordinary, type)).toMatchObject({ state: 'moved', live_count: '2' });
  }, 60_000);
});

it('its schedule is hourly and wakes a sleeping database, and it goes on for a shut account', () => {
  resetJobs();
  registerRecordTypeMovesWatchJob();
  registerRecordTypeMovesWatchJob();
  expect(jobByName(RECORD_TYPE_MOVES_WATCH_JOB)).toMatchObject({
    queue: 'bulk',
    feature: 'core',
    account: 'records',
  });
  const [schedule] = registeredSchedules();
  expect(schedule).toMatchObject({ name: 'recordTypeMoves.watch', everySeconds: 3_600 });
  expect(schedule?.mayWait).not.toBe(true);
  resetJobs();
});

/** What the runner gives the handler of `records.counts`. */
function jobContext(db: TenantDb): Parameters<typeof refreshRecordCounts>[0] {
  return {
    ...watchContext(db),
    job: 'records.counts',
    tenantId: db.tenantId,
    attempt: 1,
    lastAttempt: false,
    idempotencyKey: newId(),
    // A counted handle does not write.
    commit: (change) => commitChange(getTenantDb(db.tenantId), change),
  };
}

/** The layout of the tenant's records, as `pnpm db:storage` leaves it on its way back. */
async function setLayout(db: TenantDb, records: 'split' | 'copying'): Promise<void> {
  await setRecordStorage(db.tenantId, records);
}
