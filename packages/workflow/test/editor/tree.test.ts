// The step tree's edit model (step T08DS01, docs/design/part-08.md 2.18, 4.4): the lanes of a
// body, each edit with its exact resulting body and each refusal code. Inputs are deeply frozen,
// so an edit that mutated its input would throw.
import { describe, expect, it } from 'vitest';
import {
  type WorkflowTreePosition,
  workflowTreeInsert,
  workflowTreeLanes,
  workflowTreeMove,
  workflowTreeRemoval,
  workflowTreeRemove,
} from '../../src/editor/index.ts';
import { type Step, treeIssues, type WorkflowBody } from '../../src/index.ts';

const id = (n: number) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const f = (formula = '1') => ({ formula });
const en = (text = 'Text') => ({ en: text });

const A = id(1);
const H = id(2);
const B = id(3);
const C = id(4);
const D = id(5);
const I = id(6);
const E = id(7);
const G = id(8);
const N = id(50);
const UNKNOWN = id(99);
const TYPE = id(20);
const FIELD = id(21);
const ROLE = id(22);

type Json = Record<string, unknown>;
/** The condition branch member, named through a constant so no literal `then` key is written. */
const THEN = 'then';

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}

/**
 * start a (create, saveAs task) -> h (notify about task) -> b (email) -> c (condition);
 * c then: d (update task) -> i (wait) -> e (approval); e approved: empty; e rejected: g (wait);
 * c else: empty.
 */
const STEPS: Json[] = [
  {
    id: A,
    type: 'createRecord',
    typeId: TYPE,
    values: { [FIELD]: f('title') },
    saveAs: 'task',
    next: H,
  },
  {
    id: H,
    type: 'notify',
    to: { roles: [ROLE] },
    title: en('{record} was made'),
    record: { var: 'task' },
    next: B,
  },
  {
    id: B,
    type: 'email',
    to: [f('"a@example.com"')],
    subject: en('New {{ title }}'),
    body: en('Hello'),
    next: C,
  },
  // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
  { id: C, type: 'condition', when: f('amount > 100'), then: D },
  {
    id: D,
    type: 'updateRecord',
    target: { kind: 'var', name: 'task' },
    values: { [FIELD]: f('"x"') },
    next: I,
  },
  { id: I, type: 'wait', hours: 1, next: E },
  {
    id: E,
    type: 'approval',
    approvers: { roles: [ROLE] },
    mode: 'any',
    title: en('Approve {record}'),
    rejected: G,
  },
  { id: G, type: 'wait', hours: 2 },
];

const shell = (steps: Json[], start?: string, trigger?: Json): WorkflowBody =>
  deepFreeze({
    name: en('Deal won'),
    enabled: true,
    trigger: trigger ?? { kind: 'record', typeId: TYPE, on: ['created'] },
    runAs: { kind: 'trigger' },
    ...(start === undefined ? {} : { start }),
    steps,
  }) as unknown as WorkflowBody;

const base = shell(STEPS, A);
/** start a (wait) -> b (wait). */
const line = shell(
  [
    { id: A, type: 'wait', hours: 1, next: B },
    { id: B, type: 'wait', hours: 2 },
  ],
  A,
);
const empty = shell([]);

/**
 * The exact body an edit must give: `base` with `start` set (`null`: dropped), members of steps
 * set (`null`: dropped), steps dropped and steps appended.
 */
function expected(
  from: WorkflowBody,
  o: {
    start?: string | null;
    links?: Record<string, Record<string, string | null>>;
    drop?: string[];
    add?: object[];
  },
): Json {
  const steps = (from.steps as unknown as Json[])
    .filter((s) => !(o.drop ?? []).includes(s.id as string))
    .map((s) => {
      const links = o.links?.[s.id as string];
      if (links === undefined) return s;
      const copy: Json = { ...s };
      for (const [member, target] of Object.entries(links)) {
        if (target === null) delete copy[member];
        else copy[member] = target;
      }
      return copy;
    });
  const { start, steps: _steps, ...rest } = from as unknown as Json;
  const nextStart = o.start === undefined ? start : o.start;
  return {
    ...rest,
    ...(nextStart === null || nextStart === undefined ? {} : { start: nextStart }),
    steps: [...steps, ...(o.add ?? [])],
  };
}

const WAIT = deepFreeze({ id: N, type: 'wait', hours: 3 }) as Step;
// biome-ignore lint/suspicious/noThenProperty: a supplied link member that insert drops
const WAIT_LINKED = deepFreeze({ id: N, type: 'wait', hours: 3, next: G, then: A }) as Step;
const COND = deepFreeze({ id: N, type: 'condition', when: f('1 = 1') }) as Step;
const APPROVAL = deepFreeze({
  id: N,
  type: 'approval',
  approvers: { users: [id(23)] },
  mode: 'all',
  title: en('Sign'),
}) as Step;

const at = (
  owner: string | null,
  member: WorkflowTreePosition['member'],
  index: number,
): WorkflowTreePosition => ({ owner, member, index });
const TOP = (index: number) => at(null, 'start', index);

/** An edit's result, asserting it succeeded and keeps the promise. */
function okBody(result: ReturnType<typeof workflowTreeInsert>): Json {
  if (!result.ok) throw new Error(`refused: ${result.reason}`);
  expect(treeIssues(result.body)).toEqual([]);
  return result.body as unknown as Json;
}

describe('the fixtures', () => {
  it('are valid bodies', () => {
    for (const body of [base, line, empty]) expect(treeIssues(body)).toEqual([]);
  });
});

describe('workflowTreeLanes', () => {
  it('nests the lanes of every branching step, in outcome order, empty ones too', () => {
    const card = (cardId: string, type: string) => ({ id: cardId, type, lanes: [] });
    expect(workflowTreeLanes(base)).toStrictEqual({
      owner: null,
      member: 'start',
      open: false,
      cards: [
        card(A, 'createRecord'),
        card(H, 'notify'),
        card(B, 'email'),
        {
          id: C,
          type: 'condition',
          lanes: [
            {
              owner: C,
              member: 'then',
              open: false,
              cards: [
                card(D, 'updateRecord'),
                card(I, 'wait'),
                {
                  id: E,
                  type: 'approval',
                  lanes: [
                    { owner: E, member: 'approved', open: true, cards: [] },
                    { owner: E, member: 'rejected', open: true, cards: [card(G, 'wait')] },
                  ],
                },
              ],
            },
            { owner: C, member: 'else', open: true, cards: [] },
          ],
        },
      ],
    });
  });

  it('draws an empty body as one open empty lane', () => {
    expect(workflowTreeLanes(empty)).toStrictEqual({
      owner: null,
      member: 'start',
      open: true,
      cards: [],
    });
  });

  it('draws a broken body as what is reachable from start, each step once', () => {
    const broken = shell(
      [
        { id: A, type: 'wait', hours: 1, next: B },
        { id: B, type: 'wait', hours: 1, next: A },
        { id: G, type: 'wait', hours: 1 },
        { id: A, type: 'wait', hours: 9 },
      ],
      A,
    );
    expect(workflowTreeLanes(broken)).toStrictEqual({
      owner: null,
      member: 'start',
      open: true,
      cards: [
        { id: A, type: 'wait', lanes: [] },
        { id: B, type: 'wait', lanes: [] },
      ],
    });
  });
});

describe('workflowTreeInsert', () => {
  it('inserts at the start of the top lane, dropping the link members it was given', () => {
    expect(okBody(workflowTreeInsert(base, TOP(0), WAIT_LINKED))).toStrictEqual(
      expected(base, { start: N, add: [{ id: N, type: 'wait', hours: 3, next: A }] }),
    );
  });

  it('inserts in the middle of the top lane', () => {
    expect(okBody(workflowTreeInsert(base, TOP(2), WAIT))).toStrictEqual(
      expected(base, { links: { [H]: { next: N } }, add: [{ ...WAIT, next: B }] }),
    );
  });

  it('inserts at the end of an open top lane', () => {
    expect(okBody(workflowTreeInsert(line, TOP(2), WAIT))).toStrictEqual(
      expected(line, { links: { [B]: { next: N } }, add: [WAIT] }),
    );
  });

  it('inserts the first step of an empty body', () => {
    expect(okBody(workflowTreeInsert(empty, TOP(0), WAIT))).toStrictEqual(
      expected(empty, { start: N, add: [WAIT] }),
    );
  });

  it('inserts into an empty branch lane', () => {
    expect(okBody(workflowTreeInsert(base, at(C, 'else', 0), WAIT))).toStrictEqual(
      expected(base, { links: { [C]: { else: N } }, add: [WAIT] }),
    );
    expect(okBody(workflowTreeInsert(base, at(E, 'approved', 0), WAIT))).toStrictEqual(
      expected(base, { links: { [E]: { approved: N } }, add: [WAIT] }),
    );
  });

  it('inserts at the start, middle and end of a branch lane', () => {
    expect(okBody(workflowTreeInsert(base, at(C, 'then', 0), WAIT))).toStrictEqual(
      expected(base, { links: { [C]: { [THEN]: N } }, add: [{ ...WAIT, next: D }] }),
    );
    expect(okBody(workflowTreeInsert(base, at(C, 'then', 1), WAIT))).toStrictEqual(
      expected(base, { links: { [D]: { next: N } }, add: [{ ...WAIT, next: I }] }),
    );
    expect(okBody(workflowTreeInsert(base, at(E, 'rejected', 1), WAIT))).toStrictEqual(
      expected(base, { links: { [G]: { next: N } }, add: [WAIT] }),
    );
  });

  it('lets a branching step adopt the rest of the lane under its first lane', () => {
    expect(okBody(workflowTreeInsert(base, TOP(2), COND))).toStrictEqual(
      // biome-ignore lint/suspicious/noThenProperty: `then` is the condition branch member of the format (part-08 4.2a)
      expected(base, { links: { [H]: { next: N } }, add: [{ ...COND, then: B }] }),
    );
    expect(okBody(workflowTreeInsert(base, at(C, 'then', 0), APPROVAL))).toStrictEqual(
      expected(base, { links: { [C]: { [THEN]: N } }, add: [{ ...APPROVAL, approved: D }] }),
    );
  });

  it('adds a branching step with empty lanes at the end of an open lane', () => {
    expect(okBody(workflowTreeInsert(base, at(E, 'rejected', 1), COND))).toStrictEqual(
      expected(base, { links: { [G]: { next: N } }, add: [COND] }),
    );
  });

  it('accepts a body whose only issues are names, templates or formulas', () => {
    const named = shell(
      [{ id: A, type: 'notify', to: {}, title: en('Hi'), record: { var: 'gone' } }],
      A,
    );
    expect(treeIssues(named).map((i) => i.code)).toEqual(['unknown_name']);
    const result = workflowTreeInsert(named, TOP(1), WAIT);
    expect(result).toStrictEqual({
      ok: true,
      removed: [],
      body: expected(named, { links: { [A]: { next: N } }, add: [WAIT] }),
    });
  });

  it('refuses lane_closed after the branching step that ends a lane', () => {
    expect(workflowTreeInsert(base, TOP(4), WAIT)).toStrictEqual({
      ok: false,
      reason: 'lane_closed',
    });
    expect(workflowTreeInsert(base, at(C, 'then', 3), WAIT)).toStrictEqual({
      ok: false,
      reason: 'lane_closed',
    });
  });

  it('refuses not_a_tree for a body with a tree issue or the wrong shape', () => {
    const unreachable = shell([...STEPS, { id: N, type: 'wait', hours: 1 }], A);
    const twice = shell(
      [
        { id: A, type: 'wait', hours: 1, next: B },
        { id: B, type: 'wait', hours: 1, next: B },
      ],
      A,
    );
    const missing = shell([{ id: A, type: 'wait', hours: 1 }]);
    const shape = { ...base, steps: 'x' } as unknown as WorkflowBody;
    for (const body of [unreachable, twice, missing, shape]) {
      expect(workflowTreeInsert(body, TOP(0), WAIT)).toStrictEqual({
        ok: false,
        reason: 'not_a_tree',
      });
      expect(workflowTreeMove(body, A, 'down')).toStrictEqual({ ok: false, reason: 'not_a_tree' });
      expect(workflowTreeRemoval(body, A)).toStrictEqual({ ok: false, reason: 'not_a_tree' });
      expect(workflowTreeRemove(body, A)).toStrictEqual({ ok: false, reason: 'not_a_tree' });
    }
  });

  it('refuses unknown_lane and bad_position', () => {
    for (const place of [
      at(A, 'then', 0),
      at(null, 'then', 0),
      at(UNKNOWN, 'then', 0),
      at(C, 'approved', 0),
      { owner: C, member: 'start', index: 0 } as WorkflowTreePosition,
    ]) {
      expect(workflowTreeInsert(base, place, WAIT)).toStrictEqual({
        ok: false,
        reason: 'unknown_lane',
      });
    }
    for (const index of [-1, 5, 1.5]) {
      expect(workflowTreeInsert(base, TOP(index), WAIT)).toStrictEqual({
        ok: false,
        reason: 'bad_position',
      });
    }
  });

  it('refuses too_many_steps at the limit', () => {
    const full = shell(
      Array.from({ length: 100 }, (_, n) => ({
        id: id(100 + n),
        type: 'wait',
        hours: 1,
        ...(n < 99 ? { next: id(101 + n) } : {}),
      })),
      id(100),
    );
    expect(treeIssues(full)).toEqual([]);
    expect(workflowTreeInsert(full, TOP(0), WAIT)).toStrictEqual({
      ok: false,
      reason: 'too_many_steps',
    });
  });

  it('refuses duplicate_step for an id in use', () => {
    expect(workflowTreeInsert(base, TOP(0), { ...WAIT, id: G })).toStrictEqual({
      ok: false,
      reason: 'duplicate_step',
    });
  });

  it('refuses invalid_step for a step the format would not take', () => {
    const bad: Json[] = [
      { id: N, type: 'wait' },
      { id: N, type: 'loop' },
      { id: 'not-an-id', type: 'wait', hours: 1 },
      { id: N, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'old' },
      {
        id: N,
        type: 'callConnector',
        connectionId: id(24),
        operation: 'send',
        input: {},
        outputs: [{ name: 'status', pointer: '/s', type: 'text' }],
      },
      { id: N, type: 'email', to: [], subject: en('Hi {{ 1'), body: en('x') },
      { id: N, type: 'notify', to: {}, title: en('{{ owner }}') },
      { id: N, type: 'notify', to: {}, title: en('Hi {name}') },
    ];
    for (const step of bad) {
      expect(workflowTreeInsert(base, TOP(0), step as unknown as Step)).toStrictEqual({
        ok: false,
        reason: 'invalid_step',
      });
    }
  });

  it('refuses name_taken for a saveAs any step of the body uses', () => {
    const create = { id: N, type: 'createRecord', typeId: TYPE, values: {}, saveAs: 'task' };
    expect(workflowTreeInsert(base, at(E, 'approved', 0), create as Step)).toStrictEqual({
      ok: false,
      reason: 'name_taken',
    });
  });

  it('refuses unknown_name for a record not saved above the position', () => {
    const update = {
      id: N,
      type: 'updateRecord',
      target: { kind: 'var', name: 'task' },
      values: {},
    } as Step;
    expect(workflowTreeInsert(base, TOP(0), update)).toStrictEqual({
      ok: false,
      reason: 'unknown_name',
    });
    expect(okBody(workflowTreeInsert(base, at(C, 'else', 0), update))).toStrictEqual(
      expected(base, { links: { [C]: { else: N } }, add: [update] }),
    );
    const scheduled = shell([], undefined, {
      kind: 'schedule',
      every: 'hour',
      minute: 0,
      timeZone: 'UTC',
    });
    const notify = { id: N, type: 'notify', to: {}, title: en('Hi'), record: 'trigger' } as Step;
    expect(workflowTreeInsert(scheduled, TOP(0), notify)).toStrictEqual({
      ok: false,
      reason: 'unknown_name',
    });
    expect(okBody(workflowTreeInsert(base, TOP(0), notify))).toStrictEqual(
      expected(base, { start: N, add: [{ ...notify, next: A }] }),
    );
  });
});

describe('workflowTreeMove', () => {
  it('moves a step down past its neighbour', () => {
    expect(okBody(workflowTreeMove(base, H, 'down'))).toStrictEqual(
      expected(base, { links: { [A]: { next: B }, [B]: { next: H }, [H]: { next: C } } }),
    );
  });

  it('moves a step up past the head of a branch lane', () => {
    expect(okBody(workflowTreeMove(base, I, 'up'))).toStrictEqual(
      expected(base, { links: { [C]: { [THEN]: I }, [I]: { next: D }, [D]: { next: E } } }),
    );
  });

  it('moves the second step of the top lane to the start', () => {
    expect(okBody(workflowTreeMove(line, B, 'up'))).toStrictEqual(
      expected(line, { start: B, links: { [B]: { next: A }, [A]: { next: null } } }),
    );
  });

  it('refuses at_edge with nothing to pass', () => {
    for (const [stepId, direction] of [
      [A, 'up'],
      [C, 'down'],
      [G, 'up'],
      [G, 'down'],
    ] as const) {
      expect(workflowTreeMove(base, stepId, direction)).toStrictEqual({
        ok: false,
        reason: 'at_edge',
      });
    }
  });

  it('refuses branch_last when either card branches', () => {
    expect(workflowTreeMove(base, B, 'down')).toStrictEqual({ ok: false, reason: 'branch_last' });
    expect(workflowTreeMove(base, C, 'up')).toStrictEqual({ ok: false, reason: 'branch_last' });
    expect(workflowTreeMove(base, E, 'up')).toStrictEqual({ ok: false, reason: 'branch_last' });
  });

  it('refuses name_in_use when the lower card names the upper card saveAs', () => {
    expect(workflowTreeMove(base, H, 'up')).toStrictEqual({
      ok: false,
      reason: 'name_in_use',
      steps: [H],
    });
    expect(workflowTreeMove(base, A, 'down')).toStrictEqual({
      ok: false,
      reason: 'name_in_use',
      steps: [H],
    });
  });

  it('refuses unknown_step', () => {
    expect(workflowTreeMove(base, UNKNOWN, 'up')).toStrictEqual({
      ok: false,
      reason: 'unknown_step',
    });
  });
});

describe('workflowTreeRemoval and workflowTreeRemove', () => {
  it('removes a linear step and relinks its predecessor to its next', () => {
    expect(workflowTreeRemoval(base, B)).toStrictEqual({ ok: true, removed: [B] });
    const result = workflowTreeRemove(base, B);
    expect(result.ok && result.removed).toEqual([B]);
    expect(okBody(result)).toStrictEqual(
      expected(base, { links: { [H]: { next: C } }, drop: [B] }),
    );
  });

  it('removes the head of a lane and the last step of a lane', () => {
    expect(okBody(workflowTreeRemove(base, D))).toStrictEqual(
      expected(base, { links: { [C]: { [THEN]: I } }, drop: [D] }),
    );
    expect(okBody(workflowTreeRemove(base, G))).toStrictEqual(
      expected(base, { links: { [E]: { rejected: null } }, drop: [G] }),
    );
  });

  it('moves start to the next step, or drops it with the last step', () => {
    expect(okBody(workflowTreeRemove(line, A))).toStrictEqual(
      expected(line, { start: B, drop: [A] }),
    );
    const one = shell([{ id: A, type: 'wait', hours: 1 }], A);
    expect(okBody(workflowTreeRemove(one, A))).toStrictEqual(
      expected(one, { start: null, drop: [A] }),
    );
  });

  it('removes a branching step with every step of its lanes, depth first', () => {
    expect(workflowTreeRemoval(base, C)).toStrictEqual({ ok: true, removed: [C, D, I, E, G] });
    const result = workflowTreeRemove(base, C);
    expect(result.ok && result.removed).toEqual([C, D, I, E, G]);
    expect(okBody(result)).toStrictEqual(
      expected(base, { links: { [B]: { next: null } }, drop: [C, D, I, E, G] }),
    );
    expect(workflowTreeRemoval(base, E)).toStrictEqual({ ok: true, removed: [E, G] });
    expect(okBody(workflowTreeRemove(base, E))).toStrictEqual(
      expected(base, { links: { [I]: { next: null } }, drop: [E, G] }),
    );
  });

  it('refuses name_in_use when a step that stays below names the saveAs', () => {
    const refusal = { ok: false, reason: 'name_in_use', steps: [H, D] };
    expect(workflowTreeRemoval(base, A)).toStrictEqual(refusal);
    expect(workflowTreeRemove(base, A)).toStrictEqual(refusal);
  });

  it('refuses unknown_step', () => {
    expect(workflowTreeRemoval(base, UNKNOWN)).toStrictEqual({
      ok: false,
      reason: 'unknown_step',
    });
    expect(workflowTreeRemove(base, UNKNOWN)).toStrictEqual({ ok: false, reason: 'unknown_step' });
  });
});
