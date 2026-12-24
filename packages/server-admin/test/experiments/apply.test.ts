// A version put into use and taken back, on the platform (TAB3S08a), where no story tells it: who may
// do it by which figures, two sessions at once in both orders, a process that dies after each write,
// what a kind may do wrong, and every way out of `watching`. The things in use are rows of
// apply-kinds.ts, so that a transaction that is lost loses them too.
import { authDb, getTenantDb, platformApi, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, pollUntil, purgeTenant, withConn } from '@erp/db/testing';
import type { Verdict } from '@erp/experiment-rules';
import type { Goal, TestVersion, VersionKey } from '@erp/experiments';
import {
  type ApplyFns,
  armFor,
  type By,
  ExperimentError,
  lockSubject,
  setTenantShares,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { withinDeadline } from '../../../server/src/deadline.ts';
import { deleteIndexRows, plantTest } from '../../../server/test/experiments/planted-tests.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { platformApplies } from '../../src/experiments/applies.ts';
import {
  applyVersion,
  createPlatformTest,
  declineWinner,
  endApplied,
  readPlatformTest,
  registerPlatformApply,
  setMode,
  setPlatformShares,
  startPlatformTest,
  stopPlatformTest,
  undoApply,
  verdictOfTest,
  waitForStaff,
} from '../../src/experiments/index.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { setVerdictsForTests } from '../../src/experiments/verdict.ts';
import { type Call, dyingAfter, forgetThings, putThing, swapFns, thingsOf } from './apply-kinds.ts';
import {
  AI,
  type GateKind,
  gateKind,
  removeKinds,
  STAFF,
  STAFF_ID,
  saveList,
  thing,
  waitsFor,
} from './gate-sides.ts';
import { deleteTests } from './platform-home.ts';
import { goal, testInput } from './stories/input.ts';

const db = authDb('admin');
const MINUTE = 60_000;
const KIND: By = { origin: 'kind' };
const WATCH: By = { origin: 'watch' };
const WHO = { ai: AI, kind: KIND, staff: STAFF, watch: WATCH } as const;
type Who = keyof typeof WHO;
const LIST = { price_floor: 500, test_share_most: 2_000, tests_at_once_most: 100 };
const STOPPED = { outcome: 'stopped', code: 'by_staff' } as const;
const APPLIED = { outcome: 'applied', code: 'stage_four' } as const;
const RETURNED = { outcome: 'returned', code: 'worse:0' } as const;

const WINS: Verdict = { state: 'winner', winner: 'b', drop: [], leads: {}, leadsDiffer: false };
const verdicts = new Map<string, Verdict>();
let undoSeam = () => {};
beforeAll(() => {
  undoSeam = setVerdictsForTests(async (conn, id) => {
    // As the report will do it: over the connection of the move.
    await conn.query('select 1');
    return verdicts.get(id) ?? null;
  });
});

const tests: string[] = [];
const kinds: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
});
afterAll(async () => {
  undoSeam();
  for (const kind of kinds) platformApplies.removeForTests(kind);
  await removeKinds();
  await forgetThings(kinds);
  await deleteTests(tests);
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['experiment_applies', 'experiment_touches']) {
      await c.query(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
    }
  });
});

interface Stand extends GateKind {
  calls: Call[];
  /** What a case puts in the place of one of the functions. */
  over: Partial<ApplyFns<SqlRunner>>;
}

/** A kind whose AI applies, with a complete list; `old` is in use for each subject of a test. */
async function stand(over: Partial<TestKind> = {}, isOpen = true): Promise<Stand> {
  const kind = gateKind('platform', {
    current: async (_read, subject) => {
      const ref = (await thingsOf(kind.key)).get(subject);
      return ref === undefined ? null : thing(ref);
    },
    ...over,
  });
  const { key } = kind;
  kinds.push(key);
  const calls: Call[] = [];
  const real = swapFns(key, calls);
  const one: Stand = { ...kind, calls, over: {} };
  registerPlatformApply(key, {
    apply: (tx, input) => (one.over.apply ?? real.apply)(tx, input),
    undo: (tx, input) => (one.over.undo ?? real.undo)(tx, input),
    finish: (tx, input) => (one.over.finish ?? real.finish)(tx, input),
  });
  if (isOpen) {
    await saveList(key, over.watchedBy === 'kind' ? { price_floor: 500 } : LIST);
    await mode(key, 'ai_applies');
  }
  return one;
}

const mode = (kind: string, to: 'ai_applies' | 'staff_first') =>
  db.transaction((tx) => modeIn(tx, kind, to));
async function modeIn(tx: SqlRunner, kind: string, to: 'ai_applies' | 'staff_first') {
  const [row] = await tx.query<{ rev: number }>(
    'select rev from platform.experiment_kinds where kind = $1',
    [kind],
  );
  await setMode(tx, { target: kind, mode: to, expectedRev: row?.rev ?? 0 }, STAFF);
}

const loose = (ref: string): TestVersion => ({
  key: 'a',
  ...thing(ref),
  droppedAt: null,
  dropCode: null,
});

type Moved<T> = Promise<T>;
/** One test about a subject of its own, and what a case does with it. */
interface Case {
  kind: Stand;
  id: string;
  subject: string;
  /** `rev` left out: whatever the test has. */
  use(tx: SqlRunner, by?: By, version?: VersionKey, rev?: number): Moved<{ applyId: string }>;
  row(): Promise<TestRow>;
  inUse(): Promise<string | undefined>;
  /** All that a call could have changed. */
  all(): Promise<unknown>;
}

const rowsOf = (table: string, column: string, value: string) =>
  db.query(`select to_jsonb(x) as row from platform.${table} x where ${column} = $1 order by id`, [
    value,
  ]);

/** A test of `old`, `new` and `third` that runs, with figures that name `new`; `over` as stored. */
async function running(kind: Stand, over: Partial<TestRow> = {}): Promise<Case> {
  const id = newId();
  const subject = over.subject ?? newId();
  const versions = (['old', 'new', 'third'] as const).map(
    (ref, i): TestVersion => ({ ...loose(ref), key: 'abc'.charAt(i) as VersionKey }),
  );
  const stages = [
    {
      no: 1,
      from: new Date(Date.now() - MINUTE).toISOString(),
      shares: { a: 6000, b: 2000, c: 2000 },
    },
  ];
  const [row] = await db.query<{ limitsRev: number }>(
    'select limits_rev as "limitsRev" from platform.experiment_kinds where kind = $1',
    [kind.key],
  );
  tests.push(id);
  await storedPlatformTest({
    ...{ id, kind: kind.key, subject, versions, stages, limitsRev: row?.limitsRev ?? 0 },
    ...over,
  });
  if (!(await thingsOf(kind.key)).has(subject)) await putThing(kind.key, subject, 'old');
  verdicts.set(id, WINS);
  const inUse = async () => (await thingsOf(kind.key)).get(subject);
  return {
    kind,
    id,
    subject,
    use: (tx, by = STAFF, version = 'b', rev) =>
      applyVersion(
        tx,
        {
          ...{ kind: kind.key, subject, testId: id, version, reason: 'it won' },
          ...(rev === undefined ? {} : { rev }),
        },
        by,
      ),
    row: async () => (await readPlatformTest(db, id)) as TestRow,
    inUse,
    all: async () => ({
      test: await db.query('select * from platform.experiments where id = $1::uuid', [id]),
      events: await rowsOf('experiment_events', 'test_id::text', id),
      audits: await rowsOf('staff_audit', 'target', `experiment:${id}`),
      applies: await rowsOf('experiment_applies', 'subject', subject),
      inUse: await inUse(),
    }),
  };
}

const move = <T>(fn: (tx: SqlRunner) => Promise<T>): Promise<T> => db.transaction(fn);

/** The same test with `new` in use and watched. */
async function watched(kind: Stand, by: By = STAFF, over: Partial<TestRow> = {}) {
  const one = await running(kind, over);
  const { applyId } = await move((tx) => one.use(tx, by));
  return { ...one, applyId };
}

async function refusal(call: Promise<unknown>): Promise<ExperimentError> {
  const [ended] = await Promise.allSettled([call]);
  if (ended.status === 'fulfilled') throw new Error('it was not refused');
  if (!(ended.reason instanceof ExperimentError)) throw ended.reason;
  return ended.reason;
}
/** The code of the refusal, once it is seen that nothing changed. */
async function refused(one: Case, call: (tx: SqlRunner) => Promise<unknown>): Promise<string> {
  const before = await one.all();
  const { code } = await refusal(move(call));
  expect(await one.all()).toEqual(before);
  return code;
}
/** `ok`, or the code of the refusal. */
const codeOf = (ended: PromiseSettledResult<unknown>): string => {
  if (ended.status === 'fulfilled') return 'ok';
  if (!(ended.reason instanceof ExperimentError)) throw ended.reason;
  return ended.reason.code;
};

/**
 * Two sessions: `first` has done all its work and holds its locks, `second` waits for one of them, then
 * `first` commits. Answers how each ended.
 */
async function inOrder(
  first: (tx: SqlRunner) => Promise<unknown>,
  second: (tx: SqlRunner) => Promise<unknown>,
): Promise<[string, string]> {
  let waiting: Promise<PromiseSettledResult<unknown>[]> = Promise.resolve([]);
  await move(async (tx) => {
    const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
    await first(tx);
    waiting = Promise.allSettled([move(second)]);
    await waitsFor('platform', own?.pid as number);
  });
  const [ended] = await waiting;
  return ['ok', codeOf(ended as PromiseSettledResult<unknown>)];
}

/** Waits until a transaction waits for one that waits for the process `pid`: the second in the row. */
const waitsBehind = (pid: number) =>
  withConn('migrator', 'platform', (c) =>
    pollUntil(async () => {
      const [row] = await c.query<{ n: number }>(
        `select count(*)::int as n from pg_stat_activity
          where pg_blocking_pids(pid) && array(
                  select pid from pg_stat_activity where $1::int = any(pg_blocking_pids(pid)))`,
        [pid],
      );
      return (row?.n ?? 0) > 0;
    }),
  );

const touch = (tx: SqlRunner, one: Case, code = 'price_floor') =>
  tx.query(`select platform_api.experiment_touch($1, $2::uuid, 'b', $3, true, null)`, [
    one.kind.key,
    one.id,
    code,
  ]);
const recheck = (kind: Stand) =>
  recheckStep.run({
    ...{ now: new Date(), left: () => 60_000, cursorPrefix: 'tab3s08a', kinds: [kind.key] },
  });

const amount: Goal = goal('revenue_60d', {
  ...{ measure: 'amount', capMinor: 100, uncutCapMinor: 200, uncutBaseline: 1, currency: 'EUR' },
});

describe('who may put which version into use', () => {
  const FIGURES: Record<string, Verdict | null> = {
    'no verdict': null,
    'another winner': { ...WINS, winner: 'c' },
    'a drop of this one': { ...WINS, drop: [{ key: 'b', goal: 0 }] },
    'leads that differ': { ...WINS, leadsDiffer: true },
    'this winner': WINS,
  };
  const NOT_BY_FIGURES = { ai: 'no_winner', watch: 'no_winner', staff: 'ok' } as const;
  const DIFFER = { ai: 'leads_differ', watch: 'leads_differ', kind: 'leads_differ', staff: 'ok' };
  const YES = { ai: 'ok', watch: 'ok', kind: 'ok', staff: 'ok' };
  // A kind that watches itself needs no verdict for a goal of measure `share`.
  it.each<[string, Goal['measure'], Record<Who, string>]>([
    ['no verdict', 'share', { ...NOT_BY_FIGURES, kind: 'ok' }],
    ['no verdict', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['another winner', 'share', { ...NOT_BY_FIGURES, kind: 'ok' }],
    ['another winner', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['a drop of this one', 'share', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['a drop of this one', 'amount', { ...NOT_BY_FIGURES, kind: 'no_winner' }],
    ['leads that differ', 'share', DIFFER],
    ['leads that differ', 'amount', DIFFER],
    ['this winner', 'share', YES],
    ['this winner', 'amount', YES],
  ])('with %s and a goal of measure %s', async (figures, measure, wanted) => {
    const engine = await stand();
    const itself = await stand({ watchedBy: 'kind' });
    for (const who of Object.keys(WHO) as Who[]) {
      const [kind, watchedBy] =
        who === 'kind' ? ([itself, 'kind'] as const) : ([engine, 'engine'] as const);
      const goals = [measure === 'amount' ? amount : goal('booked_14d')];
      const one = await running(kind, { watchedBy, goals });
      const verdict = FIGURES[figures];
      if (verdict) verdicts.set(one.id, verdict);
      else verdicts.delete(one.id);
      if (wanted[who] === 'ok') {
        await move((tx) => one.use(tx, WHO[who]));
        expect(await one.inUse(), who).toBe('new');
        expect(await one.row(), who).toMatchObject({ state: 'watching', winner: 'b' });
      } else {
        expect(await refused(one, (tx) => one.use(tx, WHO[who])), who).toBe(wanted[who]);
      }
    }
  });

  it('a kind has no test of its own when the engine watches it: it needs the figures', async () => {
    const one = await running(await stand());
    verdicts.delete(one.id);
    expect(await refused(one, (tx) => one.use(tx, KIND))).toBe('no_winner');
    // Nobody but staff goes past figures that cannot be read; they do not hold staff up.
    const undo = setVerdictsForTests(() => Promise.reject(new Error('no figures')));
    try {
      await expect(move((tx) => one.use(tx, AI))).rejects.toThrow('no figures');
      await move((tx) => one.use(tx, STAFF));
    } finally {
      undo();
    }
    expect((await one.row()).state).toBe('watching');
  });

  it('a dropped version is put into use by nobody', async () => {
    const engine = await stand();
    for (const by of [STAFF, AI, WATCH, KIND]) {
      const one = await running(engine);
      await move((tx) => touch(tx, one));
      expect((await one.row()).versions[1]?.dropCode).toBe('price_floor');
      expect(await refused(one, (tx) => one.use(tx, by)), by.origin).toBe('version_dropped');
    }
    // A test watched by its kind, whose goal is a share: no figures are asked for.
    const own = await running(await stand({ watchedBy: 'kind' }), { watchedBy: 'kind' });
    verdicts.delete(own.id);
    await move((tx) => setPlatformShares(tx, own.id, { a: 8000, b: 0, c: 2000 }, KIND));
    expect(await refused(own, (tx) => own.use(tx, KIND))).toBe('version_dropped');
  });

  it('without a test staff alone, within the limits; a missing value does not stop them', async () => {
    const kind = await stand();
    const one = await running(kind, { state: 'ended', outcome: 'stopped', endedAt: at() });
    const plain = (tx: SqlRunner, by: By, version: TestVersion | VersionKey = loose('new')) =>
      applyVersion(
        tx,
        { kind: kind.key, subject: one.subject, testId: null, version, reason: 'by hand' },
        by,
      );
    for (const by of [AI, KIND, WATCH]) {
      expect(await refused(one, (tx) => plain(tx, by)), by.origin).toBe('staff_only');
    }
    kind.facts.set('cheap', { price: 100 });
    kind.facts.set('unread', { reviewed: false });
    kind.facts.set('nobody', 'throws');
    expect(await refused(one, (tx) => plain(tx, STAFF, loose('cheap')))).toBe('price_floor');
    expect(await refused(one, (tx) => plain(tx, STAFF, loose('unread')))).toBe('reviewed');
    expect(await refused(one, (tx) => plain(tx, STAFF, loose('nobody')))).toBe('fact_missing');
    expect(await refused(one, (tx) => plain(tx, STAFF, 'b'))).toBe('invalid');
    for (const [version, path] of [
      [loose(''), 'version.ref'],
      [loose('r'.repeat(201)), 'version.ref'],
      [loose('a\u0000b'), 'version.ref'],
      [{ ...loose('new'), content: '\ud800' }, 'version.content'],
      [{ ...loose('new'), content: 'x'.repeat(20_000) }, 'version.content'],
    ] as const) {
      const error = await refusal(move((tx) => plain(tx, STAFF, version)));
      expect(error.code).toBe('invalid');
      expect(error.issues?.map((issue) => issue.path)).toContain(path);
    }

    const { applyId } = await move((tx) => plain(tx, STAFF));
    expect(await one.inUse()).toBe('new');
    expect((await one.row()).state).toBe('ended');
    const [record] = await rowsOf('experiment_applies', 'id::text', applyId);
    expect(record?.row).toMatchObject({
      ...{ test_id: null, version: 'new', by: 'staff', staff_id: STAFF_ID, reason: 'by hand' },
      ...{ before: { ref: 'old' }, after: { ref: 'new' } },
    });

    const empty = await stand({}, false);
    await putThing(empty.key, 's', 'old');
    const input = {
      kind: empty.key,
      subject: 's',
      testId: null,
      version: loose('new'),
      reason: 'x',
    };
    await move((tx) => applyVersion(tx, input, STAFF));
    expect((await thingsOf(empty.key)).get('s')).toBe('new');
  });

  it('a list saved between the figures and the apply stops a winner that breaks it, also for staff', async () => {
    const one = await running(await stand());
    one.kind.facts.set('old', { price: 1_000 });
    await saveList(one.kind.key, { price_floor: 950 });
    for (const by of [AI, STAFF]) {
      const error = await refusal(move((tx) => one.use(tx, by)));
      expect(error).toMatchObject({ code: 'price_floor', detail: { version: 'b' } });
    }
    expect(await refused(one, (tx) => one.use(tx, STAFF))).toBe('price_floor');
  });

  it('holds a challenger to a value nobody set, but for the codes its test waived', async () => {
    const kind = await stand({}, false);
    const one = await running(kind);
    expect(await refused(one, (tx) => one.use(tx, STAFF))).toBe('price_floor');
    const waived = await running(kind, { waived: ['price_floor'] });
    expect(await refused(waived, (tx) => waived.use(tx, AI))).toBe('staff_first');
    await move((tx) => waived.use(tx, STAFF));
    expect(await waived.inUse()).toBe('new');
  });

  it('refuses what is no challenger, another subject, a kind it cannot serve, and a bad reason', async () => {
    const one = await running(await stand());
    expect(await refused(one, (tx) => one.use(tx, STAFF, 'a'))).toBe('invalid');
    expect(await refused(one, (tx) => one.use(tx, STAFF, 'd'))).toBe('invalid');
    const input = {
      ...{ kind: one.kind.key, subject: one.subject, testId: one.id, version: 'b' as const },
      reason: 'it won',
    };
    const ask = (over: Partial<Parameters<typeof applyVersion>[1]>) =>
      refused(one, (tx) => applyVersion(tx, { ...input, ...over }, STAFF));
    expect(await ask({ subject: 'other' })).toBe('changed_since');
    expect(await ask({ testId: newId() })).toBe('not_found');
    expect(await ask({ testId: 'x' })).toBe('not_found');
    expect(await ask({ version: loose('new') })).toBe('invalid');
    expect(await ask({ kind: 'nobody.knows' })).toBe('unknown_kind');
    expect(await ask({ kind: gateKind('tenant').key })).toBe('wrong_home');
    expect(await ask({ kind: gateKind('platform').key })).toBe('no_apply');
    for (const reason of ['', '  ', 'r'.repeat(501), 'a\u0000']) {
      expect(await ask({ reason })).toBe('invalid');
    }
    expect(() => registerPlatformApply(one.kind.key, swapFns(one.kind.key, []))).toThrow(
      'has its functions of an apply already',
    );
  });
});

const at = (ms = 0) => new Date(Date.now() + ms).toISOString();

describe('what somebody else put into use while the test ran', () => {
  it('is overwritten by nobody, and nothing is written', async () => {
    const engine = await stand();
    const itself = await stand({ watchedBy: 'kind' });
    for (const [by, kind, over] of [
      [AI, engine, {}],
      [WATCH, engine, {}],
      [KIND, itself, { watchedBy: 'kind' }],
      [STAFF, engine, {}],
      [STAFF, engine, { state: 'waits', winner: 'b' }],
    ] as const) {
      const one = await running(kind, over);
      await putThing(kind.key, one.subject, 'other');
      expect(await refused(one, (tx) => one.use(tx, by)), by.origin).toBe('changed_since');
      expect(await one.inUse()).toBe('other');
      expect(kind.calls.filter(({ subject }) => subject === one.subject)).toEqual([]);
      // Once version `a` is in use again the winner may be too.
      await putThing(kind.key, one.subject, 'old');
      await move((tx) => one.use(tx, by));
      expect(await one.inUse()).toBe('new');
    }
  });

  it('counts by its content too, and also when nothing is in use any more', async () => {
    for (const now of [thing('old', 'other words'), null]) {
      const one = await running(await stand({ current: async () => now }));
      expect(await refused(one, (tx) => one.use(tx, STAFF))).toBe('changed_since');
    }
  });

  it('at the same moment, in both orders', async () => {
    const kind = await stand();
    // Staff change the thing by hand in a transaction of their own, which holds the subject.
    const byHand =
      ({ subject }: Case) =>
      async (tx: SqlRunner) => {
        await lockSubject(tx, { kind: kind.key, subject });
        await tx.query(
          `update things_of_tests.in_use set ref = 'other' where kind = $1 and subject = $2`,
          [kind.key, subject],
        );
      };
    for (const by of [AI, STAFF]) {
      const one = await running(kind);
      expect(await inOrder(byHand(one), (tx) => one.use(tx, by))).toEqual(['ok', 'changed_since']);
      expect(await one.inUse()).toBe('other');
      expect(await rowsOf('experiment_applies', 'subject', one.subject)).toEqual([]);
      const two = await running(kind);
      expect(await inOrder((tx) => two.use(tx, by), byHand(two))).toEqual(['ok', 'ok']);
      // What is in use now is theirs, so the end of the test does not take it away.
      await move((tx) => stopPlatformTest(tx, two.id, STOPPED, WATCH));
      expect(await two.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
      expect(await two.inUse()).toBe('other');
    }
  });
});

describe('what an apply writes', () => {
  it('the record, the state, the stage with the dropped ones, the times and one event', async () => {
    const kind = await stand();
    const ahead = at(5 * MINUTE);
    const stages = [{ no: 1, from: ahead, shares: { a: 6000, b: 2000, c: 2000 } }];
    const one = await running(kind, { stages, returnWanted: null });
    const now = new Date();
    const input = {
      ...{ kind: kind.key, subject: one.subject, testId: one.id, version: 'b' as const },
      reason: ' it won ',
    };
    const { applyId } = await move((tx) => applyVersion(tx, input, AI, now));
    expect(await one.row()).toMatchObject({
      ...{ state: 'watching', winner: 'b', outcome: null, returnWanted: null, rev: 3 },
      watchFrom: now.toISOString(),
      watchedUntil: new Date(now.getTime() + 60 * MINUTE).toISOString(),
      // Never before the stage it follows.
      stages: [stages[0], { no: 2, from: ahead, shares: { a: 1000, b: 9000, c: 0 } }],
      versions: [
        { key: 'a', droppedAt: null },
        { key: 'b', droppedAt: null },
        { key: 'c', droppedAt: ahead, dropCode: 'shares' },
      ],
    });
    const detail = {
      ...{ rev: 3, from: 'running', stage: 2, version: 'b', dropped: ['c'], applyId },
    };
    const { events, audits, applies } = (await one.all()) as Record<string, { row: object }[]>;
    expect(events?.map(({ row }) => row)).toMatchObject([
      { event: 'applied', origin: 'ai', staff_id: null, detail },
    ]);
    expect(audits?.map(({ row }) => row)).toMatchObject([
      {
        staff_id: null,
        action: 'experiments.decide',
        detail: { ...detail, source: 'auto', origin: 'ai' },
      },
    ]);
    expect(applies?.map(({ row }) => row)).toMatchObject([
      { id: applyId, test_id: one.id, version: 'b', by: 'ai', staff_id: null, reason: 'it won' },
    ]);
  });

  it('a version that was dropped before keeps its own code', async () => {
    const kind = await stand();
    const one = await running(kind);
    await move((tx) =>
      tx.query(
        `select platform_api.experiment_touch($1, $2::uuid, 'c', 'price_floor', true, null)`,
        [kind.key, one.id],
      ),
    );
    await move((tx) => one.use(tx));
    expect((await one.row()).versions[2]?.dropCode).toBe('price_floor');
  });

  it('asked again it answers the same id and writes nothing; another version is refused', async () => {
    const one = await watched(await stand(), AI);
    const before = await one.all();
    for (const by of [AI, STAFF]) {
      expect(await move((tx) => one.use(tx, by))).toEqual({ applyId: one.applyId });
    }
    expect(await one.all()).toEqual(before);
    expect(await refused(one, (tx) => one.use(tx, STAFF, 'c'))).toBe('wrong_state');
    expect(one.kind.calls).toHaveLength(1);
  });

  it('leaves an audit row for each origin but staff, with codes only', async () => {
    const engine = await stand();
    const itself = await stand({ watchedBy: 'kind' });
    for (const [by, kind, audited] of [
      [AI, engine, 2],
      [WATCH, engine, 2],
      [KIND, itself, 2],
      [STAFF, engine, 0],
    ] as const) {
      const watchedBy = kind === itself ? 'kind' : 'engine';
      const one = await watched(kind, by, { watchedBy, subject: `secret-${newId()}` });
      await move((tx) => undoApply(tx, one.applyId, 'worse:0', by));
      const { audits, events } = (await one.all()) as Record<
        string,
        { row: { action?: string } }[]
      >;
      expect(audits, by.origin).toHaveLength(audited);
      if (audited > 0) {
        const actions = audits?.map(({ row }) => row.action);
        expect(actions).toEqual(['experiments.decide', 'experiments.undo']);
      }
      expect(events).toHaveLength(2);
      expect(JSON.stringify([audits, events])).not.toMatch(/secret-|it won|"old"|"new"|words/);
    }
    // Other moves of a kind stay without one.
    const own = await running(itself, { watchedBy: 'kind' });
    await move((tx) => stopPlatformTest(tx, own.id, RETURNED, KIND));
    expect(((await own.all()) as { audits: unknown[] }).audits).toEqual([]);
  });
});

describe('the rev a caller decided on', () => {
  it('an old one changes nothing, for each move; the present one and none do', async () => {
    const kind = await stand();
    const run = () => running(kind);
    const wait = () => running(kind, { state: 'waits', winner: 'b' });
    const watch = () => watched(kind);
    const now = new Date();
    type Call = (tx: SqlRunner, one: Case & { applyId?: string }, rev?: number) => Promise<unknown>;
    const MOVES: [string, () => Promise<Case & { applyId?: string }>, Call][] = [
      ['apply', run, (tx, one, rev) => one.use(tx, STAFF, 'b', rev)],
      ['apply of one that waits', wait, (tx, one, rev) => one.use(tx, STAFF, 'b', rev)],
      ['wait', run, (tx, { id }, rev) => waitForStaff(tx, id, 'b', WATCH, now, rev)],
      ['decline', wait, (tx, { id }, rev) => declineWinner(tx, id, STAFF, now, rev)],
      ['end', watch, (tx, { id }, rev) => endApplied(tx, id, WATCH, now, rev)],
      ['stop', watch, (tx, { id }, rev) => stopPlatformTest(tx, id, STOPPED, STAFF, now, rev)],
      [
        'stop of one that runs',
        run,
        (tx, { id }, rev) => stopPlatformTest(tx, id, STOPPED, STAFF, now, rev),
      ],
      [
        'undo',
        watch,
        (tx, one, rev) => undoApply(tx, one.applyId as string, 'worse', STAFF, now, rev),
      ],
    ];
    for (const [name, prepare, call] of MOVES) {
      const one = await prepare();
      const { rev } = await one.row();
      const asked = one.kind.calls.length;
      for (const old of [rev - 1, rev + 1]) {
        expect(await refused(one, (tx) => call(tx, one, old)), name).toBe('changed_since');
      }
      expect(one.kind.calls, `${name}: the kind was not asked`).toHaveLength(asked);
      await move((tx) => call(tx, one, rev));
      expect((await one.row()).rev, name).toBe(rev + 1);
      const other = await prepare();
      await move((tx) => call(tx, other));
      expect((await other.row()).rev, `${name} without one`).toBe(rev + 1);
    }
  });
});

describe('two sessions at once, in both orders', { timeout: 60_000 }, () => {
  it('two applies of one test: the same one, another version, or one who decided on what he saw', async () => {
    const kind = await stand();
    const one = await running(kind);
    expect(
      await inOrder(
        (tx) => one.use(tx, AI),
        (tx) => one.use(tx, STAFF),
      ),
    ).toEqual(['ok', 'ok']);
    const two = await running(kind);
    expect(
      await inOrder(
        (tx) => two.use(tx),
        (tx) => two.use(tx, STAFF, 'c'),
      ),
    ).toEqual([...['ok', 'wrong_state']]);
    const three = await running(kind);
    const { rev } = await three.row();
    const decide = (tx: SqlRunner) => three.use(tx, STAFF, 'b', rev);
    expect(await inOrder(decide, decide)).toEqual(['ok', 'changed_since']);
    for (const each of [one, two, three]) {
      expect(kind.calls.filter(({ subject }) => subject === each.subject)).toHaveLength(1);
      expect(await rowsOf('experiment_applies', 'subject', each.subject)).toHaveLength(1);
      expect(await each.inUse()).toBe('new');
    }
  });

  it('applies of two tests of one subject: only the open one can have its winner in use', async () => {
    const kind = await stand();
    const pair = async () => {
      const over = await running(kind, { state: 'ended', outcome: 'stopped', endedAt: at() });
      return [await running(kind, { subject: over.subject }), over] as const;
    };
    const [open, over] = await pair();
    expect(
      await inOrder(
        (tx) => open.use(tx),
        (tx) => over.use(tx),
      ),
    ).toEqual(['ok', 'wrong_state']);
    const [second, ended] = await pair();
    const ends = inOrder(
      async (tx) => {
        await refusal(ended.use(tx));
      },
      (tx) => second.use(tx),
    );
    expect(await ends).toEqual(['ok', 'ok']);
    for (const each of [open, second]) {
      expect(await each.inUse()).toBe('new');
      expect(await rowsOf('experiment_applies', 'subject', each.subject)).toHaveLength(1);
    }
  });

  it('an apply and a stop', async () => {
    const kind = await stand();
    const stop = (one: Case) => (tx: SqlRunner) => stopPlatformTest(tx, one.id, STOPPED, STAFF);
    const first = await running(kind);
    expect(await inOrder((tx) => first.use(tx), stop(first))).toEqual(['ok', 'ok']);
    expect(await first.row()).toMatchObject({ state: 'ended', outcome: 'stopped' });
    expect(await first.inUse()).toBe('old');
    const last = await running(kind);
    expect(await inOrder(stop(last), (tx) => last.use(tx))).toEqual(['ok', 'wrong_state']);
    expect(await last.inUse()).toBe('old');
  });

  it('an apply and an undo, of the same one and of an older one', async () => {
    const kind = await stand();
    const undo = (id: string) => (tx: SqlRunner) => undoApply(tx, id, 'not wanted', STAFF);
    const one = await watched(kind);
    expect(await inOrder((tx) => one.use(tx), undo(one.applyId))).toEqual(['ok', 'ok']);
    expect(await one.inUse()).toBe('old');
    const two = await watched(kind);
    expect(await inOrder(undo(two.applyId), (tx) => two.use(tx))).toEqual(['ok', 'wrong_state']);
    expect(await two.inUse()).toBe('old');

    // Without a test: whoever comes second meets what the first one left.
    const subject = newId();
    await putThing(kind.key, subject, 'old');
    const use = (ref: string) => (tx: SqlRunner) =>
      applyVersion(
        tx,
        { kind: kind.key, subject, testId: null, version: loose(ref), reason: 'by hand' },
        STAFF,
      );
    const now = async () => (await thingsOf(kind.key)).get(subject);
    const { applyId } = await move(use('new'));
    let answer: unknown;
    const blocked = async (tx: SqlRunner) => {
      answer = await undoApply(tx, applyId, 'not wanted', STAFF);
    };
    await inOrder(use('third'), blocked);
    expect([answer, await now()]).toEqual(['changed_since', 'third']);
    await putThing(kind.key, subject, 'new');
    await inOrder(blocked, use('third'));
    expect([answer, await now()]).toEqual(['done', 'third']);
  });

  it('TAB3S05 left it: an apply and a `never` touch; never in use without a return that is wanted', async () => {
    const kind = await stand();
    for (const by of [STAFF, AI]) {
      const one = await running(kind);
      expect(
        await inOrder(
          (tx) => one.use(tx, by),
          (tx) => touch(tx, one),
        ),
      ).toEqual(['ok', 'ok']);
      expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: 'price_floor' });
      expect(await one.inUse()).toBe('new');
      const two = await running(kind);
      expect(
        await inOrder(
          (tx) => touch(tx, two),
          (tx) => two.use(tx, by),
        ),
      ).toEqual([...['ok', 'version_dropped']]);
      expect(await two.row()).toMatchObject({ state: 'running', winner: null });
      expect(await two.inUse()).toBe('old');
    }
  });

  it('TAB3S05 left it: an apply and `recheck` with a new list', async () => {
    const kind = await stand();
    kind.facts.set('old', { price: 1_000 });
    kind.facts.set('third', { price: 1_000 });
    // The new list allows `new` while the apply looks at it; its price falls before the recheck.
    const one = await running(kind);
    await saveList(kind.key, { price_floor: 850 });
    let done: Promise<unknown> = Promise.resolve();
    await move(async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      await one.use(tx);
      kind.facts.set('new', { price: 700 });
      done = recheck(kind);
      await waitsFor('platform', own?.pid as number);
    });
    await done;
    // It decided on the row before the apply, so it changed nothing: the test still stands under the
    // old list, for which the guard gives `a`, until the next tick, which wants the winner back.
    const list = (await one.row()).limitsRev;
    expect(await one.row()).toMatchObject({ state: 'watching', returnWanted: null });
    const arm = await armFor({ kind: kind.key, subject: one.subject, unit: null, act: 'use' });
    expect(arm.version).not.toBe('b');
    await recheck(kind);
    expect(await one.row()).toMatchObject({
      ...{ state: 'watching', returnWanted: 'price_floor', limitsRev: (list ?? 0) + 1 },
    });
    await move((tx) => stopPlatformTest(tx, one.id, STOPPED, STAFF));

    // The recheck comes first: its move holds the row while the apply waits.
    const two = await running(kind, { limitsRev: 1 });
    const hold = withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      const [own] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
      await c.query('select 1 from platform.experiments where id = $1::uuid for update', [two.id]);
      const checked = recheck(kind);
      await waitsFor('platform', own?.pid as number);
      const applied = Promise.allSettled([move((tx) => two.use(tx, STAFF))]);
      await waitsBehind(own?.pid as number);
      await c.query('commit');
      await checked;
      return applied;
    });
    const [ended] = await hold;
    expect(codeOf(ended as PromiseSettledResult<unknown>)).toBe('version_dropped');
    expect((await two.row()).versions[1]?.dropCode).toBe('price_floor');
    expect(await two.inUse()).toBe('old');
  });

  it('an apply and a new stage', async () => {
    const kind = await stand();
    const next = (one: Case, shares: Record<string, number>) => (tx: SqlRunner) =>
      setPlatformShares(tx, one.id, shares, STAFF);
    const one = await running(kind);
    const none = next(one, { a: 8000, b: 0, c: 2000 });
    expect(await inOrder((tx) => one.use(tx), none)).toEqual(['ok', 'version_dropped']);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    const two = await running(kind);
    expect(await inOrder(next(two, { a: 5000, b: 3000, c: 2000 }), (tx) => two.use(tx))).toEqual([
      ...['ok', 'ok'],
    ]);
    expect((await two.row()).stages.map(({ shares }) => shares.b)).toEqual([2000, 3000, 9000]);
  });

  it('an apply by the AI and a change of the mode', async () => {
    const kind = await stand();
    const staffFirst = (tx: SqlRunner) => modeIn(tx, kind.key, 'staff_first');
    const one = await running(kind);
    expect(await inOrder((tx) => one.use(tx, AI), staffFirst)).toEqual(['ok', 'ok']);
    expect(await one.inUse()).toBe('new');
    await mode(kind.key, 'ai_applies');
    const two = await running(kind);
    expect(await inOrder(staffFirst, (tx) => two.use(tx, AI))).toEqual(['ok', 'staff_first']);
    expect(await two.inUse()).toBe('old');
  });

  it('an apply without a test, and an undo of an older one, while another test of the subject starts', async () => {
    const kind = await stand();
    /** A subject with an older apply, in use `new`, and a draft that tests it. */
    const prepare = async () => {
      const subject = newId();
      await putThing(kind.key, subject, 'old');
      const about = { kind: kind.key, subject, testId: null, reason: 'by hand' };
      const use = (ref: string) => (tx: SqlRunner) =>
        applyVersion(tx, { ...about, version: loose(ref) }, STAFF);
      const { applyId } = await move(use('new'));
      const input = testInput(kind.key, {
        subject,
        versions: [thing('new'), thing('third')],
        shares: { a: 9000, b: 1000 },
      });
      const { testId } = await move((tx) => createPlatformTest(tx, input, STAFF));
      tests.push(testId);
      return {
        testId,
        use: use('other') as (tx: SqlRunner) => Promise<unknown>,
        undo: (tx: SqlRunner): Promise<unknown> => undoApply(tx, applyId, 'not wanted', STAFF),
        start: (tx: SqlRunner) => startPlatformTest(tx, testId, STAFF, { codes: [], rev: 1 }),
        now: async () => (await thingsOf(kind.key)).get(subject),
        stop: (tx: SqlRunner) => stopPlatformTest(tx, testId, STOPPED, STAFF),
      };
    };
    for (const what of ['use', 'undo'] as const) {
      const one = await prepare();
      expect(await inOrder(one.start, one[what]), what).toEqual(['ok', 'in_test']);
      expect(await one.now()).toBe('new');
      // Also later, while it is open; once it ended both work.
      expect((await refusal(move(one[what]))).code).toBe('in_test');
      await move(one.stop);
      await move(one[what]);
      expect(await one.now()).toBe(what === 'use' ? 'other' : 'old');

      const two = await prepare();
      expect(await inOrder(two[what], two.start), what).toEqual(['ok', 'changed_since']);
      expect((await readPlatformTest(db, two.testId))?.state).toBe('draft');
    }
  });

  it('two ends of one watch: the kind closes the old version once', async () => {
    const kind = await stand();
    const end = (one: Case) => (tx: SqlRunner) => endApplied(tx, one.id, WATCH);
    const one = await watched(kind);
    expect(await inOrder(end(one), end(one))).toEqual(['ok', 'ok']);
    const two = await watched(kind);
    const both = await Promise.allSettled([move(end(two)), move(end(two))]);
    expect(both.map(codeOf)).toEqual(['ok', 'ok']);
    for (const { subject } of [one, two]) {
      const finished = kind.calls.filter((c) => c.what === 'finish' && c.subject === subject);
      expect(finished).toHaveLength(1);
    }
  });

  it('a stop of a watched test and a tick', async () => {
    const kind = await stand();
    kind.facts.set('old', { price: 1_000 });
    const one = await watched(kind);
    // Its price fell, so the recheck wants it back; the stop has the row.
    kind.facts.set('new', { price: 700 });
    await withConn('migrator', 'platform', (c) =>
      c.query('update platform.experiments set limits_rev = 0 where id = $1::uuid', [one.id]),
    );
    let done: Promise<unknown> = Promise.resolve();
    await move(async (tx) => {
      const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
      await stopPlatformTest(tx, one.id, STOPPED, STAFF);
      done = recheck(kind);
      await waitsFor('platform', own?.pid as number);
    });
    await done;
    expect(await one.row()).toMatchObject({ outcome: 'stopped', returnWanted: null });
    expect(await one.inUse()).toBe('old');
  });

  it('200 rounds of an apply, a decision, an undo, a stop, a touch and a tick: no deadlock and no hang', {
    timeout: 300_000,
  }, async () => {
    const kind = await stand();
    kind.facts.set('old', { price: 1_000 });
    // The next list is due for every test, so each tick has a move to make.
    const seen = new Map<string, number>();
    for (let round = 0; round < 200; round += 1) {
      const waits = round % 2 === 0 ? ({ state: 'waits', winner: 'b' } as const) : {};
      const one =
        round % 3 === 0 ? await watched(kind) : await running(kind, { ...waits, limitsRev: 0 });
      const { rev } = await one.row();
      const calls: Record<string, () => Promise<unknown>> = {
        apply: () => move((tx) => one.use(tx, AI)),
        decide: () =>
          move(
            (tx): Promise<unknown> =>
              round % 4 === 0
                ? declineWinner(tx, one.id, STAFF, new Date(), rev)
                : one.use(tx, STAFF, 'b', rev),
          ),
        undo: async () => {
          const [found] = await db.query<{ id: string }>(
            'select id::text as id from platform.experiment_applies where subject = $1',
            [one.subject],
          );
          if (found) await move((tx) => undoApply(tx, found.id, 'price_floor', WATCH));
        },
        stop: () => move((tx) => stopPlatformTest(tx, one.id, STOPPED, STAFF)),
        touch: () =>
          platformApi('admin').experiment_touch(
            ...([kind.key, one.id, 'b', 'price_floor', true, null] as const),
          ),
        tick: () => recheck(kind),
      };
      const names = Object.keys(calls);
      const turned = names.map((_, i) => names[(i + round) % names.length] as string);
      const ended = await withinDeadline(
        Promise.allSettled(turned.map((name) => (calls[name] as () => Promise<unknown>)())),
        20_000,
      );
      ended.forEach((end, i) => {
        // Any other error, a deadlock (40P01) among them, is thrown here.
        const name = `${turned[i]} ${codeOf(end)}`;
        seen.set(name, (seen.get(name) ?? 0) + 1);
      });
      // Staff stop every test, so nothing of it stays in use.
      expect(await one.row(), `round ${round}`).toMatchObject({ state: 'ended' });
      expect(await one.inUse(), `round ${round}`).toBe('old');
      const applies = await rowsOf('experiment_applies', 'subject', one.subject);
      for (const { row } of applies) expect(row).toMatchObject({ undone_by: expect.any(String) });
    }
    // Each call won in some rounds, else they did not meet.
    for (const name of ['apply ok', 'decide ok', 'undo ok', 'stop ok', 'touch ok', 'tick ok']) {
      expect(seen.get(name) ?? 0, name).toBeGreaterThan(5);
    }
  });
});

describe('a process that dies', { timeout: 60_000 }, () => {
  const now = new Date();
  type Prepared = Case & { applyId?: string };
  const other = async (one: Prepared) => {
    await putThing(one.kind.key, one.subject, 'other');
    return one;
  };
  const plainInput = ({ kind, subject }: Case) => ({
    ...{ kind: kind.key, subject, testId: null, version: loose('new'), reason: 'by hand' },
  });
  const ended = { state: 'ended', outcome: 'stopped', endedAt: at() } as const;
  // The number of writes: of the kind, of the record, of the test, its event and the audit row.
  it.each<
    [
      string,
      number,
      (kind: Stand) => Promise<Prepared>,
      (tx: SqlRunner, one: Prepared) => Promise<unknown>,
    ]
  >([
    ['an apply by staff', 4, (kind) => running(kind), (tx, one) => one.use(tx)],
    ['an apply by the AI', 5, (kind) => running(kind), (tx, one) => one.use(tx, AI)],
    [
      'an apply without a test',
      2,
      (kind) => running(kind, ended),
      (tx, one) => applyVersion(tx, plainInput(one), STAFF),
    ],
    [
      'an undo by the watch',
      5,
      (kind) => watched(kind),
      (tx, one) => undoApply(tx, one.applyId as string, 'price_floor', WATCH, now),
    ],
    [
      'an undo that is blocked',
      2,
      async (kind) => other(await watched(kind)),
      (tx, one) => undoApply(tx, one.applyId as string, 'price_floor', WATCH, now),
    ],
    [
      'a stop',
      4,
      (kind) => watched(kind),
      (tx, { id }) => stopPlatformTest(tx, id, STOPPED, STAFF, now),
    ],
    [
      'a stop whose undo is blocked',
      4,
      async (kind) => other(await watched(kind)),
      (tx, { id }) => stopPlatformTest(tx, id, STOPPED, STAFF, now),
    ],
    [
      'the end of the watch',
      4,
      async (kind) => {
        // It closes something for the old version.
        kind.over.finish = async (tx, { subject }) => {
          await tx.query('update things_of_tests.in_use set ref = ref where subject = $1', [
            subject,
          ]);
        };
        return watched(kind);
      },
      (tx, { id }) => endApplied(tx, id, WATCH, now),
    ],
    [
      'a winner that goes to staff',
      3,
      (kind) => running(kind),
      (tx, { id }) => waitForStaff(tx, id, 'b', WATCH, now),
    ],
    [
      'a winner that is declined',
      2,
      (kind) => running(kind, { state: 'waits', winner: 'b' }),
      (tx, { id }) => declineWinner(tx, id, STAFF, now),
    ],
  ])(
    'after each write of %s: nothing is left, and the repeat works',
    async (_, writes, prepare, call) => {
      const one = await prepare(await stand());
      const before = await one.all();
      for (let n = 1; n <= writes; n += 1) {
        const killed = move(async (tx) => {
          const dying = dyingAfter(tx, n);
          await call(dying.tx, one);
          expect(dying.writes(), 'the number of writes').toBe(n);
          throw new Error(`the process died after write ${n}, before the commit`);
        });
        await expect(killed).rejects.toThrow(`the process died after write ${n}`);
        expect(await one.all(), `after write ${n}`).toEqual(before);
      }
      await move((tx) => call(tx, one));
      expect(await one.all()).not.toEqual(before);
    },
  );
});

describe('a kind that does something wrong', () => {
  it('an apply that throws, before or after it wrote: nothing is left', async () => {
    const kind = await stand();
    const one = await running(kind);
    const real = swapFns(kind.key, []);
    const before = await one.all();
    for (const wrote of [false, true]) {
      kind.over.apply = async (tx, input) => {
        if (wrote) await real.apply(tx, input);
        throw new Error('the shop is closed');
      };
      await expect(move((tx) => one.use(tx, AI))).rejects.toThrow('the shop is closed');
      expect(await one.all()).toEqual(before);
    }
    kind.over = {};
    await move((tx) => one.use(tx, AI));
    expect(await one.inUse()).toBe('new');
  });

  it('an undo that changes something and then says that something else is in use', async () => {
    const kind = await stand();
    const one = await watched(kind);
    kind.over.undo = async (tx, { subject }) => {
      await tx.query(`update things_of_tests.in_use set ref = 'half' where subject = $1`, [
        subject,
      ]);
      return 'changed_since';
    };
    expect(await move((tx) => undoApply(tx, one.applyId, 'not wanted', STAFF))).toBe(
      'changed_since',
    );
    expect(await one.inUse()).toBe('new');
    expect((await one.row()).state).toBe('watching');
  });

  it('an undo that throws, or answers neither: the stop is refused, and the test stays watched', async () => {
    const kind = await stand();
    const one = await watched(kind);
    const before = await one.all();
    for (const undo of [
      () => Promise.reject(new Error('the shop is closed')),
      async () => undefined as unknown as 'done',
    ]) {
      kind.over.undo = undo;
      for (const by of [STAFF, WATCH, KIND]) {
        await expect(move((tx) => stopPlatformTest(tx, one.id, STOPPED, by))).rejects.toThrow();
      }
      await expect(move((tx) => undoApply(tx, one.applyId, 'worse', STAFF))).rejects.toThrow();
      expect(await one.all()).toEqual(before);
    }
    kind.over = {};
    await move((tx) => stopPlatformTest(tx, one.id, STOPPED, STAFF));
    expect(await one.inUse()).toBe('old');
  });

  it('a kind whose functions this process does not know cannot take back or finish', async () => {
    const kind = await stand();
    const one = await watched(kind);
    platformApplies.removeForTests(kind.key);
    for (const why of [STOPPED, APPLIED]) {
      expect(await refused(one, (tx) => stopPlatformTest(tx, one.id, why, STAFF))).toBe('no_apply');
    }
    registerPlatformApply(kind.key, swapFns(kind.key, []));
    await move((tx) => stopPlatformTest(tx, one.id, STOPPED, STAFF));
  });
});

const recordOf = async (id: string) =>
  (await rowsOf('experiment_applies', 'id::text', id))[0]?.row as Record<string, unknown>;

describe('an undo', () => {
  it('twice: the second changes nothing', async () => {
    const one = await watched(await stand());
    const undo = (tx: SqlRunner) => undoApply(tx, one.applyId, ' sold less ', STAFF);
    expect(await move(undo)).toBe('done');
    expect(await one.inUse()).toBe('old');
    expect(await one.row()).toMatchObject({
      ...{ state: 'ended', outcome: 'returned', outcomeCode: 'staff', winner: 'b' },
    });
    expect(await recordOf(one.applyId)).toMatchObject({
      ...{ undone_by: 'staff', undone_staff_id: STAFF_ID, undo_code: 'staff' },
      ...{ undo_reason: 'sold less', undo_refused_at: null },
    });
    const before = await one.all();
    expect(await move(undo)).toBe('done');
    expect(await move((tx) => undoApply(tx, one.applyId, 'worse:0', WATCH))).toBe('done');
    expect(await one.all()).toEqual(before);
    expect(one.kind.calls.filter(({ what }) => what === 'undo')).toHaveLength(1);
  });

  it('after staff changed the thing: only the refusal is written, and a later one may work', async () => {
    const one = await watched(await stand());
    await putThing(one.kind.key, one.subject, 'other');
    const before = (await one.all()) as Record<string, unknown>;
    const now = new Date();
    const undo = (tx: SqlRunner) => undoApply(tx, one.applyId, 'price_floor', WATCH, now);
    expect(await move(undo)).toBe('changed_since');
    const record = await recordOf(one.applyId);
    expect(record).toMatchObject({ undone_at: null, undone_by: null, undo_code: 'changed_since' });
    expect(new Date(record.undo_refused_at as string)).toEqual(now);
    expect(record.undo_reason).toBeNull();
    const { applies: _, ...after } = (await one.all()) as Record<string, unknown>;
    const { applies: __, ...rest } = before;
    expect(after).toEqual(rest);

    await putThing(one.kind.key, one.subject, 'new');
    expect(await move(undo)).toBe('done');
    expect(await recordOf(one.applyId)).toMatchObject({
      undone_by: 'watch',
      undo_code: 'price_floor',
    });
  });

  it('takes the code of the limit as it stands on the test; other codes have the form of one', async () => {
    const kind = await stand();
    for (const wanted of ['each_floor:EUR', 'Preis-Boden']) {
      const one = await watched(kind);
      await move((tx) => touch(tx, one, wanted));
      expect(await move((tx) => undoApply(tx, one.applyId, wanted, WATCH))).toBe('done');
      expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: wanted });
    }
    const one = await watched(kind);
    for (const wrong of ['', 'By hand', 'Preis-Boden', 'a'.repeat(81)]) {
      expect(await refused(one, (tx) => undoApply(tx, one.applyId, wrong, AI)), wrong).toBe(
        'invalid',
      );
    }
    expect(await refused(one, (tx) => undoApply(tx, newId(), 'x', STAFF))).toBe('not_found');
    expect(await refused(one, (tx) => undoApply(tx, 'x', 'x', STAFF))).toBe('not_found');
  });

  it('after the test ended: staff may, the watch leaves it alone, a kind leaves an audit row', async () => {
    const kind = await stand();
    const one = await watched(kind);
    await move((tx) => endApplied(tx, one.id, WATCH));
    const { rev } = await one.row();
    expect(await refused(one, (tx) => undoApply(tx, one.applyId, 'worse:0', WATCH))).toBe(
      'wrong_state',
    );
    const old = (tx: SqlRunner) =>
      undoApply(tx, one.applyId, 'not wanted', STAFF, new Date(), rev - 1);
    expect(await refused(one, old), 'decided while it was watched').toBe('changed_since');
    expect(await move((tx) => undoApply(tx, one.applyId, 'not wanted', STAFF))).toBe('done');
    expect(await one.inUse()).toBe('old');
    expect(await one.row()).toMatchObject({ outcome: 'applied', rev });

    const two = await watched(kind);
    await move((tx) => endApplied(tx, two.id, WATCH));
    await move((tx) => undoApply(tx, two.applyId, 'worse:0', KIND));
    const audits = await rowsOf('staff_audit', 'target', `experiment_apply:${two.applyId}`);
    expect(audits.map(({ row }) => row)).toMatchObject([
      {
        ...{ staff_id: null, action: 'experiments.undo' },
        detail: { source: 'auto', origin: 'kind', code: 'worse:0', applyId: two.applyId },
      },
    ]);
  });
});

describe('the ways out of `watching`', () => {
  it('`applied`: the winner stays, the kind is told once, and nothing is undone', async () => {
    const kind = await stand();
    for (const [by, end, code] of [
      [WATCH, (tx: SqlRunner, id: string) => endApplied(tx, id, WATCH), 'watched'],
      [KIND, (tx: SqlRunner, id: string) => stopPlatformTest(tx, id, APPLIED, KIND), 'stage_four'],
    ] as const) {
      const one = await watched(kind);
      await move((tx) => end(tx, one.id));
      expect(await one.row(), by.origin).toMatchObject({
        ...{ state: 'ended', outcome: 'applied', outcomeCode: code },
      });
      expect(await one.inUse()).toBe('new');
      expect(await recordOf(one.applyId)).toMatchObject({ undone_at: null, undo_code: null });
      const mine = () => kind.calls.filter(({ subject }) => subject === one.subject);
      expect(mine().map(({ what }) => what)).toEqual(['apply', 'finish']);
      // Repeated it changes nothing.
      const before = await one.all();
      await move((tx) => endApplied(tx, one.id, WATCH));
      expect(await refused(one, (tx) => stopPlatformTest(tx, one.id, APPLIED, KIND))).toBe(
        'wrong_state',
      );
      expect(await one.all()).toEqual(before);
      expect(mine()).toHaveLength(2);
    }
  });

  it('`applied` needs a watched test with an apply that stands and no return that is wanted', async () => {
    const kind = await stand();
    const end = (one: Case) => refused(one, (tx) => endApplied(tx, one.id, WATCH));
    const stop = (one: Case) => refused(one, (tx) => stopPlatformTest(tx, one.id, APPLIED, KIND));
    for (const [over, code] of [
      [{}, 'no_apply'],
      [{ state: 'waits', winner: 'b' }, 'no_apply'],
      // Past every rule: a test that says it is watched, and nothing was applied.
      [{ state: 'watching', winner: 'b' }, 'no_apply'],
      [{ state: 'ended', outcome: 'stopped', endedAt: at() }, 'wrong_state'],
    ] as const) {
      const one = await running(kind, over);
      expect([await end(one), await stop(one)]).toEqual([code, code]);
    }
    const wanted = await watched(kind);
    await move((tx) => touch(tx, wanted));
    expect([await end(wanted), await stop(wanted)]).toEqual(['wrong_state', 'wrong_state']);
    expect(kind.calls.filter(({ what }) => what === 'finish')).toEqual([]);
  });

  it('a kind that watches itself ends as `returned`, before and after it put the old version back', async () => {
    const kind = await stand({ watchedBy: 'kind' });
    for (const isBack of [false, true]) {
      const one = await watched(kind, KIND, { watchedBy: 'kind' });
      if (isBack) await putThing(kind.key, one.subject, 'old');
      await move((tx) => stopPlatformTest(tx, one.id, RETURNED, KIND));
      expect(await one.row()).toMatchObject({ outcome: 'returned', outcomeCode: 'worse:0' });
      expect(await one.inUse()).toBe('old');
      expect(await recordOf(one.applyId)).toMatchObject({
        ...{ undone_by: 'kind', undo_code: 'worse:0', undo_refused_at: null },
      });
      const { events, audits } = (await one.all()) as Record<string, { row: object }[]>;
      const detail = { from: 'watching', outcome: 'returned', undone: !isBack };
      expect(events?.at(-1)?.row).toMatchObject({ event: 'stopped', origin: 'kind', detail });
      expect(audits).toHaveLength(2);
    }
  });

  it('staff, the AI and the watch: taken back, also when a return is wanted already', async () => {
    const kind = await stand();
    for (const by of [STAFF, AI, WATCH]) {
      for (const isWanted of [false, true]) {
        const one = await watched(kind);
        if (isWanted) await move((tx) => touch(tx, one));
        await move((tx) => stopPlatformTest(tx, one.id, STOPPED, by));
        expect(await one.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'by_staff' });
        expect(await one.inUse()).toBe('old');
        const code = by === STAFF ? 'staff' : 'by_staff';
        expect(await recordOf(one.applyId)).toMatchObject({
          undone_by: by.origin,
          undo_code: code,
        });
      }
    }
  });

  it('with something else in use it stays, the test ends as `undo_blocked`, and staff are told', async () => {
    const kind = await stand();
    for (const by of [STAFF, AI, WATCH]) {
      for (const why of [STOPPED, RETURNED]) {
        const one = await watched(kind);
        await putThing(kind.key, one.subject, 'other');
        await move((tx) => stopPlatformTest(tx, one.id, why, by));
        expect(await one.row()).toMatchObject({ outcome: 'stopped', outcomeCode: 'undo_blocked' });
        expect(await one.inUse()).toBe('other');
        expect(await recordOf(one.applyId)).toMatchObject({
          ...{ undone_at: null, undo_code: 'changed_since', undo_refused_at: expect.any(String) },
        });
      }
    }
  });

  it('a stop with a bad code takes nothing back', async () => {
    const one = await watched(await stand());
    const why = { outcome: 'stopped', code: 'By hand' } as const;
    expect(await refused(one, (tx) => stopPlatformTest(tx, one.id, why, STAFF))).toBe('invalid');
    expect(one.kind.calls).toHaveLength(1);
  });
});

describe('a winner that waits', () => {
  it('goes to staff from a test that runs, and to nobody else', async () => {
    const kind = await stand();
    const one = await running(kind);
    const wait = (version: VersionKey) => (tx: SqlRunner) =>
      waitForStaff(tx, one.id, version, WATCH);
    expect(await refused(one, wait('a'))).toBe('invalid');
    await move(wait('b'));
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b', outcome: null });
    expect(await refused(one, wait('b'))).toBe('wrong_state');
    for (const by of [AI, KIND, WATCH]) {
      expect(await refused(one, (tx) => one.use(tx, by)), by.origin).toBe('wrong_state');
    }
    // Staff may take another one than the figures name.
    await move((tx) => one.use(tx, STAFF, 'c'));
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'c' });
    expect(await one.inUse()).toBe('third');

    const dropped = await running(kind);
    await move((tx) => touch(tx, dropped));
    expect(await refused(dropped, (tx) => waitForStaff(tx, dropped.id, 'b', WATCH))).toBe(
      'version_dropped',
    );
  });

  it('is declined by staff, or by the time', async () => {
    const kind = await stand();
    for (const [by, code] of [
      [STAFF, 'by_staff'],
      [WATCH, 'not_decided'],
    ] as const) {
      const one = await running(kind, { state: 'waits', winner: 'b' });
      const decline = (tx: SqlRunner) => declineWinner(tx, one.id, by);
      await move(decline);
      expect(await one.row()).toMatchObject({ outcome: 'declined', outcomeCode: code });
      expect(await one.inUse()).toBe('old');
      expect(await refused(one, decline)).toBe('wrong_state');
    }
    const runs = await running(kind);
    expect(await refused(runs, (tx) => declineWinner(tx, runs.id, STAFF))).toBe('wrong_state');
    expect(kind.calls).toEqual([]);
  });
});

describe('new shares while a winner is watched', () => {
  const IN_USE = { code: 'invalid', issues: [{ path: 'shares.b', code: 'in_use' }] };
  const none = { a: 10_000, b: 0, c: 0 };
  const less = { a: 5_000, b: 5_000, c: 0 };

  it('on the platform: they do not take away what is in use', async () => {
    const one = await watched(await stand());
    const before = await one.all();
    const refusedWith = await refusal(move((tx) => setPlatformShares(tx, one.id, none, STAFF)));
    expect(refusedWith).toMatchObject(IN_USE);
    expect(await one.all()).toEqual(before);
    await move((tx) => setPlatformShares(tx, one.id, less, STAFF));
    expect((await one.row()).stages.at(-1)?.shares).toEqual(less);
  });

  it('in a tenant: the same', async () => {
    const tenant = await createTestTenant();
    try {
      const { key: kind } = gateKind('tenant');
      const id = await plantTest(tenant, {
        ...{ kind, state: 'watching', winner: 'b' },
        stages: [{ no: 1, from: at(-MINUTE), shares: { a: 1000, b: 9000 } }],
      });
      const actor = { userId: null, staffId: STAFF_ID, requestId: 'apply.test' };
      const shares = (next: Record<string, number>) =>
        setTenantShares(getTenantDb(tenant.tenantId), actor, id, next);
      expect(await refusal(shares({ a: 10_000, b: 0 }))).toMatchObject(IN_USE);
      expect(await shares({ a: 5000, b: 5000 })).toMatchObject({ stage: 2 });
    } finally {
      await deleteIndexRows([tenant.tenantId]);
      await purgeTenant(tenant.tenantId);
    }
  });
});

describe('the figures', () => {
  /** What the report says while no result is stored. */
  const NOTHING_YET = { state: 'too_early', winner: null, drop: [], leads: {}, leadsDiffer: false };

  it('are those of the stored totals, and nobody replaces them outside a software test', async () => {
    const one = await running(await stand());
    expect(await verdictOfTest(db, one.id, new Date())).toEqual(WINS);
    vi.stubEnv('VITEST', '');
    vi.stubEnv('NODE_ENV', 'production');
    // What was put in their place before does not count either.
    expect(await verdictOfTest(db, one.id, new Date())).toEqual(NOTHING_YET);
    const undo = setVerdictsForTests(async () => ({ ...WINS, winner: 'c' }));
    expect(await verdictOfTest(db, one.id, new Date())).toEqual(NOTHING_YET);
    expect((await refusal(move((tx) => one.use(tx, AI)))).code).toBe('no_winner');
    vi.unstubAllEnvs();
    expect(await verdictOfTest(db, one.id, new Date())).toEqual(WINS);
    undo();
    expect(await verdictOfTest(db, one.id, new Date())).toEqual(WINS);
  });
});

it('every list, content and detail stands as a document, never as a text that holds one', async () => {
  const typesOf = async (table: string, column: string, where: string, value: string[]) =>
    (
      await db.query<{ type: string }>(
        `select distinct jsonb_typeof(${column}) as type from platform.${table}
          where ${where} and ${column} is not null`,
        [value],
      )
    ).map((row) => row.type);
  const ofTests = 'id = any($1::uuid[])';
  for (const column of ['versions', 'stages', 'goals']) {
    expect(await typesOf('experiments', column, ofTests, tests), column).toEqual(['array']);
  }
  const ofKinds = 'kind = any($1::text[])';
  for (const [table, column, where, value] of [
    ['experiment_events', 'detail', 'test_id = any($1::uuid[])', tests],
    ['experiment_applies', 'before', ofKinds, kinds],
    ['experiment_applies', 'after', ofKinds, kinds],
    ['experiment_kinds', 'limits', ofKinds, kinds],
    ['experiment_limit_history', 'limits', ofKinds, kinds],
  ] as const) {
    expect(await typesOf(table, column, where, value), `${table}.${column}`).toEqual(['object']);
  }
});
