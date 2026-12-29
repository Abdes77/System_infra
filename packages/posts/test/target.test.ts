// @vitest-environment node
// The table of targets, the state of a post and the two marks of a waiting press. The table here is
// written out by hand, state by state, and is not made from the code.
import { describe, expect, it } from 'vitest';
import {
  NEEDS_YES_HOURS,
  needsYesMark,
  nextTarget,
  POST_STATES,
  type PostState,
  postState,
  TARGET_MOVES,
  TARGET_STATES,
  type TargetMove,
  type TargetState,
} from '../src/index.ts';

const TABLE: Record<TargetState, Partial<Record<TargetMove, TargetState>>> = {
  waiting: { prepare: 'preparing', ask: 'needs_yes', hold: 'held', give_up: 'given_up' },
  needs_yes: { release: 'waiting', hold: 'held', lapse: 'lapsed', give_up: 'given_up' },
  held: { release: 'waiting', give_up: 'given_up' },
  preparing: {
    send: 'sending',
    refused: 'refused',
    not_sent: 'waiting',
    hold: 'held',
    give_up: 'given_up',
  },
  sending: { published: 'published', refused: 'refused', not_sent: 'waiting', lost: 'unsure' },
  unsure: {
    refused: 'refused',
    not_sent: 'waiting',
    found: 'published',
    again: 'waiting',
    give_up: 'given_up',
  },
  published: { remove: 'removing' },
  refused: { renew: 'waiting' },
  lapsed: { renew: 'waiting' },
  given_up: { found: 'published' },
  removing: { removed: 'removed', not_removed: 'remove_failed' },
  removed: {},
  remove_failed: { remove: 'removing' },
};

/** Every state that some chain of moves leads to from `start`, `start` among them. */
function reachable(start: TargetState): Set<TargetState> {
  const seen = new Set([start]);
  for (const state of seen) {
    for (const move of TARGET_MOVES) {
      const next = nextTarget(state, move);
      if (next !== null) seen.add(next);
    }
  }
  return seen;
}

describe('nextTarget', () => {
  it.each(TARGET_STATES)('answers all moves from %s as the table says', (from) => {
    const answers = TARGET_MOVES.map((move) => [move, nextTarget(from, move)]);
    expect(answers).toEqual(TARGET_MOVES.map((move) => [move, TABLE[from][move] ?? null]));
  });

  it('has 31 arrows among 221 pairs', () => {
    const answers = TARGET_STATES.flatMap((from) =>
      TARGET_MOVES.map((move) => nextTarget(from, move)),
    );
    expect(answers).toHaveLength(221);
    expect(answers.filter((to) => to !== null)).toHaveLength(31);
  });

  it.each([
    ['nothing', 'prepare'],
    ['waiting', 'nothing'],
    ['waiting', 'constructor'],
    ['waiting', 'toString'],
    ['__proto__', 'hold'],
    ['', ''],
  ])('answers null for the unknown pair %j, %j', (from, move) => {
    expect(nextTarget(from as TargetState, move as TargetMove)).toBeNull();
  });

  it('can reach every state from waiting', () => {
    expect([...reachable('waiting')].sort()).toEqual([...TARGET_STATES].sort());
  });

  it.each(TARGET_STATES)('leads from %s to an outcome', (from) => {
    const ends: TargetState[] = ['published', 'removed', 'refused', 'lapsed', 'given_up'];
    expect(ends.some((end) => reachable(from).has(end))).toBe(true);
  });

  it('leads from unsure by one arrow never to held, lapsed or sending', () => {
    const next = TARGET_MOVES.map((move) => nextTarget('unsure', move));
    for (const state of ['held', 'lapsed', 'sending']) expect(next).not.toContain(state);
    expect(TARGET_MOVES.filter((move) => nextTarget('unsure', move) === 'waiting')).toEqual([
      'not_sent',
      'again',
    ]);
  });
});

/** All groups of `size` states, each once whatever its order. */
function groups(size: number, from = 0): TargetState[][] {
  if (size === 0) return [[]];
  return TARGET_STATES.slice(from).flatMap((state, at) =>
    groups(size - 1, from + at).map((rest) => [state, ...rest]),
  );
}

function orders(group: TargetState[]): TargetState[][] {
  if (group.length < 2) return [group];
  return group.flatMap((state, at) =>
    orders(group.toSpliced(at, 1)).map((rest) => [state, ...rest]),
  );
}

describe('postState', () => {
  it.each([1, 2, 3, 4])('answers groups of %i alike in every order', (size) => {
    const wrong: string[] = [];
    for (const group of groups(size)) {
      for (const when of ['now', 'later'] as const) {
        const answer = postState(group, when);
        const alike = orders(group).every((order) => postState(order, when) === answer);
        if (!alike || !POST_STATES.includes(answer)) wrong.push(`${group.join()} ${when}`);
      }
    }
    expect(wrong).toEqual([]);
  });

  const cases: [string, TargetState[], 'now' | 'later', PostState][] = [
    ['line 1, no target', [], 'later', 'draft'],
    ['line 2, any removing', ['removing', 'sending'], 'now', 'removing'],
    ['line 3, preparing', ['preparing', 'removed'], 'now', 'sending'],
    ['line 3, sending', ['sending', 'held'], 'now', 'sending'],
    ['line 3, unsure', ['unsure', 'published'], 'now', 'sending'],
    ['line 4, all gone', ['removed', 'refused', 'given_up', 'lapsed'], 'now', 'removed'],
    ['line 4, one stays published', ['removed', 'published'], 'now', 'partly_removed'],
    ['line 4, one could not go', ['removed', 'remove_failed'], 'now', 'partly_removed'],
    ['line 4, only that one', ['remove_failed'], 'now', 'partly_removed'],
    ['line 4, one waits', ['removed', 'waiting'], 'now', 'partly_removed'],
    ['line 4, one needs a press', ['removed', 'needs_yes'], 'now', 'partly_removed'],
    ['line 4, one is held', ['removed', 'held'], 'now', 'partly_removed'],
    ['line 5, all published', ['published', 'published'], 'later', 'published'],
    ['line 5, one waits', ['published', 'waiting'], 'later', 'sending'],
    ['line 5, one refused', ['published', 'refused'], 'now', 'partly'],
    ['line 5, one needs a press', ['published', 'needs_yes'], 'now', 'partly'],
    ['line 6, now', ['waiting', 'held'], 'now', 'ready'],
    ['line 6, later', ['needs_yes', 'refused'], 'later', 'planned'],
    ['line 7, held', ['held', 'refused'], 'now', 'held'],
    ['line 8, nothing left', ['refused', 'given_up', 'lapsed'], 'later', 'failed'],
  ];

  it.each(cases)('%s', (_name, targets, when, state) => {
    expect(postState(targets, when)).toBe(state);
  });

  it('has a written case for each answer', () => {
    expect([...new Set(cases.map(([, , , state]) => state))].sort()).toEqual(
      [...POST_STATES].sort(),
    );
  });

  it('takes now when nothing is said', () => {
    expect(postState(['waiting'])).toBe('ready');
  });
});

describe('needsYesMark', () => {
  const since = '2027-01-01T00:00:00.000Z';

  it('has the marks at 24 and 72 hours', () => {
    expect(NEEDS_YES_HOURS).toEqual({ late: 24, lapsed: 72 });
  });

  it.each([
    ['2026-12-31T23:00:00Z', 'open'],
    [since, 'open'],
    ['2027-01-01T23:59:59.999Z', 'open'],
    ['2027-01-02T00:00:00Z', 'late'],
    ['2027-01-03T23:59:59.999Z', 'late'],
    ['2027-01-04T00:00:00Z', 'lapsed'],
    ['2027-02-01T00:00:00Z', 'lapsed'],
  ])('at %s is %s', (now, mark) => {
    expect(needsYesMark(since, now)).toBe(mark);
  });

  it('throws for a text that is no instant', () => {
    expect(() => needsYesMark(since, '2027-01-02')).toThrow(TypeError);
    expect(() => needsYesMark('yesterday', since)).toThrow(TypeError);
  });
});
