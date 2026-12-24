// The store of the planner's runs (TADAS10a; autobuild/SPEC.md Q41.1401, Q41.1423, Q41.1430): one
// test per row and column of the brief's table of states, each with every value it writes; the
// five writers with their own and with a lost lease in each state; how waits and idle time move
// the deadline; the summary of the last run; the deletion of old runs; the limit of `work`; what
// the audit rows hold. The time is an argument, so nothing here waits. Two workers at once:
// runs-two.test.ts.
import {
  type Actor,
  getTenantDb,
  type JsonObject,
  type TenantDb,
  type TenantWriteTx,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, withConn } from '@erp/db/testing';
import { closeJobsHarness, runJobsUntilIdle } from '@erp/jobs/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  CLEAR_AT_ONCE,
  clearOldRuns,
  countAsk,
  endRun,
  freeRun,
  type Held,
  lastRun,
  MAX_WORK_BYTES,
  openRun,
  openRunOf,
  type RunRow,
  readRun,
  replaceSummary,
  storeStage,
  type TakenRun,
  takeRun,
  waitRun,
  wakeRun,
} from '../../../src/advertising/planner/runs.ts';
import { patchPlannerState, readPlannerState } from '../../../src/advertising/planner/state.ts';

const HOUR = 3_600;
const DAY = 24 * HOUR;
/** The instant `seconds` after the runs of this file open. */
const at = (seconds: number) =>
  new Date(Date.parse('2026-12-10T08:00:00Z') + seconds * 1_000).toISOString();
const T0 = at(0);
const actor: Actor = { userId: null, staffId: null, requestId: 'planner-runs-test' };
const HASH = 'a'.repeat(64);

afterAll(() => closeJobsHarness());

const newDb = async () => getTenantDb((await createTestTenant()).tenantId);
const open = (db: TenantDb, now = T0, causeMark: string | null = null) =>
  openRun(db, actor, { cause: 'start', causeMark, stage: 'gather', work: { a: 1 }, now });
const take = (db: TenantDb, now: string) => takeRun(db, actor, { now });
async function taken(db: TenantDb, now: string): Promise<TakenRun & Held> {
  const got = await take(db, now);
  if (got === null) throw new Error('the run was not given');
  return { ...got, runId: got.run.id };
}
const current = async (db: TenantDb) => (await lastRun(db)) as RunRow;
const secondsBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / 1_000;

/** Rows as the migrator reads them: the app may not read audit and outbox. */
const asMigrator = <R>(db: TenantDb, sql: string) =>
  withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [db.tenantId]);
    const rows = (await c.query(sql, [db.tenantId])) as R[];
    await c.query('commit');
    return rows;
  });
type Audit = { action: string; object_id: string; detail: JsonObject };
const audits = (db: TenantDb) =>
  asMigrator<Audit>(
    db,
    `select action, object_id, detail from (
       select tenant_id, at, id, action, object_id, detail from tenant.audit_log
       union all select tenant_id, at, id, action, object_id, detail from tenant.audit_log_v2) a
      where tenant_id = $1::uuid order by at, id`,
  );

/** An open run in one state of the table, looked at `now`; `held` is the last lease given. */
interface State {
  db: TenantDb;
  run: RunRow;
  held: Held;
  now: string;
  own: string;
}
const OTHER_LEASE = newId();
async function opened() {
  const db = await newDb();
  const own = newId();
  const { run } = await open(db, T0, own);
  return { db, own, run, held: { runId: run.id, leaseId: OTHER_LEASE } };
}
async function leased(now: string): Promise<State> {
  const s = await opened();
  const { leaseId } = await taken(s.db, T0);
  return { ...s, held: { ...s.held, leaseId }, run: await current(s.db), now };
}
async function waiting(until: string | null, now: string): Promise<State> {
  const s = await leased(now);
  await waitRun(s.db, actor, { ...s.held, waitingFor: 'allowance', until, now: at(10) });
  return { ...s, run: await current(s.db) };
}
const states = {
  ready: async (): Promise<State> => {
    const s = await leased(at(900));
    await freeRun(s.db, actor, { ...s.held, now: at(10) });
    return { ...s, run: await current(s.db) };
  },
  leased: () => leased(at(59)),
  'lease ran out': () => leased(at(60 + 15)),
  'waiting, end ahead': () => waiting(at(HOUR), at(HOUR - 1)),
  'waiting, end reached': () => waiting(at(HOUR), at(HOUR + 30)),
  'waiting without an end': () => waiting(null, at(HOUR)),
  ended: async (): Promise<State> => {
    const s = await leased(at(20));
    await endRun(s.db, actor, { ...s.held, status: 'done', error: null, summary: {}, now: at(10) });
    return { ...s, run: await current(s.db) };
  },
};

/** What `takeRun` writes on `run`, with a deadline `moved` seconds later. */
const afterTake = (run: RunRow, got: TakenRun, now: string, moved: number): RunRow => ({
  ...run,
  leaseId: got.leaseId,
  leaseUntil: new Date(Date.parse(now) + 60_000).toISOString(),
  attempt: run.attempt + 1,
  waitingFor: null,
  waitingSince: null,
  waitUntil: null,
  deadlineAt: new Date(Date.parse(run.deadlineAt) + moved * 1_000).toISOString(),
  progressAt: now,
});
async function gives(s: State, idleSeconds: number, moved: number) {
  const got = await taken(s.db, s.now);
  expect(got.idleSeconds).toBe(idleSeconds);
  expect(got.leaseId).not.toBe(s.held.leaseId);
  expect(got.run).toEqual(afterTake(s.run, got, s.now, moved));
  expect(await current(s.db)).toEqual(got.run);
}
async function refuses(s: State) {
  expect(await take(s.db, s.now)).toBeNull();
  expect(await current(s.db)).toEqual(s.run);
}
const wake = (s: State, mark = newId(), waitingFor = 'allowance') =>
  wakeRun(s.db, actor, { waitingFor, mark, now: s.now });
async function wakes(s: State) {
  const mark = newId();
  expect(await wake(s, mark)).toBe(true);
  expect(await current(s.db)).toEqual({ ...s.run, waitUntil: s.now, wokenBy: mark });
}
async function sleeps(s: State, mark?: string, waitingFor?: string) {
  expect(await wake(s, mark, waitingFor)).toBe(false);
  expect(await current(s.db)).toEqual(s.run);
}

describe('takeRun', () => {
  it('ready: gives it; idle since the last progress, above ten minutes on the deadline', async () => {
    await gives(await states.ready(), 890, 890);
  });
  it('ready: idle time of ten minutes stays the run’s own', async () => {
    const s = await states.ready();
    await gives({ ...s, now: at(610) }, 600, 0);
  });
  it('leased: null', async () => refuses(await states.leased()));
  it('lease ran out: gives it; idle since the lease', async () => {
    await gives(await states['lease ran out'](), 15, 0);
  });
  it('lease ran out: at its very end already', async () => {
    await gives({ ...(await states.leased()), now: at(60) }, 0, 0);
  });
  it('waiting, end ahead: null', async () => refuses(await states['waiting, end ahead']()));
  it('waiting, end reached: gives it; the deadline moves by the wait', async () => {
    await gives(await states['waiting, end reached'](), 30, HOUR - 10);
  });
  it('waiting, end reached long ago: the deadline moves by the wait and the idle time', async () => {
    const s = await states['waiting, end reached']();
    await gives({ ...s, now: at(2 * HOUR) }, HOUR, 2 * HOUR - 10);
  });
  it('waiting without an end: gives it; all of it was the wait', async () => {
    await gives(await states['waiting without an end'](), 0, HOUR - 10);
  });
  it('ended, or no run: null', async () => {
    await refuses(await states.ended());
    const db = await newDb();
    expect(await take(db, T0)).toBeNull();
    expect(await audits(db)).toEqual([]);
  });
});

describe('wakeRun', () => {
  it('ready: false', async () => sleeps(await states.ready()));
  it('leased: false', async () => sleeps(await states.leased()));
  it('lease ran out: false', async () => sleeps(await states['lease ran out']()));
  it('waiting, end ahead: the wait ends now, by this mark', async () => {
    await wakes(await states['waiting, end ahead']());
  });
  it('waiting, end reached: false, it is over', async () => {
    await sleeps(await states['waiting, end reached']());
  });
  it('waiting without an end: the wait ends now, by this mark', async () => {
    await wakes(await states['waiting without an end']());
  });
  it('ended, or no run: false', async () => {
    await sleeps(await states.ended());
    const db = await newDb();
    expect(await wakeRun(db, actor, { waitingFor: 'rates', mark: newId(), now: T0 })).toBe(false);
  });
  it('another wait, or the run’s own mark: false', async () => {
    const s = await states['waiting, end ahead']();
    await sleeps(s, newId(), 'rates');
    await sleeps(s, s.own);
    await sleeps(s, s.own.toUpperCase());
  });
  it('the same mark ends a wait once, another one ends the next', async () => {
    const s = await states['waiting, end ahead']();
    const mark = newId();
    expect(await wake(s, mark)).toBe(true);
    expect(await wake(s, newId())).toBe(false);
    const again = await taken(s.db, s.now);
    expect(again.run.wokenBy).toBe(mark);
    await waitRun(s.db, actor, { ...again, waitingFor: 'allowance', until: null, now: s.now });
    expect(await wake(s, mark)).toBe(false);
    expect(await wake(s, newId())).toBe(true);
  });
});

/** The five writers of a worker, each answering whether it wrote. */
const writers: Record<string, (db: TenantDb, held: Held, now: string) => Promise<boolean>> = {
  storeStage: async (db, held, now) =>
    (await storeStage(db, actor, { ...held, stage: 'texts', work: { b: 2 }, now })) === 'stored',
  freeRun: async (db, held, now) => (await freeRun(db, actor, { ...held, now })) === 'stored',
  waitRun: async (db, held, now) =>
    (await waitRun(db, actor, { ...held, waitingFor: 'rates', until: null, now })) === 'stored',
  countAsk: (db, held, now) => countAsk(db, actor, { ...held, most: 9, now }),
  endRun: async (db, held, now) =>
    (await endRun(db, actor, {
      ...held,
      status: 'failed',
      error: 'x',
      summary: {},
      now,
    })) === 'stored',
};

describe('the writers of a worker', () => {
  it.each(['leased', 'lease ran out'] as const)('%s: own writes, another one not', async (name) => {
    for (const [writer, call] of Object.entries(writers)) {
      const s = await states[name]();
      expect([writer, await call(s.db, { ...s.held, leaseId: OTHER_LEASE }, s.now)]).toEqual([
        writer,
        false,
      ]);
      expect(await current(s.db)).toEqual(s.run);
      expect([writer, await call(s.db, s.held, s.now)]).toEqual([writer, true]);
      expect(await current(s.db)).not.toEqual(s.run);
    }
  });
  it.each([
    'ready',
    'waiting, end ahead',
    'waiting, end reached',
    'waiting without an end',
    'ended',
  ] as const)('%s: neither the last lease nor another one writes', async (name) => {
    const s = await states[name]();
    for (const [writer, call] of Object.entries(writers)) {
      for (const leaseId of [s.held.leaseId, OTHER_LEASE, 'no-id']) {
        expect([writer, await call(s.db, { ...s.held, leaseId }, s.now)]).toEqual([writer, false]);
      }
    }
    expect(await current(s.db)).toEqual(s.run);
  });

  const released = { leaseId: null, leaseUntil: null };
  it('storeStage: the next stage, its columns, attempt 0', async () => {
    const s = await states['lease ran out']();
    const set = { brief: { n: 1 }, briefHash: HASH, instructionHash: HASH, planId: newId() };
    const input = { ...s.held, stage: 'texts', work: { b: [2] }, now: s.now };
    await storeStage(s.db, actor, { ...input, set: { ...set, planVersion: 3 } });
    const stored = {
      ...{ ...s.run, ...released, ...set, planVersion: 3 },
      ...{ stage: 'texts', work: { b: [2] }, attempt: 0, progressAt: s.now },
    };
    expect(await current(s.db)).toEqual(stored);
    const next = await taken(s.db, s.now);
    await storeStage(s.db, actor, { ...input, ...next, set: { brief: null } });
    expect(await current(s.db)).toEqual({ ...stored, brief: null });
  });
  it('storeStage: decides under the lock from the row as it is', async () => {
    const s = await states.leased();
    const decide = async (_tx: unknown, run: RunRow) => ({ stage: 'ask', work: { was: run.work } });
    expect(await storeStage(s.db, actor, { ...s.held, decide, now: s.now })).toBe('stored');
    expect(await current(s.db)).toMatchObject({ stage: 'ask', work: { was: { a: 1 } } });
  });
  it('freeRun: the lease goes, the attempt stays', async () => {
    const s = await states.leased();
    await freeRun(s.db, actor, { ...s.held, now: s.now });
    expect(await current(s.db)).toEqual({ ...s.run, ...released, progressAt: s.now });
    expect((await taken(s.db, s.now)).run.attempt).toBe(2);
  });
  it('waitRun: no attempt is counted', async () => {
    const s = await states.leased();
    const until = at(DAY);
    await waitRun(s.db, actor, { ...s.held, waitingFor: 'allowance', until, now: s.now });
    const wait = { waitingFor: 'allowance', waitingSince: s.now, waitUntil: until };
    const expected = { ...s.run, ...released, ...wait, attempt: 0, progressAt: s.now };
    expect(await current(s.db)).toEqual(expected);
  });
  it('countAsk: one more each time, never above the most', async () => {
    const s = await states.leased();
    const ask = () => countAsk(s.db, actor, { ...s.held, most: 2, now: s.now });
    expect([await ask(), await ask(), await ask()]).toEqual([true, true, false]);
    expect(await current(s.db)).toEqual({ ...s.run, asks: 2 });
  });
  it('endRun: only the summary stays of the work, and another run can open', async () => {
    const s = await states.leased();
    const end = { status: 'needs', error: 'place_missing', summary: { needs: ['place'] } } as const;
    await endRun(s.db, actor, { ...s.held, ...end, set: { planVersion: 4 }, now: s.now });
    const { summary, ...codes } = end;
    const ended = { ...s.run, ...released, ...codes, work: summary, planVersion: 4 };
    expect(await current(s.db)).toEqual({ ...ended, endedAt: s.now });
    const next = await open(s.db, at(100));
    expect(next).toMatchObject({ opened: true, run: { startedAt: at(100) } });
    expect(await openRunOf(s.db)).toEqual(next.run);
  });
  it('a run whose work and brief somebody emptied goes on', async () => {
    const s = await states.leased();
    await storeStage(s.db, actor, {
      ...s.held,
      stage: 'ask',
      work: {},
      set: { brief: null },
      now: s.now,
    });
    const next = await taken(s.db, s.now);
    expect(next.run).toMatchObject({ work: {}, brief: null });
    expect(await writers.endRun?.(s.db, next, s.now)).toBe(true);
  });
});

describe('waits and idle time', () => {
  it.each(['by its time', 'by a wake'])('waits 47 hours, ends %s, dies, goes on', async (how) => {
    const byTime = how === 'by its time';
    const s = await waiting(byTime ? at(47 * HOUR) : at(90 * HOUR), at(47 * HOUR));
    if (!byTime) await wakes(s);
    const first = await taken(s.db, at(47 * HOUR + 5));
    expect(first.idleSeconds).toBe(5);
    expect(secondsBetween(s.run.deadlineAt, first.run.deadlineAt)).toBe(47 * HOUR - 10);
    const second = await taken(s.db, at(47 * HOUR + 5 + 60 + 7));
    expect(second.idleSeconds).toBe(7);
    expect(second.run.deadlineAt).toBe(first.run.deadlineAt);
    expect(second.run.attempt).toBe(2);
  });
  it('ten retries over an hour cost the run its hour', async () => {
    const { db, run } = await opened();
    let idle = 0;
    for (let i = 1; i <= 10; i++) {
      const got = await taken(db, at(i * 360));
      idle += got.idleSeconds;
      await freeRun(db, actor, { ...got, now: at(i * 360 + 20) });
    }
    const after = await current(db);
    expect(after.attempt).toBe(10);
    expect(secondsBetween(run.deadlineAt, after.deadlineAt)).toBeLessThanOrEqual(idle);
    expect(after.deadlineAt).toBe(run.deadlineAt);
  });
  it('tells 25 idle hours, once', async () => {
    const { db, run } = await opened();
    const got = await taken(db, at(25 * HOUR));
    expect(got.idleSeconds).toBe(25 * HOUR);
    expect(secondsBetween(run.deadlineAt, got.run.deadlineAt)).toBe(25 * HOUR);
    expect((await taken(db, at(25 * HOUR + 61))).idleSeconds).toBe(1);
  });
  it('a worker whose clock is behind takes nothing off the deadline', async () => {
    const { db, run } = await opened();
    const got = await taken(db, at(-30));
    expect([got.idleSeconds, got.run.deadlineAt]).toEqual([0, run.deadlineAt]);
    const wait = { ...got, waitingFor: 'rates', until: at(-HOUR), now: at(5) };
    await waitRun(db, actor, wait);
    const next = await taken(db, at(3));
    expect([next.idleSeconds, next.run.deadlineAt]).toEqual([0, run.deadlineAt]);
  });
});

describe('opening', () => {
  it('stores the run with a deadline of 48 hours', async () => {
    const { run, own } = await opened();
    const names = ['brief', 'briefHash', 'instructionHash', 'planId', 'planVersion', 'leaseId'];
    const more = ['leaseUntil', 'waitingFor', 'waitingSince', 'waitUntil', 'wokenBy', 'error'];
    const empty = Object.fromEntries([...names, ...more, 'endedAt'].map((name) => [name, null]));
    expect(run).toEqual({
      ...{ ...empty, id: run.id, status: 'open', cause: 'start', causeMark: own },
      ...{ stage: 'gather', work: { a: 1 }, asks: 0, attempt: 0 },
      ...{ startedAt: T0, progressAt: T0, deadlineAt: at(48 * HOUR) },
    });
  });
  it('gives the open run back as it is, and tells `also`', async () => {
    const s = await states.leased();
    const seen: unknown[] = [];
    const input = { cause: 'staff', causeMark: newId(), stage: 'x', now: s.now };
    const also = async (_tx: unknown, run: RunRow, fresh: boolean) => {
      seen.push(run, fresh);
    };
    expect(await openRun(s.db, actor, { ...input, also })).toEqual({ run: s.run, opened: false });
    expect(await openRun(s.db, actor, input)).toEqual({ run: s.run, opened: false });
    expect(seen).toEqual([s.run, false]);
  });
  it('a run opened by a worker whose clock is behind is still the last one', async () => {
    const s = await states.ended();
    const { run } = await open(s.db, at(-5));
    expect(await endAll(s.db, at(-4))).toBe('stored');
    expect(await current(s.db)).toMatchObject({ id: run.id, deadlineAt: at(48 * HOUR - 5) });
  });
});

/** Takes and ends the open run. */
async function endAll(db: TenantDb, now: string, summary: JsonObject = {}) {
  return endRun(db, actor, {
    ...(await taken(db, now)),
    status: 'done',
    error: null,
    summary,
    now,
  });
}

describe('a throw writes nothing', () => {
  const boom = new Error('boom');
  const write = async (tx: TenantWriteTx): Promise<never> => {
    await patchPlannerState(tx, () => ({ splitOpen: true }), T0);
    throw boom;
  };
  it('`also` of openRun', async () => {
    const db = await newDb();
    const input = { cause: 'start', causeMark: null, stage: 'gather', now: T0 };
    await expect(openRun(db, actor, { ...input, also: write })).rejects.toBe(boom);
    expect(await lastRun(db)).toBeNull();
    expect(await readPlannerState(db)).toMatchObject({ splitOpen: false });
    expect(await audits(db)).toEqual([]);
  });
  it('`also` and `decide` of the writers', async () => {
    const s = await states.leased();
    const base = { ...s.held, now: s.now, also: write };
    const calls = [
      storeStage(s.db, actor, { ...base, stage: 'texts', work: {} }),
      storeStage(s.db, actor, { ...s.held, now: s.now, decide: write }),
      waitRun(s.db, actor, { ...base, waitingFor: 'rates', until: null }),
      endRun(s.db, actor, { ...base, status: 'done', error: null, summary: {} }),
    ];
    for (const result of await Promise.allSettled(calls)) {
      expect(result).toEqual({ status: 'rejected', reason: boom });
    }
    expect(await current(s.db)).toEqual(s.run);
    expect(await readPlannerState(s.db)).toMatchObject({ splitOpen: false });
  });
  it('`also` of a lost run does not run', async () => {
    const s = await states.ready();
    const input = { ...s.held, now: s.now, stage: 'texts', work: {}, also: write };
    expect(await storeStage(s.db, actor, input)).toBe('lost');
  });
});

describe('the limit of `work`', () => {
  /** An object of `bytes` bytes as `jsonb::text` prints it; `JSON.stringify` makes 2,000 less. */
  const sized = (bytes: number): JsonObject => {
    const list = Array.from({ length: 2_000 }, () => 1);
    return { list, text: 'x'.repeat(bytes - 5_999 - '{"list": , "text": ""}'.length - 1) };
  };
  it('is measured as the table does: the last byte fits, one more is refused', async () => {
    const s = await states.leased();
    const over = sized(MAX_WORK_BYTES + 1);
    expect(JSON.stringify(over).length).toBeLessThan(MAX_WORK_BYTES);
    const refusal = (path: string, code = 'too_large') => ({ issues: [{ path, code }] });
    const input = { ...s.held, now: s.now };
    const store = (work: JsonObject) => storeStage(s.db, actor, { ...input, stage: 'x', work });
    await expect(store(over)).rejects.toMatchObject(refusal('work'));
    await expect(store({ t: 'a\u0000b' })).rejects.toMatchObject(refusal('work', 'not_storable'));
    const end = { ...input, status: 'done', error: null, summary: over } as const;
    await expect(endRun(s.db, actor, end)).rejects.toMatchObject(refusal('summary'));
    expect(await current(s.db)).toEqual(s.run);
    expect(await store(sized(MAX_WORK_BYTES))).toBe('stored');
  });
  it('a code without its shape is refused without the row', async () => {
    const s = await states.leased();
    const bad = { ...s.held, now: s.now, stage: 'No code', work: { secret: 'words' } };
    const error = await storeStage(s.db, actor, bad).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect(String(error)).toBe('TypeError: stage has no shape');
    expect(() => takeRun(s.db, actor, { now: '2026-12-10 08:00' })).toThrow('UTC instant');
  });
});

describe('replaceSummary', () => {
  it('only once from the same summary, also twice at once', async () => {
    const db = await newDb();
    const { run } = await open(db);
    await endAll(db, at(1), { split: [1, 2] });
    const before = await current(db);
    const replace = (summary: JsonObject) =>
      replaceSummary(db, actor, {
        runId: run.id,
        expected: { split: [1, 2] },
        summary,
        now: at(2),
      });
    const answers = await Promise.all([replace({ split: [3] }), replace({ split: [4] })]);
    expect([...answers].sort()).toEqual(['lost', 'stored']);
    const work = { split: [answers[0] === 'stored' ? 3 : 4] };
    expect(await current(db)).toEqual({ ...before, work });
  });
  it('not an open run, not an older one, not one that is not there', async () => {
    const db = await newDb();
    const replace = (runId: string, expected: JsonObject) =>
      replaceSummary(db, actor, { runId, expected, summary: { new: 1 }, now: at(9) });
    const first = (await open(db)).run;
    expect(await replace(first.id, { a: 1 })).toBe('lost');
    await endAll(db, at(1));
    const second = (await open(db, at(2))).run;
    expect(await replace(first.id, {})).toBe('lost');
    await endAll(db, at(3));
    expect(await replace(first.id, {})).toBe('lost');
    expect(await replace(newId(), {})).toBe('lost');
    expect(await replace('no-id', {})).toBe('lost');
    expect((await readRun(db, first.id))?.work).toEqual({});
    expect(await replace(second.id, {})).toBe('stored');
  });
});

describe('clearOldRuns', () => {
  /** `count` ended runs, the first ended at `end`, each later one a second after it. */
  const seed = (db: TenantDb, count: number, end: string) =>
    asMigrator(
      db,
      `insert into tenant.ads_briefs (tenant_id, id, status, cause, stage, started_at,
         deadline_at, progress_at, ended_at)
       select $1::uuid, gen_random_uuid(), 'done', 'monthly', 'x', t, t, t, t
         from generate_series(0, ${count - 1}) n,
              lateral (select timestamptz '${end}' + n * interval '1 second' as t) times`,
    );
  const ends = (db: TenantDb) =>
    db.read((tx) =>
      tx.query<{ n: number; first: Date }>(
        'select count(*)::int as n, min(ended_at) as first from tenant.ads_briefs where tenant_id = $1',
        [tx.tenantId],
      ),
    );
  it('deletes what ended over 90 days ago, 1,000 at once and the oldest first', async () => {
    const [db, other] = [await newDb(), await newDb()];
    await seed(db, CLEAR_AT_ONCE + 5, at(0));
    await seed(other, 1, at(0));
    // The runs that ended at 0 to 1,001 seconds are over 90 days old, the one at 1,002 is not.
    const now = at(90 * DAY + 1_002);
    expect(await clearOldRuns(db, actor, { now })).toEqual({ more: true });
    expect(await ends(db)).toEqual([{ n: 5, first: new Date(at(CLEAR_AT_ONCE)) }]);
    expect(await clearOldRuns(db, actor, { now })).toEqual({ more: false });
    expect(await ends(db)).toEqual([{ n: 3, first: new Date(at(1_002)) }]);
    expect(await clearOldRuns(db, actor, { now })).toEqual({ more: false });
    expect(await ends(other)).toMatchObject([{ n: 1 }]);
    const details = (await audits(db)).map((row) => row.detail);
    expect(details).toEqual([{ runs: 1_000 }, { runs: 2 }]);
  });
  it('says there is no more after exactly 1,000, and keeps an open run', async () => {
    const db = await newDb();
    await seed(db, CLEAR_AT_ONCE, at(0));
    const { run } = await open(db);
    const now = at(200 * DAY);
    expect(await clearOldRuns(db, actor, { now })).toEqual({ more: false });
    expect(await current(db)).toEqual(run);
    expect(await ends(db)).toMatchObject([{ n: 1 }]);
  });
});

describe('between tenants, and what is recorded', () => {
  it('tenant B’s run reads as not found and is not written', async () => {
    const b = await states.leased();
    const a = await newDb();
    expect(await readRun(a, b.run.id)).toBeNull();
    expect(await readRun(a, 'no-id')).toBeNull();
    expect([await openRunOf(a), await lastRun(a), await take(a, b.now)]).toEqual([
      null,
      null,
      null,
    ]);
    for (const call of Object.values(writers)) expect(await call(a, b.held, b.now)).toBe(false);
    const ended = await states.ended();
    const replaced = { runId: ended.run.id, expected: {}, summary: { x: 1 }, now: ended.now };
    expect(await replaceSummary(a, actor, replaced)).toBe('lost');
    expect(await current(b.db)).toEqual(b.run);
    expect(await current(ended.db)).toEqual(ended.run);
  });
  it('audit rows hold ids and codes, and the dispatcher settles every event', async () => {
    const db = await newDb();
    const secret = 'Emergency plumber since 1999';
    const mark = newId();
    const { run } = await openRun(db, actor, {
      ...{ cause: 'start', causeMark: null, stage: 'gather', work: { secret }, now: T0 },
    });
    const first = await taken(db, at(1));
    await countAsk(db, actor, { ...first, most: 9, now: at(2) });
    const work = { ...first, stage: 'texts', work: { secret }, set: { brief: { secret } } };
    await storeStage(db, actor, { ...work, now: at(3) });
    const second = await taken(db, at(4));
    await waitRun(db, actor, { ...second, waitingFor: 'rates', until: null, now: at(5) });
    await wakeRun(db, actor, { waitingFor: 'rates', mark, now: at(6) });
    await endAll(db, at(7), { secret });
    const last = { runId: run.id, expected: { secret }, summary: {}, now: at(8) };
    await replaceSummary(db, actor, last);
    const rows = await audits(db);
    expect(rows.map((r) => [r.action.replace('advertising.planner.', ''), r.detail])).toEqual([
      ['open', { opened: true, cause: 'start', mark: null }],
      ['take', { stage: 'gather', lease: first.leaseId }],
      ['ask', { stage: 'gather' }],
      ['store', { stage: 'texts' }],
      ['take', { stage: 'texts', lease: second.leaseId }],
      ['wait', { waitingFor: 'rates' }],
      ['wake', { waitingFor: 'rates', mark }],
      ['take', { stage: 'texts', lease: expect.any(String) }],
      ['end', { status: 'done', error: null }],
      ['summary', {}],
    ]);
    expect(new Set(rows.map((r) => r.object_id))).toEqual(new Set([run.id]));

    await runJobsUntilIdle({ tenantIds: [db.tenantId] });
    const events = await asMigrator<{ topic: string; payload: unknown; settled: boolean }>(
      db,
      `select topic, payload, processed_at is not null as settled from (
         select tenant_id, topic, payload, processed_at from tenant.outbox
         union all select tenant_id, topic, payload, processed_at from tenant.outbox_v2) o
        where tenant_id = $1::uuid`,
    );
    const event = { topic: 'advertising.planner.changed', payload: { id: run.id }, settled: true };
    expect(events).toEqual(rows.map(() => event));
  });
});
