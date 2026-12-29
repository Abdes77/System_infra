// A home of tests that lives in memory: the reference that proves the stories can be satisfied. It is
// no example for a store. `fault` makes one of six faulty copies, which the stories must find.
import { newId } from '@erp/db/id';
import {
  checkTest,
  type Draw,
  drawArm,
  nextState,
  type TestInput,
  type TestVersion,
} from '@erp/experiments';
import type { StoredTest, StoryHome } from './stories/home.ts';

export type Fault =
  | 'draws_again'
  | 'start_ignores_rev'
  | 'event_before_state'
  | 'second_open_test'
  | 'stage_moves_stage_1'
  | 'index_takes_lower_rev';

type Event = { event: string; origin: string };
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Test = Mutable<StoredTest>;
type Unit = Draw & { counted: boolean; userId: string | null };
type IndexRow = { state: string; outcome: string | null; rev: number };

const KEYS = ['a', 'b', 'c', 'd'] as const;
const DAY = 86_400_000;
const KINDS: Record<string, { watchedBy: 'engine' | 'kind'; gate: boolean }> = {
  stand_in: { watchedBy: 'engine', gate: true },
  stand_in_no_gate: { watchedBy: 'engine', gate: false },
  stand_in_watched: { watchedBy: 'kind', gate: true },
};

class Refusal extends Error {
  constructor(readonly code: string) {
    super(code);
  }
}
function must(holds: unknown, code: string): asserts holds {
  if (!holds) throw new Refusal(code);
}

/** What is stored is frozen, so a change past the store throws: the refusal of `tamper`. */
function freeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) Object.values(value).forEach(freeze);
  return Object.freeze(value);
}

const isOpen = (t: StoredTest) => ['running', 'waits', 'watching'].includes(t.state);
const drawOf = ({ version, stage, share }: Draw): Draw => ({ version, stage, share });

export function memoryHome(fault?: Fault): Required<StoryHome> {
  const tests = new Map<string, StoredTest>();
  const events = new Map<string, readonly Event[]>();
  const keys = new Map<string, string>();
  const units = new Map<string, Unit>();
  const index = new Map<string, IndexRow>();
  let killing = false;
  let indexFails = false;

  /** One transaction after the other. */
  let queue: Promise<unknown> = Promise.resolve();
  function transaction<T>(fn: () => T): Promise<T> {
    const result = queue.then(fn);
    queue = result.catch(() => undefined);
    return result;
  }

  function putIndex(id: string, { state, outcome, rev }: IndexRow): void {
    if (indexFails) return;
    const old = index.get(id);
    if (old && old.rev > rev && fault !== 'index_takes_lower_rev') return;
    index.set(id, { state, outcome, rev });
  }

  function known(id: string): StoredTest {
    const test = tests.get(id);
    must(test, 'not_found');
    return test;
  }

  /** Writes a test and its event together, or neither; then the index row, which may fail. */
  function save(test: StoredTest, event: string): void {
    const written = freeze([...(events.get(test.id) ?? []), { event, origin: 'story' }]);
    if (fault === 'event_before_state') events.set(test.id, written);
    if (killing) throw new Error('the process died after its first write');
    tests.set(test.id, freeze(structuredClone(test)));
    events.set(test.id, written);
    putIndex(test.id, test);
  }

  /** A move of a stored test: `change` works on a copy and may refuse. */
  const move = <T>(id: string, event: string, change: (test: Test) => T): Promise<T> =>
    transaction(() => {
      const test: Test = structuredClone(known(id));
      const answer = change(test);
      test.rev += 1;
      save(test, event);
      return answer;
    });

  function checked(input: TestInput, state: 'draft' | 'running'): void {
    const kind = Object.hasOwn(KINDS, input.kind) ? KINDS[input.kind] : undefined;
    must(kind, 'unknown_kind');
    const problems = checkTest({ ...input, state, watchedBy: kind.watchedBy });
    must(problems.length === 0, 'invalid');
  }

  function contentOf(input: TestInput, now: Date) {
    checked(input, 'draft');
    const { kind, subject, name, shares, goals, minDays, maxDays } = structuredClone(input);
    const versions = structuredClone(input.versions).map(
      (v, i): TestVersion => ({ key: KEYS[i] ?? 'd', ...v, droppedAt: null, dropCode: null }),
    );
    const stages = [{ no: 1, from: now.toISOString(), shares }];
    return { kind, subject, name, versions, stages, goals, minDays, maxDays };
  }

  const unitKey = (id: string, unit: string) => `${id} ${unit}`;

  return {
    name: 'memory',
    scope: 'platform',
    kind: 'stand_in',
    kindWithoutGate: 'stand_in_no_gate',
    kindWatchedByKind: 'stand_in_watched',

    create: (input) =>
      transaction(() => {
        const first = input.key === undefined ? undefined : keys.get(input.key);
        if (first !== undefined) return first;
        const id = newId();
        const empty = { outcome: null, outcomeCode: null, startedAt: null, intakeUntil: null };
        const content = contentOf(input, new Date());
        save({ id, ...content, state: 'draft', rev: 1, ...empty, endedAt: null }, 'created');
        if (input.key !== undefined) keys.set(input.key, id);
        return id;
      }),

    replace: (id, rev, input) =>
      move(id, 'replaced', (test) => {
        must(test.state === 'draft', 'wrong_state');
        must(test.rev === rev, 'changed_since');
        Object.assign(test, contentOf(input, new Date()));
      }),

    start: (id, rev, now) =>
      move(id, 'started', (test) => {
        const state = nextState(test.state, 'start');
        must(state, 'wrong_state');
        must(test.rev === rev || fault === 'start_ignores_rev', 'changed_since');
        const [first] = test.stages;
        must(first, 'invalid');
        checked({ ...test, shares: first.shares }, 'running');
        must(KINDS[test.kind]?.gate, 'no_guard');
        const busy = [...tests.values()].some(
          (t) => t.kind === test.kind && t.subject === test.subject && isOpen(t),
        );
        must(!busy || fault === 'second_open_test', 'subject_busy');
        test.state = state;
        test.startedAt = now.toISOString();
        test.stages = [{ ...first, from: test.startedAt }];
        test.intakeUntil = new Date(now.getTime() + test.maxDays * DAY).toISOString();
      }),

    setShares: (id, shares, now) =>
      move(id, 'stage', (test) => {
        must(test.state === 'running', 'wrong_state');
        checked({ ...test, shares }, 'running');
        const from = now.toISOString();
        test.versions = test.versions.map((v) => {
          const share = shares[v.key] ?? 0;
          must(v.droppedAt === null || share === 0, 'version_dropped');
          if (share > 0 || v.droppedAt !== null) return v;
          return { ...v, droppedAt: from, dropCode: 'no_share' };
        });
        const no = test.stages.length + 1;
        const before =
          fault === 'stage_moves_stage_1' ? test.stages.map((s) => ({ ...s, from })) : test.stages;
        test.stages = [...before, { no, from, shares: { ...shares } }];
        return no;
      }),

    stop: (id, why, now) =>
      move(id, 'stopped', (test) => {
        const state = nextState(test.state, 'stop');
        must(state, 'wrong_state');
        must(why.outcome !== 'applied', 'no_apply');
        const { outcome, code: outcomeCode } = why;
        Object.assign(test, { state, outcome, outcomeCode, endedAt: now.toISOString() });
      }),

    read: async (id) => structuredClone(tests.get(id) ?? null),
    events: async (id) => structuredClone(events.get(id) ?? []),

    async killedAfterFirstWrite(fn) {
      killing = true;
      await fn();
      killing = false;
    },

    async tamper(id, what) {
      // The stored objects themselves, as if nothing protected them.
      const test = known(id) as Test;
      const version = test.versions[0] as Mutable<TestVersion>;
      const log = events.get(id) as Event[];
      const attempts: Record<typeof what, () => void> = {
        kind: () => Object.assign(test, { kind: 'other' }),
        subject: () => Object.assign(test, { subject: 'other' }),
        goals: () => (test.goals as unknown[]).pop(),
        ref: () => Object.assign(version, { ref: 'other' }),
        content: () => Object.assign(version.content as object, { headline: 'other' }),
        event_update: () => Object.assign(log[0] as Event, { event: 'other' }),
        event_delete: () => log.pop(),
      };
      try {
        attempts[what]();
        return 'changed';
      } catch (error) {
        if (error instanceof TypeError) return 'refused';
        throw error;
      }
    },

    indexRow: async (id) => structuredClone(index.get(id) ?? null),
    async withoutIndex(fn) {
      indexFails = true;
      await fn();
      indexFails = false;
    },
    repairIndex: () =>
      transaction(() => {
        for (const test of tests.values()) putIndex(test.id, test);
      }),
    putIndexRow: (id, state, rev) => transaction(() => putIndex(id, { state, outcome: null, rev })),

    note: (id, unit, o = {}) =>
      transaction(() => {
        const test = known(id);
        const row = units.get(unitKey(id, unit));
        if (!isOpen(test)) return null;
        if (row && fault !== 'draws_again') return drawOf(row);
        const closes = Date.parse(test.intakeUntil ?? '');
        if (test.state !== 'running' || !(Date.now() < closes)) return null;
        const userId = o.userId ?? null;
        const visitor = o.before === undefined ? undefined : units.get(unitKey(id, o.before));
        const takesOver = visitor?.counted && userId !== null;
        const draw = drawOf(takesOver ? visitor : (o.draw ?? drawArm(test, unit, o.stage)));
        if (takesOver) Object.assign(visitor, { counted: false, userId });
        units.set(unitKey(id, unit), { ...draw, counted: true, userId });
        return draw;
      }),
    unitRow: async (id, unit) => structuredClone(units.get(unitKey(id, unit)) ?? null),
  };
}
