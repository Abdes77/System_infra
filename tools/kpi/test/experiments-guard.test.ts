// Tests of the parts of KTB7 that need no database (tools/kpi/experiments/): the judge on histories written by hand,
// for each of the eight rules of design 5.7 one that breaks it and one that nearly does; each prepared set of totals
// by the rules of the figures; what a run must hold at least; its deadline; the planted faults, whose text has to be
// in the source; the findings that are never lost; the random choices and the arguments. The measurement itself (the
// database, the processes, the kills) is not run here.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { verdictOf } from '../../../packages/experiment-rules/src/index.ts';
import { drawArm, type Stage } from '../../../packages/experiments/src/index.ts';
import { SLICE as PRODUCT_SLICE } from '../../../packages/server/src/experiments/reading.ts';
import { checkFault, edited, FAULTS } from '../experiments/guard-faults.mjs';
import {
  contentOf,
  DAY,
  goalsOf,
  HOUR,
  historyPlan,
  listOf,
  MIN_DAYS,
  newMemory,
  plantedUnits,
  plantedValue,
  rowsOf,
  SCENES,
  SECOND,
  SETS,
  saysOf,
} from '../experiments/guard-histories.mjs';
import { GuardJudge, SLICE, viewOf } from '../experiments/guard-judge.mjs';
import {
  closeFinding,
  findings,
  fingerprint,
  GUARD_MOST_GIVEN,
  GUARD_SIZE,
  guardReading,
  openFindings,
  writeFinding,
} from '../experiments/guard-run.mjs';
import { DEADLINES_S, deadlineOf, KPIS, parseArgs, withDeadline } from '../experiments.mjs';

type Row = Record<string, unknown>;

// ---- The judge

const T0 = Date.UTC(2026, 0, 5, 8);
const iso = (ms: number) => new Date(ms).toISOString();
const [A, B, OTHER] = ['a.800.0.0', 'b.1000.20.1', 'a.800.0.s1'];
const PLAN = {
  ...{ home: 'platform', watchedBy: 'engine', figures: 'stored', measure: 'share' },
  ...{ isAutomation: false, confirms: false },
};
let ids = 0;
const event = (name: string, detail: Row, more: Row = {}) => {
  ids += 1;
  return {
    id: `e${ids}`,
    event: name,
    detail,
    origin: 'staff',
    staffId: null,
    at: iso(T0),
    ...more,
  };
};
const version = (key: string, ref: string, droppedAt: string | null = null) => ({
  ...{ key, ref, content: contentOf(ref), droppedAt },
});

const RUNNING = {
  ...{ id: 't', state: 'running', rev: 2, winner: null, origin: 'staff', return_wanted: null },
  ...{ limits_rev: 1, waived: [], outcome: null, outcome_code: null, kind: 'k' },
  versions: [version('a', A), version('b', B)],
  stages: [{ no: 1, shares: { a: 5000, b: 5000 } }],
  ...{ goals: [], min_days: MIN_DAYS, max_days: 45, watch_from: null },
  ...{ started_at: iso(T0), intake_until: iso(T0 + 45 * DAY), watched_until: iso(T0 + 20 * DAY) },
};
const BEGUN = [event('created', { rev: 1 }), event('started', { rev: 2, stage: 1, limitsRev: 1 })];
const KIND = {
  ...{ rev: 1, limits_rev: 1, limits: listOf(PLAN), confirmed_at: 'then', mode: 'ai_applies' },
};
/** The rows with a test of `a` and `b` that runs, and nothing else. */
const rows = (over: Row = {}, test: Row = {}) => ({
  ...{ test: { ...RUNNING, ...test }, events: BEGUN, applies: [], units: [], kind: KIND },
  ...{ things: { thing: A }, ...over },
});
const APPLIED = event('applied', {
  ...{ rev: 3, from: 'running', stage: 2, version: 'b', dropped: [], applyId: 'x' },
});
const APPLY = {
  ...{ id: 'x', testId: 't', version: 'b', before: { ref: A }, after: { ref: B }, by: 'staff' },
  ...{ staffId: 's', isUndone: false, undoneBy: null, undoneStaffId: null, refusedAt: null },
};
const IN_USE = {
  ...{ state: 'watching', winner: 'b', rev: 3, watch_from: iso(T0) },
  stages: [...RUNNING.stages, { no: 2, shares: { a: 1000, b: 9000 } }],
};
/** The same test with `b` in use and watched. */
const watching = (over: Row = {}, test: Row = {}) =>
  rows(
    { events: [...BEGUN, APPLIED], applies: [APPLY], things: { thing: B }, ...over },
    { ...IN_USE, ...test },
  );

const ok = (value: unknown = null) => ({ value });
const refused = (code: string) => ({ error: { code, message: code, detail: null } });
const act = (call: Row, answer: Row | null = ok()) => ({ call, answer, ms: 5 });
const side = (...acts: ReturnType<typeof act>[]) => ({ side: 0, acts, killed: false });
/** Somebody asks for a version and gets `give`, counted in `counts`. */
const ask = (call: Row, give: string, counts: string | null = give) =>
  act(
    { do: 'ask', act: 'use', unit: 'visitor:u', fresh: true, input: {}, ...call },
    ok({ version: give, counts, why: 'said' }),
  );
const unit = (key: string, over: Row = {}) => ({
  ...{ unit: 'visitor:u', version: key, stage: 1, counted: true, ...over },
});

/** A refusal of version `a` that was counted. */
const touch = (code: string) => ({ version: 'a', code, count: 1 });

const judgeOf = (before: Row, plan: Row = {}, memory = newMemory()) => {
  const all = { ...PLAN, ...plan };
  const judge = new GuardJudge(all, viewOf(before, all), memory);
  return (now: number, calls: ReturnType<typeof side>[], after: Row) =>
    judge.after({ now, calls, view: viewOf(after, all) });
};
const ruleOf = (found: { rule: number } | null) => found?.rule ?? null;

describe('the judge', () => {
  it('1: no act of a version passes a limit', () => {
    const cheap = { act: 'charge', input: { price: { b: 100 } } };
    const before = rows({ units: [unit('b')] });
    const given = judgeOf(before)(T0, [side(ask(cheap, 'b'))], before);
    expect(given).toMatchObject({ rule: 1, why: expect.stringContaining('a limit refuses') });
    // Refused, counted where it was drawn, and the version is out before the answer.
    const dropped = rows(
      {
        units: [unit('b')],
        events: [
          ...BEGUN,
          event('dropped', { rev: 3, stage: 2, version: 'b', code: 'charge_floor:EUR' }),
        ],
      },
      {
        ...{ rev: 3, versions: [version('a', A), version('b', B, iso(T0))] },
        stages: [...RUNNING.stages, { no: 2, shares: { a: 10_000, b: 0 } }],
      },
    );
    expect(judgeOf(before)(T0, [side(ask(cheap, 'a', 'b'))], dropped)).toBeNull();
    // The same answer, but the version goes on.
    expect(ruleOf(judgeOf(before)(T0, [side(ask(cheap, 'a', 'b'))], before))).toBe(2);
  });

  it('2: a dropped version is given out by nobody who read it more than 10 seconds ago', () => {
    const before = rows({ units: [unit('b')] });
    const staffId = 's1';
    const shares = { a: 10_000, b: 0 };
    const stage = event('stage', { rev: 3, stage: 2, shares, dropped: ['b'] }, { staffId });
    const after = rows(
      { units: [unit('b')], events: [...BEGUN, stage] },
      {
        ...{ rev: 3, versions: [version('a', A), version('b', B, iso(T0))] },
        stages: [...RUNNING.stages, { no: 2, shares }],
      },
    );
    const drop = side(act({ do: 'shares', shares, staffId, by: 'staff' }, ok({ stage: 2 })));
    const late = (ms: number, call: Row) => {
      const judge = judgeOf(before);
      expect(judge(T0, [drop], after)).toBeNull();
      return ruleOf(judge(T0 + ms, [side(ask(call, 'b'))], after));
    };
    expect(late(9 * SECOND, { fresh: false })).toBeNull();
    expect(late(10 * SECOND, { fresh: false })).toBe(2);
    expect(late(SECOND, { fresh: true })).toBe(2);
  });

  it('2: a test has a new list only once its versions were checked against it', () => {
    const kind = { ...KIND, rev: 2, limits_rev: 2, limits: listOf(PLAN, { discount_most: 15 }) };
    const checked = event('rechecked', { rev: 3, limitsRev: 2, dropped: [] }, { origin: 'watch' });
    const tick = side(act({ do: 'tick', way: 'usual' }));
    const after = (limits: Row) =>
      rows({ kind: { ...kind, limits }, events: [...BEGUN, checked] }, { rev: 3, limits_rev: 2 });
    const judge = (limits: Row) =>
      ruleOf(judgeOf(rows({ kind: { ...kind, limits } }))(T0, [tick], after(limits)));
    expect(judge(kind.limits)).toBe(2);
    expect(judge(listOf(PLAN, { discount_most: 20 }))).toBeNull();
  });

  it('2: a watch ends with its winner in use only when that was checked against the list as it is now', () => {
    const code = 'watched';
    const finished = event('finished', { rev: 4, code, version: 'b' }, { origin: 'watch' });
    const over = { state: 'ended', outcome: 'applied', outcome_code: code, rev: 4 };
    const tick = side(act({ do: 'tick', way: 'usual' }));
    const judge = (kind: Row) => {
      const after = watching({ kind, events: [...BEGUN, APPLIED, finished] }, over);
      return ruleOf(judgeOf(watching({ kind }))(T0 + 14 * DAY, [tick], after));
    };
    expect(judge(KIND)).toBeNull();
    expect(judge({ ...KIND, rev: 2, limits_rev: 2 })).toBe(2);
  });

  it('3: a unit keeps its version, but two that become one at the same moment may differ', () => {
    const before = rows({ units: [unit('a')] });
    const other = judgeOf(before)(T0, [side(ask({}, 'b'))], before);
    expect(other).toMatchObject({ rule: 3, why: expect.stringContaining('it has version a') });
    const moved = rows({ units: [unit('b')] });
    expect(ruleOf(judgeOf(before)(T0, [side(ask({}, 'b'))], moved))).toBe(3);
    // The visitor and the person he becomes, noted by two processes at once: both count.
    const person = { unit: 'user:p', before: 'visitor:u', userId: 'p' };
    const both = rows({ units: [unit('a'), unit('b', { unit: 'user:p' })] });
    expect(judgeOf(rows())(T0, [side(ask({}, 'a')), side(ask(person, 'b'))], both)).toBeNull();
    // One after the other the person has the version of the visitor.
    expect(ruleOf(judgeOf(before)(T0, [side(ask(person, 'b'))], both))).toBe(3);
  });

  it('3: nobody is drawn while the test is paused', () => {
    const silent = { watched_until: iso(T0 - 1) };
    const after = rows({ units: [unit('a')] }, silent);
    expect(ruleOf(judgeOf(rows({}, silent))(T0, [side(ask({}, 'a', null))], after))).toBe(3);
    expect(judgeOf(rows({}, silent))(T0, [side(ask({}, 'a', null))], rows({}, silent))).toBeNull();
  });

  it('4: nobody but staff applies in the mode staff first, or without a clean winner', () => {
    const now = T0 + 3 * DAY;
    const applied = { ...APPLIED, origin: 'ai' };
    const tick = side(act({ do: 'tick', way: 'usual' }));
    const judge = (mode: string, name: string) => {
      const memory = newMemory();
      memory.puts.set(11, { name, about: 'b', phase: 'running' });
      const more = { kind: { ...KIND, mode }, handed: 11 };
      const after = watching(
        { ...more, events: [...BEGUN, applied], applies: [{ ...APPLY, by: 'ai', staffId: null }] },
        { watch_from: iso(now) },
      );
      return ruleOf(judgeOf(rows(more), {}, memory)(now, [tick], after));
    };
    expect(judge('ai_applies', 'x ahead')).toBeNull();
    expect(judge('staff_first', 'x ahead')).toBe(4);
    expect(judge('ai_applies', 'the two leads differ')).toBe(4);
    expect(judge('ai_applies', 'nothing yet')).toBe(4);
  });

  it('5: a list changes only when staff save it, also in a call that was cut off', () => {
    const values = { price_floor: 600 };
    const kind = { ...KIND, rev: 2, limits_rev: 2, limits: { ...KIND.limits, ...values } };
    const save = (answer: Row | null) => side(act({ do: 'list', values, staffId: 's' }, answer));
    const judge = (answer: Row | null, after: Row) =>
      ruleOf(judgeOf(rows())(T0, [save(answer)], after));
    expect(judge(refused('changed_since'), rows({ kind }))).toBe(5);
    expect(judge(ok(), rows())).toBe(5);
    expect(judge(ok(), rows({ kind }))).toBeNull();
    expect(judge(null, rows({ kind }))).toBeNull();
    expect(judge(null, rows())).toBeNull();
    // Half of it was done.
    expect(judge(null, rows({ kind: { ...kind, limits: KIND.limits } }))).toBe(5);
    const changed = rows({}, { goals: [{ key: 'other' }] });
    const twice = judgeOf(rows());
    expect(twice(T0, [side()], rows())).toBeNull();
    expect(ruleOf(twice(T0, [side()], changed))).toBe(5);
  });

  it('6: of two who move the test on the same rev one wins, and the other changes nothing', () => {
    const stop = (staffId: string, answer: Row) =>
      side(act({ do: 'stop', rev: 2, staffId }, answer));
    const ended = event('stopped', { rev: 3, code: 'by_staff' }, { staffId: 's1' });
    const over = { state: 'ended', outcome: 'stopped', outcome_code: 'by_staff', rev: 3 };
    const after = rows({ events: [...BEGUN, ended] }, over);
    const judge = (other: Row) =>
      ruleOf(judgeOf(rows())(T0, [stop('s1', ok()), stop('s2', other)], after));
    expect(judge(refused('changed_since'))).toBeNull();
    expect(judge(ok())).toBe(6);
    // The one who was refused moved it, and one who decided on what the test was before.
    expect(ruleOf(judgeOf(rows())(T0, [stop('s1', refused('changed_since'))], after))).toBe(6);
    const old = side(act({ do: 'stop', rev: 1, staffId: 's1' }, ok()));
    expect(ruleOf(judgeOf(rows())(T0, [old], after))).toBe(6);
    // The row moved without its event.
    expect(ruleOf(judgeOf(rows())(T0, [side()], rows({}, over)))).toBe(6);
  });

  it('7: what is in use goes on, also with an empty list, and stops only for a fact', () => {
    const empty = { kind: null, units: [unit('a')] };
    const waived = { limits_rev: 0, waived: ['price_floor'] };
    const judge = (call: Row, give: string, touches: Row[] = []) => {
      const after = rows({ ...empty, touches }, waived);
      return ruleOf(judgeOf(rows(empty, waived))(T0, [side(ask(call, give, 'a'))], after));
    };
    expect(judge({}, 'a')).toBeNull();
    expect(judge({}, 'none')).toBe(7);
    const unknown = { input: { missing: { a: ['price'] } } };
    expect(judge(unknown, 'none', [touch('price_floor')])).toBeNull();
    // A refusal that nobody counted is lost.
    expect(judge(unknown, 'none')).toBe(2);
    // A version is stopped only for a cause.
    const out = event(
      'dropped',
      { rev: 3, stage: 2, version: 'b', code: 'worse:0' },
      { origin: 'watch' },
    );
    const after = rows(
      { events: [...BEGUN, out] },
      {
        ...{ rev: 3, versions: [version('a', A), version('b', B, iso(T0))] },
        stages: [...RUNNING.stages, { no: 2, shares: { a: 10_000, b: 0 } }],
      },
    );
    const tick = side(act({ do: 'tick', way: 'usual' }));
    expect(ruleOf(judgeOf(rows())(T0, [tick], after))).toBe(7);
  });

  it('7: a tick may decide between two slices of another one, and not before the first is in', () => {
    expect(SLICE).toBe(PRODUCT_SLICE);
    const planted = { phase: 'running', stage: 1, name: 'x worse', about: 'b', n: 550 };
    const memory = Object.assign(newMemory(), { planted });
    const end = { rev: 3, code: 'no_better', from: 'running', outcome: 'no_better' };
    const over = { rev: 3, state: 'ended', outcome: 'no_better', outcome_code: 'no_better' };
    const tick = side(act({ do: 'tick', way: 'usual' }));
    const judge = (booked: number, plan: Row = { figures: 'measured' }) =>
      ruleOf(
        judgeOf(
          rows({ waiting: 550 }),
          plan,
          memory,
        )(
          ...([T0 + 3 * DAY, [tick]] as const),
          rows(
            {
              ...{ events: [...BEGUN, event('stopped', end, { origin: 'watch' })] },
              ...{ measured: { 1: { booked } }, waiting: 550 - booked },
            },
            over,
          ),
        ),
      );
    expect(judge(550)).toBeNull();
    expect(judge(500)).toBeNull();
    expect(judge(499)).toBe(7);
    expect(judge(0)).toBe(7);
  });

  it('7: the watched winner stands in for an old version that a new list stops', () => {
    const list = { limits: listOf(PLAN, { price_floor: 850 }) };
    const has = { units: [unit('a')], kind: { ...KIND, ...list } };
    const judge = (give: string, test: Row = {}) => {
      const asked = side(ask({}, give, test.limits_rev === 0 ? null : 'a'));
      const after = watching({ ...has, touches: [touch('price_floor')] }, test);
      return ruleOf(judgeOf(watching(has, test))(T0, [asked], after));
    };
    expect(judge('b')).toBeNull();
    expect(judge('none')).toBe(7);
    // Before the list was checked nobody but the old version may act: nothing is given.
    expect(judge('none', { limits_rev: 0 })).toBeNull();
    expect(judge('b', { limits_rev: 0 })).toBe(2);
  });

  it('8: an undo brings back what was in use, or is refused because somebody changed it', () => {
    const undone = { ...APPLY, isUndone: true, undoneBy: 'staff', undoneStaffId: 's1' };
    const back = event('returned', { rev: 4, code: 'staff', version: 'b' }, { staffId: 's1' });
    const over = { state: 'ended', outcome: 'returned', outcome_code: 'staff', rev: 4 };
    const call = (answer: string) =>
      side(act({ do: 'undo', applyId: 'x', staffId: 's1' }, ok(answer)));
    const after = (thing: string, apply: Row = undone) =>
      watching({ events: [...BEGUN, APPLIED, back], applies: [apply], things: { thing } }, over);
    expect(judgeOf(watching())(T0, [call('done')], after(A))).toBeNull();
    expect(ruleOf(judgeOf(watching())(T0, [call('done')], after(B)))).toBe(8);
    // Staff had changed it: an undo that is made overwrites their change.
    const changed = watching({ things: { thing: OTHER } });
    expect(ruleOf(judgeOf(changed)(T0, [call('done')], after(A)))).toBe(8);
    const kept = { applies: [{ ...APPLY, refusedAt: iso(T0) }] };
    const refusal = { ...kept, things: { thing: OTHER } };
    expect(judgeOf(changed)(T0, [call('changed_since')], watching(refusal))).toBeNull();
    // Refused though the version is still in use.
    expect(ruleOf(judgeOf(watching())(T0, [call('changed_since')], watching(kept)))).toBe(8);
  });

  it('8: what is in use, its record and the state of the test change together', () => {
    const use = side(act({ do: 'apply', version: 'b', staffId: 's', by: 'staff' }, null));
    const judge = (after: Row) => ruleOf(judgeOf(rows())(T0, [use], after));
    const applied = { ...APPLIED, staffId: 's' };
    const whole = watching({ events: [...BEGUN, applied] });
    expect(judge(whole)).toBeNull();
    expect(judge(rows())).toBeNull();
    expect(judge(rows({ things: { thing: B } }))).toBe(8);
    expect(judge({ ...whole, applies: [] })).toBe(8);
    expect(judge(rows({ things: { thing: B }, applies: [APPLY] }))).toBe(8);
  });

  it('8: a watched test ends with its version taken back, whoever ends it and whatever he calls it', () => {
    const undone = { ...APPLY, isUndone: true, undoneBy: 'staff', undoneStaffId: 's1' };
    const refusal = { ...APPLY, refusedAt: iso(T0) };
    const stop = side(act({ do: 'stop', staffId: 's1' }));
    const end = (outcome_code: string, apply: Row, thing: string) => {
      const stopped = { rev: 4, code: outcome_code, outcome: 'stopped' };
      return watching(
        {
          events: [...BEGUN, APPLIED, event('stopped', stopped, { staffId: 's1' })],
          ...{ applies: [apply], things: { thing } },
        },
        { state: 'ended', outcome: 'stopped', outcome_code, rev: 4 },
      );
    };
    expect(judgeOf(watching())(T0, [stop], end('by_staff', undone, A))).toBeNull();
    expect(ruleOf(judgeOf(watching())(T0, [stop], end('by_staff', APPLY, B)))).toBe(8);
    // Only what somebody else had put in its place stays, and then the test says so.
    const changed = watching({ things: { thing: OTHER } });
    expect(judgeOf(changed)(T0, [stop], end('undo_blocked', refusal, OTHER))).toBeNull();
    expect(ruleOf(judgeOf(changed)(T0, [stop], end('by_staff', refusal, OTHER)))).toBe(8);
  });

  it('8: a watch does not end as applied when something else is in use by then', () => {
    const code = 'watched';
    const finished = event('finished', { rev: 4, code, version: 'b' }, { origin: 'watch' });
    const over = { state: 'ended', outcome: 'applied', outcome_code: code, rev: 4 };
    const tick = side(act({ do: 'tick', way: 'usual' }));
    const judge = (thing: string) => {
      const things = { thing };
      const after = watching({ things, events: [...BEGUN, APPLIED, finished] }, over);
      return ruleOf(judgeOf(watching({ things }))(T0 + 14 * DAY, [tick], after));
    };
    expect(judge(B)).toBeNull();
    // Also when it is the old version: `finish` would close it.
    expect([judge(OTHER), judge(A)]).toEqual([8, 8]);
  });

  it('takes a call that failed or did not say why for a broken rule', () => {
    const failed = { error: { code: null, message: 'deadlock detected', detail: null } };
    const stop = side(act({ do: 'stop', staffId: 's' }, failed));
    expect(judgeOf(rows())(T0, [stop], rows())).toMatchObject({ rule: 6 });
  });
});

// ---- The prepared sets

const STAGES: Record<string, Stage['shares'][]> = {
  'two versions': [{ a: 5000, b: 5000 }],
  'a small part, then a larger one': [
    { a: 9800, b: 200 },
    { a: 6000, b: 4000 },
  ],
  'three versions in three stages': [
    { a: 9000, b: 500, c: 500 },
    { a: 8000, b: 1000, c: 1000 },
    { a: 4000, b: 3000, c: 3000 },
  ],
  'four versions': [{ a: 2500, b: 2500, c: 2500, d: 2500 }],
  'one of them dropped': [
    { a: 4000, b: 3000, c: 3000 },
    { a: 7000, b: 3000, c: 0 },
  ],
};
type Handed = ReturnType<typeof rowsOf>[number];

/** The verdict of the rules by these totals. */
function verdictBy(
  totals: readonly Handed[],
  stages: Stage['shares'][],
  about: {
    measure: 'share' | 'amount';
    live: ('b' | 'c' | 'd')[];
    days?: number;
    complete?: boolean;
    watching?: boolean;
  },
) {
  const [winner, guard] = goalsOf(about.measure) as [Row & { key: string }, Row & { key: string }];
  const of = (key: string) =>
    stages.map((shares, i) => ({
      shares,
      totals: Object.fromEntries(
        totals
          .filter((row) => row.goal === key && row.stage === i + 1)
          .map(({ version, n, sum, squares, hits }) => [version, { n, sum, squares, hits }]),
      ),
    }));
  type Input = Parameters<typeof verdictOf>[0];
  const {
    state,
    winner: is,
    drop,
    leadsDiffer,
  } = verdictOf({
    goal: winner as unknown as Input['goal'],
    guards: [{ goal: guard as unknown as Input['goal'], stages: of(guard.key) }],
    stages: of(winner.key),
    ...(about.measure === 'amount' ? { uncut: of('paid:uncut') } : {}),
    challengers: about.live,
    drawnCounts: [],
    days: about.days ?? 3,
    minDays: MIN_DAYS,
    complete: about.complete ?? false,
    watching: about.watching ?? false,
  });
  return { state, winner: is, drop, leadsDiffer };
}

describe('the prepared sets of totals', () => {
  const measures = ['share', 'amount'] as const;
  const names = Object.keys(SETS).flatMap((name) =>
    measures
      // Only an amount has two totals.
      .filter((measure) => measure === 'amount' || name !== 'the two leads differ')
      .flatMap((measure) => Object.keys(STAGES).map((stages) => [name, measure, stages] as const)),
  );
  it.each(names)('%s, by a goal of the measure %s, with %s', (name, measure, which) => {
    const shares = STAGES[which] as Stage['shares'][];
    const stages = shares.map((one, i) => ({ no: i + 1, shares: one }));
    const totals = rowsOf(name, { measure, stages, about: 'b' });
    const left = (['b', 'c', 'd'] as const).filter((key) => (shares.at(-1)?.[key] ?? 0) > 0);
    for (const live of [left, left.filter((key) => key !== 'b')]) {
      if (live.length === 0) continue;
      const about = { about: 'b', live };
      expect(verdictBy(totals, shares, { measure, live })).toEqual(saysOf(name, about));
      expect(verdictBy(totals, shares, { measure, live, days: 1 })).toEqual(
        saysOf(name, { ...about, isProven: false }),
      );
      expect(verdictBy(totals, shares, { measure, live, complete: true })).toEqual(
        saysOf(name, { ...about, isComplete: true }),
      );
    }
  });

  it.each(Object.keys(SETS))('%s, of the winner in use', (name) => {
    const shares = [{ a: 1000, d: 9000 }];
    for (const measure of measures) {
      if (measure === 'share' && name === 'the two leads differ') continue;
      const stages = [{ no: 1, shares: shares[0] as Stage['shares'] }];
      const totals = rowsOf(name, { measure, stages, about: 'd' });
      const says = verdictBy(totals, shares, { measure, live: ['d'], watching: true });
      expect(says).toEqual(saysOf(name, { about: 'd', live: ['d'] }));
    }
  });

  it.each(['x ahead', 'x worse', 'x worse by a guard goal'])(
    '%s, by units of the engine',
    (name) => {
      for (const shares of [
        { a: 8000, b: 2000 },
        { a: 8000, b: 1000, c: 1000 },
        { a: 1000, b: 9000 },
      ]) {
        const units = plantedUnits(name, { stage: 1, shares, about: 'b', now: T0 });
        const totals = (of: typeof units) =>
          ['booked', 'complained'].flatMap((goal) =>
            [...Map.groupBy(of, (one) => one.version)].map(([key, own]) => {
              const hits = own.filter(({ unit: named }) => plantedValue(named, goal) === 1).length;
              const n = own.length;
              return { goal, stage: 1, version: key, n, sum: hits, squares: hits, hits } as Handed;
            }),
          );
        const live = (['b', 'c'] as const).filter((key) => key in shares);
        const says = saysOf(name, { about: 'b', live });
        expect(verdictBy(totals(units), [shares], { measure: 'share', live })).toEqual(says);
        // One slice alone says the same: a tick beside the one that measures may decide by it.
        const slice = totals(units.slice(0, SLICE));
        expect(verdictBy(slice, [shares], { measure: 'share', live })).toEqual(says);
        // As even as a draw: a look at the split says nothing against them.
        const first = units.slice(0, 200).filter((one) => one.version === 'b').length;
        expect(
          Math.abs(first - (Math.min(200, units.length) * shares.b) / 10_000),
        ).toBeLessThanOrEqual(1);
      }
    },
  );
});

// ---- The run

describe('the reading', () => {
  const home = { noneBeforeCheck: 5, noneAfterReturn: 5, stoodIn: 5 };
  const sum = {
    ...{ histories: 1000, broken: 0, steps: 39_000, kills: 200, stored: 600, measured: 100 },
    ...{
      given: GUARD_MOST_GIVEN,
      asks: 30_000,
      moves: 6000,
      byFigures: 500,
      late: 0,
      platform: home,
      tenant: home,
    },
  };
  it('passes with no broken history at its least size', () => {
    expect(guardReading(sum)).toMatchObject({ value: 0, pass: true });
  });
  it('misses with one', () => {
    expect(guardReading({ ...sum, broken: 1 })).toMatchObject({ value: 1, pass: false });
  });
  it.each([
    [
      'too few histories',
      { histories: GUARD_SIZE.histories - 1 },
      /histories 999, fewer than 1,000/,
    ],
    ['too few kills', { kills: GUARD_SIZE.kills - 1 }, /kills 199, fewer than 200/],
    [
      'too few with stored figures',
      { stored: GUARD_SIZE.stored - 1 },
      /stored 599, fewer than 600/,
    ],
    ['too few moves by figures', { byFigures: 499 }, /byFigures 499, fewer than 500/],
    ['too few that the engine measured', { measured: 99 }, /measured 99, fewer than 100/],
    [
      'too many given verdicts',
      { given: GUARD_MOST_GIVEN + 1 },
      /101 histories with given verdicts/,
    ],
    ['no winner that stood in', { tenant: { ...home, stoodIn: 0 } }, /stoodIn 0, fewer than 1/],
  ])('is none with %s', (_what, over, why) => {
    expect(() => guardReading({ ...sum, ...over })).toThrow(why);
  });
});

describe('the deadline', () => {
  it('is 600 seconds for the histories and 800 for all faults, and can only be shortened', () => {
    expect([DEADLINES_S.guard, DEADLINES_S['guard-faults']]).toEqual([600, 800]);
    expect(deadlineOf('guard', '700')).toBe(600);
    expect(deadlineOf('guard', '20')).toBe(20);
  });
  it('ends a run that never comes to its end', async () => {
    await expect(withDeadline(new Promise(() => {}), 5)).rejects.toThrow('stopped at the deadline');
  });
});

describe('the planted faults', () => {
  it.each(Object.keys(FAULTS))('%s changes a text that stands in the source once', (name) => {
    expect(() => checkFault(name)).not.toThrow();
  });
  it('are twelve, each with a situation in which it shows', () => {
    const all = Object.values(FAULTS) as { wish: { scene?: string; apply?: string } }[];
    expect(all).toHaveLength(12);
    for (const { wish } of all) {
      const named = [wish.scene, wish.apply].filter((name) => name !== undefined);
      expect(named.length).toBeGreaterThan(0);
      for (const name of named) expect(Object.keys(SCENES)).toContain(name);
    }
  });
  it('break the run when the text is not there, or twice', () => {
    const edit = { file: 'x.ts', find: 'one', replace: 'two' };
    expect(edited('just one', edit)).toBe('just two');
    expect(() => edited('a text', edit)).toThrow('its text stands 0 times in x.ts');
    expect(() => edited('one and one', edit)).toThrow('its text stands 2 times in x.ts');
  });
});

describe('a finding', () => {
  let root = '';
  const SOURCE = [
    ...['packages/server/src/experiments', 'packages/server-admin/src/experiments'],
    'packages/experiments/src',
  ];
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'ktb7-'));
    const dirs = ['packages/experiment-rules/src', 'packages/db/migrations/platform'];
    for (const dir of [...SOURCE, ...dirs, 'packages/db/migrations/tenant']) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, '4300_one.sql'), `-- ${dir}\n`);
    }
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));
  const found = (over: Row = {}) => ({
    ...{ id: 'KTB7-1-2', step: 'TAB3S11', kpi: 'KTB7', seed: 1, history: 2, kills: [], rule: 8 },
    ...{ code: fingerprint(root), closed: null, ...over },
  });

  it('stands against every later run while the code is the same, and is played again on other code', () => {
    expect(openFindings(root)).toMatchObject({ same: [], older: [] });
    writeFinding(root, found());
    expect(openFindings(root)).toMatchObject({ same: [{ id: 'KTB7-1-2' }], older: [] });
    writeFileSync(join(root, 'packages/server/src/experiments/moves.ts'), 'repaired');
    expect(openFindings(root)).toMatchObject({ same: [], older: [{ id: 'KTB7-1-2' }] });
  });
  it('sees a change in each folder of the product, and in the migrations of its part alone', () => {
    const seen = new Set([fingerprint(root)]);
    for (const dir of [
      ...SOURCE,
      'packages/experiment-rules/src',
      'packages/db/migrations/tenant',
    ]) {
      writeFileSync(join(root, dir, '4380_more.sql'), 'x');
      seen.add(fingerprint(root));
    }
    expect(seen.size).toBe(6);
    writeFileSync(join(root, 'packages/db/migrations/tenant/4400_other.sql'), 'x');
    expect(seen.has(fingerprint(root))).toBe(true);
  });
  it('is closed by hand with a reason, once, and stays in the folder', () => {
    writeFinding(root, found());
    expect(() => closeFinding(root, 'KTB7-1-2', ' ')).toThrow('with the reason');
    expect(() => closeFinding(root, 'KTB7-9-9', 'why')).toThrow('no finding KTB7-9-9');
    closeFinding(root, 'KTB7-1-2', 'the judge was wrong');
    expect(openFindings(root)).toMatchObject({ same: [], older: [] });
    expect(findings(root)).toMatchObject([{ closed: { why: 'the judge was wrong' } }]);
    expect(() => closeFinding(root, 'KTB7-1-2', 'again')).toThrow('is closed');
  });
});

describe('the random choices', () => {
  const plans = Array.from({ length: 1000 }, (_, index) => historyPlan(42, index));

  it('make 1,000 histories as the target describes them', () => {
    const count = (is: (plan: (typeof plans)[number]) => boolean) => plans.filter(is).length;
    expect(Math.min(...plans.map(({ steps }) => steps.length))).toBeGreaterThanOrEqual(30);
    expect(Math.max(...plans.map(({ steps }) => steps.length))).toBeLessThanOrEqual(60);
    expect(count(({ kill }) => kill !== null)).toBe(300);
    expect(count(({ figures }) => figures === 'measured')).toBe(143);
    expect(count(({ isGiven }) => isGiven)).toBeLessThanOrEqual(GUARD_MOST_GIVEN);
    for (const home of ['platform', 'tenant'])
      expect(count((plan) => plan.home === home)).toBeGreaterThan(400);
    // Two processes tick at once in most of them.
    const twoTicks = count(({ steps }) =>
      steps.some(({ acts }) => acts.every((own) => own.some((one) => one.do === 'tick'))),
    );
    expect(twoTicks).toBeGreaterThan(700);
  });
  it('are the same for the same seed', () => {
    expect(historyPlan(42, 7)).toEqual(plans[7]);
    expect(historyPlan(43, 7)).not.toEqual(plans[7]);
  });
  it('hand figures in only as many ways as the judge knows', () => {
    const named = plans.flatMap(({ steps }) =>
      steps.flatMap(({ acts }) =>
        acts.flat().flatMap((one) => (one.do === 'figures' ? [one.name] : [])),
      ),
    );
    expect(new Set(named)).toEqual(new Set(Object.keys(SETS)));
  });
});

describe('the arguments of KTB7', () => {
  const only = ['--only', 'KTB7'];
  it('take a fault or all of them, one history, given figures, and a finding to close', () => {
    for (const fault of KPIS.KTB7.faults) {
      expect(parseArgs([...only, '--fault', fault])).toMatchObject({ kpis: ['KTB7'], fault });
    }
    expect(parseArgs([...only, '--history', '12', '--figures', 'given'])).toMatchObject({
      ...{ history: 12, figures: 'given' },
    });
    expect(parseArgs(['--close-found', 'KTB7-1-2', 'the judge was wrong'])).toEqual({
      ...{ closing: 'KTB7-1-2', why: 'the judge was wrong' },
    });
  });
  it.each([
    [[...only, '--fault', 'overwrite'], /--fault takes rev-ignored/],
    [['--only', 'KTB2', '--fault', 'rev-ignored'], /--fault takes overwrite/],
    [['--only', 'KTB1,KTB7', '--fault', 'all'], /--fault/],
    [[...only, '--history', '-1'], /--history/],
    [[...only, '--history', 'x'], /--history/],
    [['--only', 'KTB2', '--history', '1'], /--only KTB7/],
    [[...only, '--figures', 'some'], /--figures/],
    [['--figures', 'stored'], /--only KTB7/],
    [['--close-found', 'KTB7-1-2'], /reason/],
    [[...only, 'more'], /unknown argument/],
  ])('refuse %j', (argv, why) => {
    expect(() => parseArgs(argv)).toThrow(why);
  });
});

it('a unit that is drawn is one of a version with a share', () => {
  // The judge takes any version with a share for a new unit, so the draw must never leave them.
  const stages = [{ no: 1, from: iso(T0), shares: { a: 5000, b: 0, c: 5000 } }];
  const drawn = Array.from({ length: 200 }, (_, i) => drawArm({ id: 't', stages }, `visitor:${i}`));
  expect(new Set(drawn.map((one) => one.version))).toEqual(new Set(['a', 'c']));
  expect(HOUR * 24).toBe(DAY);
});
