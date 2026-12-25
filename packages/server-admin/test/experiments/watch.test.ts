// The steps `returns` and `watch` of the platform's tick (TAB3S09a), where no story tells them: every
// answer of the rules carried out, over tests that run, wait and are watched; what moved between the
// read and the move; a tick that is killed, one beside another, and one without time; and which tests
// are confirmed. The things in use are rows of apply-kinds.ts.
import { authDb, type SqlRunner } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import type { LimitSpec, Verdict } from '@erp/experiment-rules';
import type { TestVersion, VersionKey } from '@erp/experiments';
import {
  type ApplyFns,
  armFor,
  type By,
  forgetOpenTests,
  type TestKind,
  type TestRow,
} from '@erp/server/experiments';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { removeTestKindForTests } from '../../../server/src/experiments/kinds.ts';
import { policySeamForTests } from '../../../server/src/experiments/policy.ts';
import { dbFaults } from '../../../server/test/experiments/faulty-db.ts';
import { storedPlatformTest } from '../../../server/test/experiments/platform-tests.ts';
import { chose, type Handed } from '../../../server/test/experiments/report-as-verdict.ts';
import {
  B_ANNOYS,
  B_WINS,
  B_WORSE_SINCE,
  fiveDays,
  HALF_HANDED_IN,
  IMPOSSIBLE,
  NOBODY_WINS,
} from '../../../server/test/experiments/watched-figures.ts';
import { platformApplies } from '../../src/experiments/applies.ts';
import {
  applyVersion,
  keepVerdict,
  putPlatformTotals,
  readPlatformTest,
  registerPlatformApply,
  reportOf,
  setMode,
  setPlatformShares,
  stopPlatformTest,
  watchPlatformTest,
} from '../../src/experiments/index.ts';
import { leftOf, PART_UNTIL_MS, TICK_MS } from '../../src/experiments/pace.ts';
import { recheckStep } from '../../src/experiments/steps/recheck.ts';
import { returnsStep } from '../../src/experiments/steps/returns.ts';
import { watchStep } from '../../src/experiments/steps/watch.ts';
import { setVerdictsForTests } from '../../src/experiments/verdict.ts';
import { NO_ANSWER, UNFLUSHED } from '../../src/experiments/walk.ts';
import { FLEET_STOP_MARGIN_MS } from '../../src/fleet/budget.ts';
import { type Call, forgetThings, putThing, swapFns, thingsOf } from './apply-kinds.ts';
import { crowd } from './figure-stories/home.ts';
import { plantUnits } from './figures-platform-home.ts';
import {
  AI,
  FLOOR,
  type GateKind,
  gateKind,
  REVIEWED,
  removeKinds,
  STAFF,
  saveList,
  thing,
  waitsFor,
} from './gate-sides.ts';
import { deleteTests } from './platform-home.ts';

const seen = vi.hoisted(() => ({ statements: [] as string[], transactions: 0 }));
vi.mock('@erp/db', async (importOriginal) => {
  const { faultyDb } = await import('../../../server/test/experiments/faulty-db.ts');
  const faulty = faultyDb(await importOriginal<typeof import('@erp/db')>());
  return {
    ...faulty,
    authDb: (...args: Parameters<typeof faulty.authDb>) => {
      const real = faulty.authDb(...args);
      return {
        ...real,
        query: (text: string, params?: unknown[]) => {
          seen.statements.push(text);
          return real.query(text, params);
        },
        transaction: <T>(fn: (tx: SqlRunner) => Promise<T>) => {
          seen.transactions += 1;
          return real.transaction(fn);
        },
      };
    },
  };
});

const db = authDb('admin');
const MINUTE = 60_000;
const DAY = 86_400_000;
const PLENTY = 60_000;
const LIST = {
  ...{ price_floor: 500, discount_most: 50, test_share_most: 2_000, tests_at_once_most: 100 },
};
const MOST: LimitSpec = {
  code: 'discount_most',
  kind: 'most',
  act: 'use',
  fact: 'discount',
  op: 'at_most',
  value: { staff: true, type: 'number', min: 0, max: 100 },
};

const QUIET: Verdict = {
  state: 'too_early',
  winner: null,
  drop: [],
  leads: {},
  leadsDiffer: false,
};
const WINS: Verdict = { ...QUIET, state: 'winner', winner: 'b' };
const WORSE: Verdict = { ...QUIET, drop: [{ key: 'b', goal: 0 }] };
/** What the figures say of a test; a function is asked anew each time. */
const verdicts = new Map<string, Verdict | (() => Promise<Verdict | null>)>();

const tests: string[] = [];
const kinds: string[] = [];
let undoVerdicts = () => {};
/** The cases say what the figures are; those of "the stored figures" put them into the tables instead. */
const sayVerdicts = () => {
  undoVerdicts = setVerdictsForTests(async (_conn, id) => {
    const verdict = verdicts.get(id) ?? null;
    return typeof verdict === 'function' ? verdict() : verdict;
  });
};
beforeAll(sayVerdicts);
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  Object.assign(dbFaults, { move: null, dead: false });
  vi.restoreAllMocks();
});
afterAll(async () => {
  undoVerdicts();
  for (const kind of kinds) platformApplies.removeForTests(kind);
  await removeKinds();
  await forgetThings(kinds);
  await deleteTests(tests);
  await withConn('migrator', 'platform', async (c) => {
    for (const table of ['experiment_applies', 'experiment_touches']) {
      await c.query(`delete from platform.${table} where kind = any($1::text[])`, [kinds]);
    }
    await c.query('delete from platform.experiment_totals where test_id = any($1::uuid[])', [
      tests,
    ]);
  });
});

/** The lines the tick wrote about failures. */
const said = () => vi.mocked(console.error).mock.calls.map(([line]) => String(line));

interface Stand extends GateKind {
  calls: Call[];
  /** What a case puts in the place of one of the functions. */
  over: Partial<ApplyFns<SqlRunner>>;
}

/** A kind whose AI applies, with a complete list. */
async function stand(over: Partial<TestKind> = {}): Promise<Stand> {
  const kind = gateKind('platform', {
    limits: [FLOOR, REVIEWED, MOST],
    current: async (_read, subject) => {
      const ref = (await thingsOf(kind.key)).get(subject);
      return ref === undefined ? null : thing(ref);
    },
    facts: async (_read, { ref }) => {
      const facts = kind.facts.get(ref);
      if (facts === 'throws') throw new Error(`nobody knows ${ref}`);
      return { price: 900, discount: 0, currency: 'EUR', reviewed: true, ...facts };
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
  await saveList(key, LIST);
  await mode(key, 'ai_applies');
  return one;
}

const mode = (kind: string, to: 'ai_applies' | 'staff_first') =>
  withConn('migrator', 'platform', (c) => modeIn(c, kind, to));
async function modeIn(tx: SqlRunner, kind: string, to: 'ai_applies' | 'staff_first') {
  const [row] = await tx.query<{ rev: number }>(
    'select rev from platform.experiment_kinds where kind = $1',
    [kind],
  );
  await setMode(tx, { target: kind, mode: to, expectedRev: row?.rev ?? 0 }, STAFF);
}
const switchKind = (kind: string, off: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_switches (scope, tenant_id, off, reason, set_by)
       values ($1, null, $2, 'a case says so', $3::uuid)
       on conflict (scope) do update set off = excluded.off`,
      [`kind:${kind}`, off, newId()],
    ),
  );

interface One {
  kind: Stand;
  id: string;
  subject: string;
  row(): Promise<TestRow>;
  inUse(): Promise<string | undefined>;
  /** The events since the test was planted, oldest first. */
  events(): Promise<{ event: string; origin: string; detail: Record<string, unknown> }[]>;
  /** All that a tick could change but the confirmation. */
  all(): Promise<unknown>;
}

const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

/** A test of `old`, `new` and `third` that runs, last confirmed half an hour ago. */
async function running(kind: Stand, over: Partial<TestRow> = {}): Promise<One> {
  const id = newId();
  const subject = newId();
  const versions = (['old', 'new', 'third'] as const).map(
    (ref, i): TestVersion => ({
      ...{ key: 'abc'.charAt(i) as VersionKey, ...thing(ref), droppedAt: null, dropCode: null },
    }),
  );
  const stages = [{ no: 1, from: ago(MINUTE), shares: { a: 6000, b: 2000, c: 2000 } }];
  const [row] = await db.query<{ limitsRev: number }>(
    'select limits_rev as "limitsRev" from platform.experiment_kinds where kind = $1',
    [kind.key],
  );
  tests.push(id);
  await storedPlatformTest({
    ...{ id, kind: kind.key, subject, versions, stages, limitsRev: row?.limitsRev ?? 0 },
    watchedUntil: ago(-30 * MINUTE),
    ...over,
  });
  await putThing(kind.key, subject, 'old');
  const events: One['events'] = () =>
    db.query(
      `select event, origin, detail from platform.experiment_events
        where test_id = $1::uuid order by at, id`,
      [id],
    );
  const inUse = async () => (await thingsOf(kind.key)).get(subject);
  const read = async () => (await readPlatformTest(db, id)) as TestRow;
  return {
    ...{ kind, id, subject, events, inUse },
    row: read,
    all: async () => ({
      test: { ...(await read()), watchedUntil: null },
      events: await events(),
      applies: await db.query(
        'select * from platform.experiment_applies where test_id = $1::uuid',
        [id],
      ),
      audits: await db.query('select * from platform.staff_audit where target = $1 order by id', [
        `experiment:${id}`,
      ]),
      inUse: await inUse(),
    }),
  };
}

/** The same with `new` in use, put there by the AI or by staff. */
async function watched(kind: Stand, by: By = AI, now = new Date()): Promise<One> {
  const one = await running(kind);
  verdicts.set(one.id, WINS);
  const input = { kind: kind.key, subject: one.subject, testId: one.id, version: 'b' as const };
  await db.transaction((tx) => applyVersion(tx, { ...input, reason: 'it won' }, by, now));
  verdicts.set(one.id, QUIET);
  return one;
}

async function waiting(kind: Stand, waitedMs: number): Promise<One> {
  const one = await running(kind, { state: 'waits', winner: 'b' });
  await withConn('migrator', 'platform', (c) =>
    c.query(
      `insert into platform.experiment_events (id, test_id, event, origin, at)
       values ($1::uuid, $2::uuid, 'waits', 'watch', $3::timestamptz)`,
      [newId(), one.id, ago(waitedMs)],
    ),
  );
  return one;
}

const touch = (one: One, version: VersionKey, code: string, never: boolean) =>
  withConn('migrator', 'platform', (c) =>
    c.query('select platform_api.experiment_touch($1, $2::uuid, $3, $4, $5, null)', [
      ...[one.kind.key, one.id, version, code, never],
    ]),
  );

interface Tick {
  now?: Date;
  left?: () => number;
  steps?: readonly (typeof watchStep)[];
}
/** The three steps in the order of the tick, over these kinds; answers their units. */
async function tick(
  over: Stand | readonly Stand[],
  {
    now = new Date(),
    left = () => PLENTY,
    steps = [returnsStep, recheckStep, watchStep],
  }: Tick = {},
): Promise<number[]> {
  const only = [over].flat().map(({ key }) => key);
  const units: number[] = [];
  for (const step of steps) {
    const ctx = { now, left, cursorPrefix: 'tab3s09a', kinds: only };
    units.push((await step.run(ctx).catch(() => ({ units: -1 }))).units);
  }
  return units;
}
const confirmedAt = (now: Date) => new Date(now.getTime() + 60 * MINUTE).toISOString();
const names = async (one: One) => (await one.events()).map(({ event }) => event);

describe('a test that runs', () => {
  it('gets one drop per tick, and then no other', async () => {
    const kind = await stand();
    const one = await running(kind);
    verdicts.set(one.id, {
      ...QUIET,
      drop: [
        { key: 'b', goal: 0 },
        { key: 'c', goal: 1 },
      ],
    });
    await tick(kind);
    expect((await one.row()).versions.map((v) => v.dropCode)).toEqual([null, 'worse:0', null]);
    expect((await one.row()).stages.at(-1)?.shares).toEqual({ a: 8000, b: 0, c: 2000 });
    const now = new Date();
    await tick(kind, { now });
    const after = await one.row();
    expect(after).toMatchObject({ state: 'running', rev: 4, watchedUntil: confirmedAt(now) });
    expect(after.versions.map((v) => v.dropCode)).toEqual([null, 'worse:0', 'worse:1']);
    expect(after.stages.at(-1)?.shares).toEqual({ a: 10_000, b: 0, c: 0 });
    const before = await one.all();
    await tick(kind);
    expect(await one.all()).toEqual(before);
    expect(await names(one)).toEqual(['dropped', 'dropped']);
  });

  it('has its clean winner put into use by the AI', async () => {
    const kind = await stand();
    const one = await running(kind);
    verdicts.set(one.id, WINS);
    const now = new Date();
    await tick(kind, { now });
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b', rev: 3 });
    expect(await one.inUse()).toBe('new');
    expect(await one.events()).toMatchObject([{ event: 'applied', origin: 'ai' }]);
    const audits = await db.query(
      'select action, detail from platform.staff_audit where target = $1',
      [`experiment:${one.id}`],
    );
    expect(audits).toMatchObject([{ action: 'experiments.decide', detail: { origin: 'ai' } }]);
  });

  it.each<[string, Partial<Verdict>, 'ai_applies' | 'staff_first']>([
    ['in the mode that leaves it to them', {}, 'staff_first'],
    ['when its two leads differ', { leadsDiffer: true }, 'ai_applies'],
  ])('has its winner wait for staff %s', async (_, over, to) => {
    const kind = await stand();
    await mode(kind.key, to);
    const one = await running(kind);
    verdicts.set(one.id, { ...WINS, ...over });
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    expect(await one.inUse()).toBe('old');
    expect(await one.events()).toMatchObject([{ event: 'waits', origin: 'watch' }]);
  });

  it.each(['no_better', 'no_difference', 'undecided', 'broken'] as const)(
    'ends as %s when the figures say so',
    async (state) => {
      const kind = await stand();
      const one = await running(kind);
      verdicts.set(one.id, { ...QUIET, state });
      await tick(kind);
      expect(await one.row()).toMatchObject({ state: 'ended', outcome: state, outcomeCode: state });
      expect(await one.inUse()).toBe('old');
    },
  );

  it('loses a version that `most` limits refuse far more often than `a`', async () => {
    const kind = await stand();
    const [few, many] = [await running(kind), await running(kind)];
    const units = async (one: One) => {
      for (const version of ['a', 'b']) {
        await withConn('migrator', 'platform', (c) =>
          c.query(
            `insert into platform.experiment_units (test_id, unit, version, stage, share, seen_at)
             select $1::uuid, $2 || i, $2, 1, 2000, now() from generate_series(1, 20) i`,
            [one.id, version],
          ),
        );
      }
    };
    for (const one of [few, many]) await units(one);
    for (let i = 0; i < 2; i += 1) await touch(few, 'b', 'discount_most', false);
    seen.statements.length = 0;
    await tick(kind);
    expect(seen.statements.filter((text) => text.includes('experiment_units'))).toEqual([]);

    for (let i = 0; i < 12; i += 1) await touch(many, 'b', 'discount_most', false);
    // As many of a limit that is no `most` limit say nothing here.
    for (let i = 0; i < 12; i += 1) await touch(few, 'b', 'unknown_act', false);
    await tick(kind);
    expect(await many.events()).toMatchObject([
      { event: 'dropped', detail: { version: 'b', code: 'discount_most' } },
    ]);
    expect(await names(few)).toEqual([]);
  });
});

describe('a test that waits for staff', () => {
  it('is left alone, also with other figures, another mode and its winner dropped', async () => {
    const kind = await stand();
    const one = await waiting(kind, 29 * DAY);
    verdicts.set(one.id, { ...WORSE, state: 'no_better' });
    const before = await one.all();
    const now = new Date();
    await tick(kind, { now });
    expect(await one.all()).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(confirmedAt(now));

    await touch(one, 'b', 'price_floor', true);
    const dropped = await one.all();
    await tick(kind);
    expect(await one.all()).toEqual(dropped);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
  });

  it('ends as declined after 30 days, and `a` stays', async () => {
    const kind = await stand();
    const one = await waiting(kind, 30 * DAY + MINUTE);
    await tick(kind);
    const end = { state: 'ended', outcome: 'declined', outcomeCode: 'not_decided' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('old');
    expect((await one.events()).at(-1)).toMatchObject({ event: 'declined', origin: 'watch' });
  });
});

describe('a winner that is watched', () => {
  it('of staff that turned worse: they are told once for each reason', async () => {
    const kind = await stand();
    const one = await watched(kind, STAFF);
    const { rev } = await one.row();
    const goals = [0, 0, 1, 1, 0];
    for (const goal of goals) {
      verdicts.set(one.id, { ...QUIET, drop: [{ key: 'b', goal }] });
      await tick(kind);
    }
    const worse = (await one.events()).filter(({ event }) => event === 'worse');
    expect(worse.map(({ detail }) => detail)).toEqual([
      { rev, version: 'b', code: 'worse:0' },
      { rev, version: 'b', code: 'worse:1' },
      { rev, version: 'b', code: 'worse:0' },
    ]);
    expect(await one.row()).toMatchObject({ state: 'watching', rev });
    expect(await one.inUse()).toBe('new');
  });

  it('of the AI that turned worse goes back', async () => {
    const kind = await stand();
    const one = await watched(kind);
    verdicts.set(one.id, WORSE);
    await tick(kind);
    const end = { state: 'ended', outcome: 'returned', outcomeCode: 'worse:0' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('old');
  });

  it('stays after 14 days without the time it was switched off, which is noted once each way', async () => {
    const kind = await stand();
    const start = Date.now();
    const one = await watched(kind, AI, new Date(start));
    const on = (days: number) => tick(kind, { now: new Date(start + days * DAY) });
    await on(1);
    await switchKind(kind.key, true);
    // Worse figures move nothing meanwhile.
    verdicts.set(one.id, WORSE);
    for (const day of [2, 3, 4]) await on(day);
    verdicts.set(one.id, QUIET);
    await switchKind(kind.key, false);
    for (const day of [5, 14, 16.9]) await on(day);
    expect(await names(one)).toEqual(['applied', 'off', 'on']);
    expect(await one.row()).toMatchObject({ state: 'watching' });
    await on(17);
    const end = { state: 'ended', outcome: 'applied', outcomeCode: 'watched' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('new');
    expect(kind.calls.map(({ what }) => what)).toEqual(['apply', 'finish']);
  });
});

describe('something else is in use by now', () => {
  it.each(['a wanted return', 'worse figures'])('%s: the test ends once', async (why) => {
    const kind = await stand();
    const one = await watched(kind);
    await putThing(kind.key, one.subject, 'other');
    if (why === 'worse figures') verdicts.set(one.id, WORSE);
    else await touch(one, 'b', 'price_floor', true);
    await tick(kind);
    const end = { state: 'ended', outcome: 'stopped', outcomeCode: 'undo_blocked' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('other');
    const applies = await db.query(
      `select undone_at, undo_refused_at is not null as refused, undo_code
         from platform.experiment_applies where test_id = $1::uuid`,
      [one.id],
    );
    expect(applies).toEqual([{ undone_at: null, refused: true, undo_code: 'changed_since' }]);
    const last = (await one.events()).at(-1);
    expect(last).toMatchObject({ event: 'stopped', origin: 'watch', detail: { undone: false } });
    const before = await one.all();
    expect(await tick(kind)).toEqual([0, 0, 0]);
    expect(await one.all()).toEqual(before);
    expect(said()).toEqual([]);
  });

  it('a winner is not put over it: the test ends with the code `changed_since`', async () => {
    const kind = await stand();
    const one = await running(kind);
    verdicts.set(one.id, WINS);
    await putThing(kind.key, one.subject, 'other');
    expect(await watchPlatformTest(await one.row(), new Date())).toBe('end');
    const end = { state: 'ended', outcome: 'stopped', outcomeCode: 'changed_since' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('other');
    expect(await names(one)).toEqual(['stopped']);
    const before = await one.all();
    await tick(kind);
    expect(await one.all()).toEqual(before);
  });
});

describe('what changed between the read and the move', () => {
  /** The figures `first`, and `meanwhile` done before the first reader gets them; then `then`. */
  const meanwhile = (one: One, first: Verdict, act: () => Promise<unknown>, then = first) => {
    let isFirst = true;
    verdicts.set(one.id, async () => {
      if (!isFirst) return then;
      isFirst = false;
      await act();
      return first;
    });
  };

  it('a touch dropped the winner: nothing is written, the next tick decides anew', async () => {
    const kind = await stand();
    const one = await running(kind);
    const { watchedUntil } = await one.row();
    let after: unknown;
    meanwhile(one, WINS, async () => {
      await touch(one, 'b', 'price_floor', true);
      after = await one.all();
    });
    await tick(kind);
    expect(await one.all()).toEqual(after);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    // These figures are older than the drop.
    await tick(kind);
    expect(await one.all()).toEqual(after);
    expect((await one.row()).watchedUntil).not.toBe(watchedUntil);
    expect(await one.inUse()).toBe('old');
    expect(said()).toEqual([]);
  });

  it('new shares: an apply with the old `rev` does not end the test', async () => {
    const kind = await stand();
    const one = await running(kind);
    const shares = { a: 5000, b: 2500, c: 2500 };
    meanwhile(one, WINS, () =>
      db.transaction((tx) => setPlatformShares(tx, one.id, shares, STAFF)),
    );
    expect(await watchPlatformTest(await one.row(), new Date())).toBe('stay');
    expect(await one.row()).toMatchObject({ state: 'running', rev: 3 });
    expect(await one.inUse()).toBe('old');
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
  });

  it('new shares and what is in use: only the next tick ends the test', async () => {
    const kind = await stand();
    const one = await running(kind);
    const shares = { a: 5000, b: 2500, c: 2500 };
    meanwhile(one, WINS, async () => {
      await db.transaction((tx) => setPlatformShares(tx, one.id, shares, STAFF));
      await putThing(kind.key, one.subject, 'other');
    });
    await tick(kind);
    expect(await names(one)).toEqual(['stage']);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'ended', outcomeCode: 'changed_since' });
    expect(await one.inUse()).toBe('other');
  });

  it('a touch wants the return while there is nothing to do: the test is not confirmed', async () => {
    const kind = await stand();
    const one = await watched(kind);
    const { watchedUntil } = await one.row();
    meanwhile(one, QUIET, () => touch(one, 'b', 'price_floor', true));
    await tick(kind, { now: new Date(Date.now() + MINUTE) });
    expect(await one.row()).toMatchObject({ returnWanted: 'price_floor', watchedUntil });
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'returned' });
  });

  it('the mode: it is not applied, and waits for staff in the next tick', async () => {
    const kind = await stand();
    const one = await running(kind);
    const before = await one.all();
    meanwhile(one, WINS, () => mode(kind.key, 'staff_first'));
    await tick(kind);
    expect(await one.all()).toEqual(before);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    expect(said()).toEqual([]);
  });

  it('the figures: `applyVersion` reads them again and refuses', async () => {
    const kind = await stand();
    const one = await running(kind);
    const before = await one.all();
    meanwhile(one, WINS, async () => {}, QUIET);
    await tick(kind);
    expect(await one.all()).toEqual(before);
    expect(said()).toEqual([]);
  });

  it('a touch wants the return after the step `returns`: the watch does it', async () => {
    const kind = await stand();
    const one = await watched(kind);
    await touch(one, 'b', 'price_floor', true);
    verdicts.set(one.id, () => Promise.reject(new Error('no figures')));
    expect(await tick(kind, { steps: [watchStep] })).toEqual([1]);
    const end = { state: 'ended', outcome: 'returned', outcomeCode: 'price_floor' };
    expect(await one.row()).toMatchObject(end);
    expect(await one.inUse()).toBe('old');
  });
});

describe('two at once, and one that dies', () => {
  /** One test for each sort of transaction of a tick, each of a kind of its own. */
  async function several(): Promise<{ all: One[]; kinds: Stand[] }> {
    const back = await watched(await stand());
    await touch(back, 'b', 'price_floor', true);
    const drops = await running(await stand());
    verdicts.set(drops.id, WORSE);
    const wins = await running(await stand());
    const warns = await watched(await stand(), STAFF);
    const off = await running(await stand());
    await switchKind(off.kind.key, true);
    verdicts.set(warns.id, WORSE);
    verdicts.set(wins.id, WINS);
    const all = [back, drops, wins, warns, off];
    return { all, kinds: all.map(({ kind }) => kind) };
  }
  async function isDone({ all }: { all: One[] }): Promise<void> {
    const ends = await Promise.all(
      all.map(async (one) => ({
        names: await names(one),
        state: (await one.row()).state,
        inUse: await one.inUse(),
      })),
    );
    expect(ends).toEqual([
      { names: ['applied', 'return_wanted', 'returned'], state: 'ended', inUse: 'old' },
      { names: ['dropped'], state: 'running', inUse: 'old' },
      { names: ['applied'], state: 'watching', inUse: 'new' },
      { names: ['applied', 'worse'], state: 'watching', inUse: 'new' },
      { names: ['off'], state: 'running', inUse: 'old' },
    ]);
    expect(all[0]?.kind.calls.filter(({ what }) => what === 'undo')).toHaveLength(1);
  }

  it('two ticks do each move once', async () => {
    const some = await several();
    await Promise.all([tick(some.kinds), tick(some.kinds)]);
    await isDone(some);
    expect(said()).toEqual([]);
  });

  it.each(['the return', 'a stop by staff'])(
    '%s of another process between the row of the test and the one of its apply: the look is lost',
    async (who) => {
      const kind = await stand();
      const one = await watched(kind);
      const isReturn = who === 'the return';
      if (isReturn) await touch(one, 'b', 'price_floor', true);
      const read = await one.row();
      if (isReturn) await tick(kind, { steps: [returnsStep] });
      else {
        const why = { outcome: 'stopped', code: 'by_staff' } as const;
        await db.transaction((tx) => stopPlatformTest(tx, one.id, why, STAFF));
      }
      const before = await one.all();
      expect(await watchPlatformTest(read, new Date())).toBe('stay');
      expect(await one.all()).toEqual(before);
      expect(before).toMatchObject({ test: { state: 'ended' }, inUse: 'old' });
    },
  );

  it('a watched winner without its record is said, whoever looks', async () => {
    const one = await watched(await stand());
    await touch(one, 'b', 'price_floor', true);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from platform.experiment_applies where test_id = $1::uuid', [one.id]),
    );
    await expect(watchPlatformTest(await one.row(), new Date())).rejects.toThrow('no_apply');
  });

  it.each([1, 2, 3, 4, 5])(
    'killed after transaction %i, the next tick does the rest',
    async (n) => {
      const some = await several();
      // An apply confirms by itself; the test that drops and the one that is off wait for the watch.
      const until = () =>
        Promise.all(
          [some.all[1], some.all[4]].map(async (one) => (await one?.row())?.watchedUntil),
        );
      const before = await until();
      let commits = 0;
      dbFaults.move = async (run, work) => {
        const answer = await run(work);
        commits += 1;
        dbFaults.dead = commits >= n;
        return answer;
      };
      await tick(some.kinds);
      const wasKilled = dbFaults.dead;
      Object.assign(dbFaults, { move: null, dead: false });
      expect([wasKilled, commits]).toEqual([true, n]);
      // It died before the end, so it confirmed nothing.
      expect(await until()).toEqual(before);
      await tick(some.kinds);
      await isDone(some);
    },
  );

  it.each(['a stop', 'an apply'])(
    '%s by staff while a note waits for the row: it is first',
    async (who) => {
      const kind = await stand();
      const one = await running(kind);
      await switchKind(kind.key, true);
      let ticking: Promise<unknown> = Promise.resolve();
      await db.transaction(async (tx) => {
        const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        if (who === 'a stop') {
          await stopPlatformTest(tx, one.id, { outcome: 'stopped', code: 'by_staff' }, STAFF);
        } else {
          const about = { kind: kind.key, subject: one.subject, testId: one.id };
          await applyVersion(tx, { ...about, version: 'b', reason: 'it won' }, STAFF);
        }
        ticking = tick(kind);
        await waitsFor('platform', own?.pid as number);
      });
      await ticking;
      expect(await names(one)).toEqual([who === 'a stop' ? 'stopped' : 'applied']);
      expect(said()).toEqual([]);
    },
  );

  it('the confirmation passes by a row that somebody holds', async () => {
    const kind = await stand();
    const [held, free] = [await running(kind), await running(kind)];
    const before = (await held.row()).watchedUntil;
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.query('select 1 from platform.experiments where id = $1::uuid for update', [
        held.id,
      ]);
      await tick(kind, { now });
    });
    expect((await held.row()).watchedUntil).toBe(before);
    expect((await free.row()).watchedUntil).toBe(confirmedAt(now));
  });
});

describe('who is confirmed', () => {
  it('a test with nothing to do, for 60 minutes and without a new `rev` or an event', async () => {
    const kind = await stand();
    const one = await running(kind);
    const [before, { rev, updatedAt }] = [await one.all(), await one.row()];
    const now = new Date();
    expect(await tick(kind, { now })).toEqual([0, 0, 1]);
    expect(await one.all()).toEqual(before);
    expect(await one.row()).toMatchObject({ rev, updatedAt, watchedUntil: confirmedAt(now) });
    // Staff who looked before the tick go on.
    const shares = { a: 5000, b: 2500, c: 2500 };
    await db.transaction((tx) => setPlatformShares(tx, one.id, shares, STAFF, now, rev));
  });

  it('not one whose return failed, and the others are', async () => {
    const [broken, fine] = [await stand(), await stand()];
    broken.over.undo = () => Promise.reject(new Error('it cannot be put back'));
    const [one, other] = [await watched(broken), await watched(fine)];
    await touch(one, 'b', 'price_floor', true);
    const { watchedUntil } = await one.row();
    const now = new Date(Date.now() + MINUTE);
    await tick([broken, fine], { now });
    expect(await one.row()).toMatchObject({ state: 'watching', watchedUntil });
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
    expect(said()[0]).toContain(`returns failed for the test ${one.id}`);
    broken.over = {};
    await tick(broken);
    expect(await one.row()).toMatchObject({ outcome: 'returned' });
  });

  it('not one that could not be checked against the newest list', async () => {
    const kind = await stand();
    const one = await running(kind);
    const { watchedUntil } = await one.row();
    await saveList(kind.key, { price_floor: 600 });
    kind.facts.set('new', 'throws');
    await tick(kind);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    kind.facts.delete('new');
    const now = new Date();
    await tick(kind, { now });
    expect((await one.row()).watchedUntil).toBe(confirmedAt(now));
  });

  it('not one whose figures cannot be read: it is said once, and holds up no other', async () => {
    const kind = await stand();
    const [one, other] = [await running(kind), await running(kind)];
    const { watchedUntil } = await one.row();
    verdicts.set(one.id, () => Promise.reject(new Error('no figures')));
    const now = new Date();
    expect(await tick(kind, { now })).toEqual([0, 0, 1]);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
    expect(said()).toEqual([expect.stringContaining(`watch failed for the test ${one.id}`)]);
  });

  it('not one whose winner a limit stops now: staff are told, and nothing is applied', async () => {
    const kind = await stand();
    const one = await running(kind);
    verdicts.set(one.id, WINS);
    kind.facts.set('new', { price: 100 });
    const [before, { watchedUntil }] = [await one.all(), await one.row()];
    await tick(kind);
    expect(await one.all()).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    expect(said()).toEqual([expect.stringContaining('(price_floor)')]);
  });

  it('none of a kind whose figures never come, after the first one was waited for', async () => {
    const [silent, fine] = [await stand(), await stand()];
    const ones = [await running(silent), await running(silent)];
    const other = await running(fine);
    const asked: string[] = [];
    for (const { id } of ones) {
      verdicts.set(id, () => {
        asked.push(id);
        return new Promise(() => {});
      });
    }
    const now = new Date();
    await tick([silent, fine], { now });
    expect(asked).toHaveLength(1);
    expect((await other.row()).watchedUntil).toBe(confirmedAt(now));
    for (const one of ones) expect((await one.row()).watchedUntil).not.toBe(confirmedAt(now));
  }, 20_000);

  it('the others of a kind in the next ticks, however many of its tests never answer', async () => {
    const kind = await stand();
    const ones = [];
    for (let i = 0; i < 5; i += 1) ones.push(await watched(kind));
    ones.sort((x, y) => (x.id < y.id ? -1 : 1));
    const [first, second, worse, third, last] = ones as [One, One, One, One, One];
    const never = () => Promise.reject(Object.assign(new Error('no answer'), { code: NO_ANSWER }));
    for (const { id } of [first, second]) verdicts.set(id, never);
    verdicts.set(worse.id, WORSE);
    const cursorPrefix = `tab3s12_${newId().slice(-12)}`;
    const ticks = [0, 1, 2].map((i) => new Date(Date.now() + i * 30_000));
    try {
      for (const now of ticks) {
        await watchStep.run({ now, cursorPrefix, kinds: [kind.key], left: () => PLENTY });
      }
    } finally {
      await withConn('migrator', 'platform', (c) =>
        c.query('delete from platform.job_cursors where name like $1', [`${cursorPrefix}.%`]),
      );
    }
    // The first tick waits for the first test, the second for the second, and the third begins behind it.
    expect(await worse.row()).toMatchObject({ state: 'ended', outcomeCode: 'worse:0' });
    expect(await worse.inUse()).toBe('old');
    const until = confirmedAt(ticks[2] as Date);
    for (const one of [third, last]) expect((await one.row()).watchedUntil).toBe(until);
    for (const one of [first, second]) expect((await one.row()).watchedUntil).not.toBe(until);
  }, 20_000);

  it('not one of a kind that this process does not know, also when its return is wanted', async () => {
    const kind = await stand();
    const [one, back] = [await running(kind), await watched(kind)];
    await touch(back, 'b', 'price_floor', true);
    verdicts.set(one.id, WORSE);
    removeTestKindForTests(kind.key);
    const before = [await one.all(), await back.all()];
    const { watchedUntil } = await one.row();
    expect(await tick(kind)).toEqual([0, 0, 0]);
    expect([await one.all(), await back.all()]).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
    expect(said()).toEqual([
      `experiments tick: returns failed for the kind ${kind.key} (unknown_kind)`,
      `experiments tick: watch failed for the kind ${kind.key} (unknown_kind)`,
    ]);
    await expect(watchPlatformTest(await one.row(), new Date())).rejects.toThrow('unknown_kind');
  });

  it('never one that its kind watches itself, and it is not moved', async () => {
    const kind = await stand();
    const one = await running(kind, { watchedBy: 'kind' });
    const back = await running(kind, {
      ...{ watchedBy: 'kind', state: 'watching', winner: 'b', watchFrom: ago(20 * DAY) },
      returnWanted: 'price_floor',
    });
    verdicts.set(one.id, WORSE);
    const before = [await one.all(), await back.all()];
    const { watchedUntil } = await one.row();
    expect(await tick(kind)).toEqual([0, 0, 0]);
    expect([await one.all(), await back.all()]).toEqual(before);
    expect((await one.row()).watchedUntil).toBe(watchedUntil);
  });

  it('none of the platform in a run for some tenants that names no kind', async () => {
    const ctx = { now: new Date(), left: () => PLENTY, cursorPrefix: 'tab3s09a' };
    seen.statements.length = 0;
    for (const step of [returnsStep, watchStep]) {
      expect(await step.run({ ...ctx, tenantIds: [newId()] })).toEqual({ units: 0 });
    }
    expect(seen.statements).toEqual([]);
  });
});

it('after 61 minutes of silence everybody has the old version, until the next tick', async () => {
  const kind = await stand();
  const start = Date.now();
  const one = await watched(kind, AI, new Date(start));
  let clock = start;
  const undo = policySeamForTests({ clock: () => clock });
  const given = async (minutes: number) => {
    clock = start + minutes * MINUTE;
    forgetOpenTests();
    const ask = { kind: kind.key, subject: one.subject, unit: null, act: 'use' };
    const { version, why } = await armFor(ask);
    return [version, why === 'paused'];
  };
  try {
    await tick(kind, { now: new Date(start) });
    expect(await given(59)).toEqual(['b', false]);
    expect(await given(61)).toEqual(['a', true]);
    await tick(kind, { now: new Date(clock) });
    expect(await given(61.5)).toEqual(['b', false]);
    expect(await one.inUse()).toBe('new');
  } finally {
    undo();
  }
});

describe('the stored figures', () => {
  beforeAll(() => undoVerdicts());
  afterAll(sayVerdicts);

  /** The kind hands in all its totals, as they are now. */
  const handIn = (conn: SqlRunner, one: One, seq: number, rows: readonly Handed[]) =>
    putPlatformTotals(conn, { testId: one.id, source: 'kind', seq, rows });
  const hand = (one: One, seq: number, rows: readonly Handed[]) =>
    db.transaction((tx) => handIn(tx, one, seq, rows));
  /** Rows that no kind can hand in, past the check of `putPlatformTotals`. */
  const plant = (one: One, rows: readonly Handed[]) =>
    withConn('migrator', 'platform', async (c) => {
      for (const { goal, stage, version, n, sum, squares, hits } of rows) {
        await c.query(
          `insert into platform.experiment_totals
             (test_id, goal, stage, version, source, n, sum, squares, hits)
           values ($1::uuid, $2, $3, $4, 'planted', $5, $6, $7, $8)`,
          [one.id, goal, stage, version, n, sum, squares, hits],
        );
      }
    });
  const kept = async (one: One) =>
    (await one.events()).filter(({ event }) => event === 'verdict').map(({ detail }) => detail);

  it('find a winner, which the AI puts into use, and send it back when it gets worse', async () => {
    const kind = await stand();
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.inUse()).toBe('new');
    // What was decided on is kept, before the move.
    expect(await names(one)).toEqual(['verdict', 'applied']);
    expect(await kept(one)).toMatchObject([{ state: 'winner', winner: 'b', leadsDiffer: false }]);

    // From here on only what came since then counts, and that is nothing yet.
    const confirmed = new Date();
    await tick(kind, { now: confirmed });
    expect(await one.row()).toMatchObject({
      state: 'watching',
      watchedUntil: confirmedAt(confirmed),
    });
    await hand(one, 2, [...B_WINS, ...B_WORSE_SINCE]);
    await tick(kind);
    expect(await one.row()).toMatchObject({
      ...{ state: 'ended', outcome: 'returned', outcomeCode: 'worse:0' },
    });
    expect(await one.inUse()).toBe('old');
    expect(said()).toEqual([]);
  });

  it('find a winner, which waits in the mode that leaves it to staff', async () => {
    const kind = await stand();
    await mode(kind.key, 'staff_first');
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    await tick(kind);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'waits', winner: 'b' });
    expect(await one.inUse()).toBe('old');
    expect(await names(one)).toEqual(['verdict', 'waits']);
  });

  it('drop a version by a guard, and the others go on', async () => {
    const kind = await stand();
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_ANNOYS);
    await tick(kind);
    const after = await one.row();
    expect(after.versions.map((v) => v.dropCode)).toEqual([null, 'worse:1', null]);
    expect(after.stages.at(-1)?.shares).toEqual({ a: 7000, b: 0, c: 3000 });
    const now = new Date();
    await tick(kind, { now });
    expect(await one.row()).toMatchObject({ state: 'running', watchedUntil: confirmedAt(now) });
  });

  it('decide as they are now: a verdict that was kept before changes nothing', async () => {
    const kind = await stand();
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    await keepVerdict(one.id, new Date());
    expect(await kept(one)).toMatchObject([{ state: 'winner', winner: 'b' }]);
    await hand(one, 2, NOBODY_WINS);
    const { rev } = await one.row();
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'running', rev });
    expect(await one.inUse()).toBe('old');

    // In use, the same: a worse figure that is no longer so sends nothing back.
    await hand(one, 3, B_WINS);
    await tick(kind);
    await hand(one, 4, [...B_WINS, ...B_WORSE_SINCE]);
    await keepVerdict(one.id, new Date());
    expect((await kept(one)).at(-1)).toMatchObject({ drop: [{ key: 'b', goal: 0 }] });
    await hand(one, 5, B_WINS);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'watching', winner: 'b' });
    expect(await one.inUse()).toBe('new');
  });

  it('that change between the look and the apply put nothing into use', async () => {
    const kind = await stand();
    const one = await running(kind, fiveDays());
    await hand(one, 1, B_WINS);
    let moves = 0;
    dbFaults.move = async (run, work) => {
      moves += 1;
      // The first one keeps the verdict, the second is the apply.
      if (moves === 2) {
        await withConn('migrator', 'platform', async (c) => {
          await c.query('begin');
          await handIn(c, one, 2, NOBODY_WINS);
          await c.query('commit');
        });
      }
      return run(work);
    };
    await tick(kind);
    expect(moves).toBe(2);
    expect(await one.row()).toMatchObject({ state: 'running', winner: null, rev: 2 });
    expect(await one.inUse()).toBe('old');
    expect(said()).toEqual([]);
  });

  it.each<[string, Partial<TestRow>, readonly Handed[]]>([
    ['is missing', {}, []],
    ['lacks a version', {}, B_WINS.filter(({ version }) => version !== 'a')],
    ['is half handed in', HALF_HANDED_IN.test, HALF_HANDED_IN.rows],
  ])('decide nothing while the report %s', async (_, over, rows) => {
    const kind = await stand();
    const one = await running(kind, fiveDays(over));
    await plant(one, rows);
    const now = new Date();
    await tick(kind, { now });
    expect(await one.row()).toMatchObject({
      ...{ state: 'running', rev: 2, watchedUntil: confirmedAt(now) },
    });
    const input = { kind: kind.key, subject: one.subject, testId: one.id, reason: 'it won' };
    const apply = db.transaction((tx) => applyVersion(tx, { ...input, version: 'b' }, AI));
    await expect(apply).rejects.toMatchObject({ code: 'no_winner' });
    expect(await one.inUse()).toBe('old');
  });

  it('never name a version that was dropped since, however far it is ahead', async () => {
    const kind = await stand();
    const { versions } = await (await running(kind)).row();
    const at = new Date().toISOString();
    const dropped = versions.map((v) =>
      v.key === 'b' ? { ...v, droppedAt: at, dropCode: 'price_floor' } : v,
    );
    const one = await running(kind, fiveDays({ versions: dropped }));
    await hand(one, 1, B_WINS);
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'running', rev: 2 });
    expect(await one.inUse()).toBe('old');
  });

  it('that the rules refuse move nothing, before and after an apply, and nobody confirms', async () => {
    const kind = await stand();
    const bad = await running(kind, fiveDays());
    await hand(bad, 1, []);
    await plant(bad, [chose('a', 200, 40), IMPOSSIBLE(1)]);
    const won = await running(kind, fiveDays());
    await hand(won, 1, B_WINS);
    await tick(kind);
    expect(await won.row()).toMatchObject({ state: 'watching', winner: 'b' });
    await plant(won, [chose('a', 200, 100, 2), IMPOSSIBLE(2)]);
    const before = [await bad.row(), await won.row()];
    vi.mocked(console.error).mockClear();
    await tick(kind);
    // The confirmation too is as it was: after 60 minutes everybody gets the old version.
    expect([await bad.row(), await won.row()]).toEqual(before);
    expect([await bad.inUse(), await won.inUse()]).toEqual(['old', 'new']);
    expect(said()).toHaveLength(2);
    const input = { kind: kind.key, subject: bad.subject, testId: bad.id, reason: 'it won' };
    const apply = db.transaction((tx) => applyVersion(tx, { ...input, version: 'b' }, AI));
    await expect(apply).rejects.toMatchObject({ code: 'invalid' });
  });

  it('put no winner into use whose split broke since the last verdict, and tell why it ended', async () => {
    const kind = await stand();
    const shares = { a: 5000, b: 5000, c: 0 };
    const stages = [{ no: 1, from: ago(5 * DAY), shares }];
    const one = await running(kind, fiveDays({ stages }));
    await hand(one, 1, B_WINS.slice(0, 2));
    // 240 to 160 of 400 that half of all should get: no tick has counted them yet.
    await plantUnits(one.id, crowd('aaabb', 80, { from: new Date(Date.now() - DAY) }));
    expect(await reportOf(one.id)).toMatchObject({ verdict: 'winner', winner: 'b' });
    const input = { kind: kind.key, subject: one.subject, testId: one.id, reason: 'it won' };
    const apply = db.transaction((tx) => applyVersion(tx, { ...input, version: 'b' }, AI));
    await expect(apply).rejects.toMatchObject({ code: 'no_winner' });
    await tick(kind);
    expect(await one.row()).toMatchObject({ state: 'ended', outcome: 'broken' });
    expect(await one.inUse()).toBe('old');
    expect(await names(one)).toEqual(['split_counts', 'split_counts', 'verdict', 'stopped']);
    expect(await reportOf(one.id)).toMatchObject({ outcome: 'broken', verdict: 'broken' });
  });

  it('are counted for the split once: the first look keeps what it counted, though nothing moves', async () => {
    const kind = await stand();
    const shares = { a: 5000, b: 5000, c: 0 };
    const stages = [{ no: 1, from: ago(5 * DAY), shares }];
    const one = await running(kind, fiveDays({ stages }));
    await hand(one, 1, NOBODY_WINS);
    await plantUnits(one.id, crowd('ab', 200, { from: new Date(Date.now() - DAY) }));
    const counting = () => seen.statements.filter((text) => text.includes('width_bucket')).length;
    seen.statements.length = 0;
    const now = new Date();
    await tick(kind, { now });
    expect(await one.row()).toMatchObject({
      ...{ state: 'running', rev: 2, watchedUntil: confirmedAt(now) },
    });
    const first = await one.events();
    expect(first.map(({ event }) => event)).toEqual(['split_counts', 'split_counts', 'verdict']);
    // Outside the transaction that keeps them nobody counts, and the next look finds them.
    expect(counting()).toBe(0);
    await tick(kind);
    expect(await one.events()).toEqual(first);
    expect(counting()).toBe(0);
  });

  it('are read over the connection of the apply: eight at once with a pool of four all end', async () => {
    const kind = await stand();
    const eight = await Promise.all(Array.from({ length: 8 }, () => running(kind, fiveDays())));
    for (const one of eight) await hand(one, 1, B_WINS);
    const input = (one: One) => ({ kind: kind.key, subject: one.subject, testId: one.id });
    await Promise.all(
      eight.map((one) =>
        db.transaction((tx) =>
          applyVersion(tx, { ...input(one), version: 'b', reason: 'it won' }, AI),
        ),
      ),
    );
    for (const one of eight) expect(await one.inUse()).toBe('new');
  });
});

describe('200 open tests', () => {
  /** `n` more tests like `one`, each about a subject of its own. */
  const copies = (one: One, n: number) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.experiments
         select r.* from platform.experiments e
          cross join generate_series(1, $2::int) i
          cross join lateral jsonb_populate_record(null::platform.experiments,
            to_jsonb(e) || jsonb_build_object('id', gen_random_uuid(), 'subject',
              i || ':' || gen_random_uuid())) r
          where e.id = $1::uuid
         returning id::text as id`,
        [one.id, n],
      ),
    ).then((rows) => void tests.push(...rows.map(({ id }) => String(id))));
  const confirmed = async (kind: Stand, now: Date) => {
    const [row] = await db.query<{ n: number }>(
      `select count(*)::int as n from platform.experiments
        where kind = $1 and watched_until = $2::timestamptz`,
      [kind.key, confirmedAt(now)],
    );
    return row?.n;
  };

  it('with nothing to do cost as many statements as 2', async () => {
    const kind = await stand();
    const one = await running(kind);
    await copies(one, 1);
    const cost = async () => {
      seen.statements.length = 0;
      seen.transactions = 0;
      dbFaults.asked = [];
      const now = new Date();
      const [, , units] = await tick(kind, { now });
      const asked = dbFaults.asked.length;
      dbFaults.asked = null;
      expect(await confirmed(kind, now)).toBe(units);
      return { units, all: seen.statements.length - 1, moves: seen.transactions, asked };
    };
    const two = await cost();
    expect(two).toMatchObject({ units: 2, moves: 0 });
    // The two other steps ask once each; the watch reads tests, applies, events and touches, and confirms.
    expect(two.all).toBe(7);
    await copies(one, 198);
    expect(await cost()).toEqual({ ...two, units: 200 });
  });

  it('a budget that ends after 50 confirms those, and the next tick goes on with the others', async () => {
    const kind = await stand();
    await copies(await running(kind), 199);
    let asked = 0;
    const left = () => {
      asked += 1;
      return asked <= 50 ? PLENTY : FLEET_STOP_MARGIN_MS - 1;
    };
    const first = new Date();
    const ctx = { cursorPrefix: 'tab3s09a', kinds: [kind.key] };
    const some = await watchStep.run({ ...ctx, now: first, left });
    expect(some).toEqual({ units: 50, stopped: 'budget' });
    expect(await confirmed(kind, first)).toBe(50);
    asked = -100;
    const second = new Date(first.getTime() + 1);
    expect(await watchStep.run({ ...ctx, now: second, left })).toMatchObject({ units: 150 });
    expect([await confirmed(kind, first), await confirmed(kind, second)]).toEqual([50, 150]);
  });

  describe('in a tick that other steps filled', () => {
    const LOOK_MS = 10;
    let ms = 0;
    let prefix = '';
    beforeEach(() => {
      ms = 0;
      prefix = `tab3s09a_${newId().slice(-12)}`;
    });
    afterAll(() =>
      withConn('migrator', 'platform', (c) =>
        c.query(`delete from platform.job_cursors where name like 'tab3s09a%'`),
      ),
    );
    /** The watch alone, after steps that took all the time that work which can wait has. */
    const fullTick = (of: readonly Stand[], now: Date) => {
      const from = ms;
      const ctx = {
        ...{ now, cursorPrefix: prefix, kinds: of.map(({ key }) => key) },
        left: () => 20_000 - (ms - from),
      };
      leftOf(ctx);
      ms += TICK_MS;
      return watchStep.run(ctx);
    };
    const later = (tick: number) => new Date(Date.now() + tick * 30_000);
    /** `n` tests, in the order of their ids; a look at one takes `LOOK_MS` and then does `then`. */
    const planted = async (
      kind: Stand,
      n: number,
      then: (i: number) => Promise<Verdict> = async () => QUIET,
    ) => {
      const all: One[] = [];
      for (let i = 0; i < n; i += 1) all.push(await running(kind));
      all.sort((x, y) => (x.id < y.id ? -1 : 1));
      for (const [i, { id }] of all.entries()) {
        verdicts.set(id, () => {
          ms += LOOK_MS;
          return then(i);
        });
      }
      return all;
    };
    const untilOf = (all: readonly One[]) =>
      Promise.all(all.map(async (one) => (await one.row()).watchedUntil));

    it('it has its share, confirms whom it looked at alone, and goes on behind them', async () => {
      const kind = await stand();
      const all = await planted(kind, 50);
      const old = await untilOf(all);
      const at = [later(0), later(1), later(2)] as const;
      expect(await fullTick([kind], at[0])).toEqual({ units: 20, stopped: 'budget' });
      // Nobody looked at the others, so nobody says so.
      const first = all.map((_, i) => (i < 20 ? confirmedAt(at[0]) : old[i]));
      expect(await untilOf(all)).toEqual(first);
      expect(await fullTick([kind], at[1])).toEqual({ units: 20, stopped: 'budget' });
      expect(await fullTick([kind], at[2])).toEqual({ units: 20, stopped: 'budget' });
      const last = all.map((_, i) => confirmedAt(at[i < 10 || i >= 40 ? 2 : i < 20 ? 0 : 1]));
      expect(await untilOf(all)).toEqual(last);
    }, 30_000);

    it('tests that fail in every tick keep no other from its confirmation', async () => {
      const kind = await stand();
      const fails = async (i: number) => {
        if (i < 25) throw new Error('no figures');
        return QUIET;
      };
      const all = await planted(kind, 35, fails);
      const old = await untilOf(all);
      expect(await fullTick([kind], later(0))).toEqual({ units: 0, stopped: 'budget' });
      const second = later(1);
      expect(await fullTick([kind], second)).toEqual({ units: 10, stopped: 'budget' });
      expect(await untilOf(all)).toEqual(
        all.map((_, i) => (i < 25 ? old[i] : confirmedAt(second))),
      );
    }, 30_000);

    it('a kind that never answers takes its wait, and not the share of the others', async () => {
      const [silent, fine] = [await stand(), await stand()];
      const never = async () => {
        ms += 5_000;
        throw Object.assign(new Error('no answer'), { code: NO_ANSWER });
      };
      const dead = await planted(silent, 3, never);
      const alive = await planted(fine, 25);
      const old = await untilOf(dead);
      const now = later(0);
      expect(await fullTick([silent, fine], now)).toEqual({ units: 20, stopped: 'budget' });
      expect(await untilOf(dead)).toEqual(old);
      expect((await untilOf(alive)).filter((until) => until === confirmedAt(now))).toHaveLength(20);
    }, 30_000);

    it('looks at each of 200 tests within 10 ticks, round after round, when a look takes longer', async () => {
      const kind = await stand();
      const one = await running(kind);
      await copies(one, 199);
      const ids = (
        await db.query<{ id: string }>(
          'select id::text as id from platform.experiments where kind = $1 order by id',
          [kind.key],
        )
      ).map(({ id }) => id);
      expect(ids).toHaveLength(200);
      let tickNo = 0;
      const lastLook = new Map(ids.map((id) => [id, -1]));
      let gap = 0;
      for (const id of ids) {
        verdicts.set(id, async () => {
          // Longer than the 10 ms at which the least share alone would hold a round.
          ms += 14;
          gap = Math.max(gap, tickNo - (lastLook.get(id) ?? 0));
          lastLook.set(id, tickNo);
          return QUIET;
        });
      }
      const from = ms;
      for (; tickNo < 30; tickNo += 1) {
        const before = ms;
        expect(await fullTick([kind], later(tickNo))).toMatchObject({ stopped: 'budget' });
        // The part of a tick has an end of its own.
        expect(ms - before).toBeLessThanOrEqual(PART_UNTIL_MS + 14);
        if (tickNo === 9) expect([...lastLook.values()]).not.toContain(-1);
      }
      expect(ms).toBeGreaterThan(from);
      expect(gap).toBeLessThanOrEqual(10);
      expect(tickNo - Math.min(...lastLook.values())).toBeLessThanOrEqual(10);
    }, 60_000);

    it('looks that take very long end with the limit of the part', async () => {
      const kind = await stand();
      const all = await planted(kind, 30, async () => {
        ms += 140;
        return QUIET;
      });
      const old = await untilOf(all);
      const now = later(0);
      // 150 ms each; the part of a tick is four, and its time ends in the third.
      expect(await fullTick([kind], now)).toEqual({ units: 3, stopped: 'budget' });
      expect(await untilOf(all)).toEqual(all.map((_, i) => (i < 3 ? confirmedAt(now) : old[i])));
    }, 30_000);

    it('a slow piece before it takes nothing from the returns nor from its share', async () => {
      const kind = await stand();
      const back = await watched(kind);
      const all = await planted(kind, 50);
      await touch(back, 'b', 'price_floor', true);
      const from = ms;
      const ctx = {
        ...{ now: later(0), cursorPrefix: prefix, kinds: [kind.key] },
        left: () => 20_000 - (ms - from),
      };
      leftOf(ctx);
      expect(await returnsStep.run(ctx)).toEqual({ units: 1 });
      expect(await back.inUse()).toBe('old');
      expect(ms).toBe(from);
      // A commit that waited for the disk, in a step between the two.
      ms += 3_000;
      expect(await watchStep.run(ctx)).toEqual({ units: 20, stopped: 'budget' });
      const until = await untilOf(all);
      expect(until.filter((at) => at === confirmedAt(ctx.now))).toHaveLength(20);
    }, 30_000);

    it('its confirmation and its position wait for no disk', async () => {
      const kind = await stand();
      await planted(kind, 25);
      seen.statements.length = 0;
      expect(await fullTick([kind], later(0))).toEqual({ units: 20, stopped: 'budget' });
      const writes = seen.statements.filter((text) =>
        /\b(insert into|update) platform\./.test(text),
      );
      expect(writes).toHaveLength(2);
      for (const text of writes) expect(text).toContain(UNFLUSHED);
    }, 30_000);
  });

  it('a budget that ends between two returns leaves the second to the next tick', async () => {
    const kind = await stand();
    const two = [await watched(kind), await watched(kind)];
    for (const one of two) await touch(one, 'b', 'price_floor', true);
    let asked = 0;
    const left = () => (++asked <= 1 ? PLENTY : FLEET_STOP_MARGIN_MS - 1);
    const ctx = { now: new Date(), cursorPrefix: 'tab3s09a', kinds: [kind.key] };
    expect(await returnsStep.run({ ...ctx, left })).toEqual({ units: 1, stopped: 'budget' });
    expect(await returnsStep.run({ ...ctx, left: () => PLENTY })).toEqual({ units: 1 });
    for (const one of two) expect(await one.inUse()).toBe('old');
  });
});
