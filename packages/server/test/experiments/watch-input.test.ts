// @vitest-environment node
// What the watch asks `nextMove` with (TAB3S09a), member by member, from rows as a home reads them.
import { type LimitSpec, nextMove } from '@erp/experiment-rules';
import type { VersionKey } from '@erp/experiments';
import {
  moveInputOf,
  type NotedEvent,
  stateSince,
  switchNoteOf,
  type TestRow,
} from '@erp/server/experiments';
import { describe, expect, it } from 'vitest';
import { platformRow } from './platform-tests.ts';

type Input = Parameters<typeof moveInputOf>[0];

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const START = '2026-12-01T08:00:00.000Z';
const at = (ms: number) => new Date(Date.parse(START) + ms).toISOString();
const NOW = new Date(at(10 * DAY));

const limit = (over: Partial<LimitSpec>): LimitSpec => ({
  code: 'discount_most',
  kind: 'most',
  act: 'use',
  fact: 'discount',
  op: 'at_most',
  value: { staff: true, type: 'number' },
  ...over,
});
const LIMITS = [
  limit({}),
  limit({ code: 'each_most', value: { staff: true, type: 'number', per: 'currency' } }),
  limit({ code: 'price_floor', kind: 'never', op: 'at_least' }),
];

const row = (over: Partial<TestRow> = {}) => platformRow({ startedAt: START, ...over });
const input = (over: Partial<Input> = {}, test: Partial<TestRow> = {}) =>
  moveInputOf({
    test: row(test),
    verdict: null,
    mode: 'ai_applies',
    limits: { rev: 3, values: {}, complete: true },
    off: false,
    applied: null,
    touches: [],
    units: {},
    events: [],
    limitsOfKind: LIMITS,
    now: NOW,
    ...over,
  });
const events = (...list: [event: string, ms: number][]): NotedEvent[] =>
  list.map(([event, ms]) => ({ event, at: at(ms) }));
const WATCHING = { state: 'watching', winner: 'b', watchFrom: at(DAY) } as const;
const BY_AI = { by: 'ai', winner: 'b' } as const;

describe('the members that are handed on', () => {
  it('of a test that runs and has nothing', () => {
    expect(input()).toEqual({
      state: 'running',
      verdict: null,
      mode: 'ai_applies',
      limitsComplete: true,
      applied: null,
      dropped: [],
      returnCode: null,
      refusals: [],
      off: false,
      now: NOW.toISOString(),
      since: START,
      offMs: 0,
    });
  });

  it('verdict and mode as they are', () => {
    const verdict = {
      state: 'winner',
      winner: 'b',
      drop: [],
      leads: {},
      leadsDiffer: true,
    } as const;
    expect(input({ verdict, mode: 'staff_first' })).toMatchObject({ verdict, mode: 'staff_first' });
  });

  it('complete limits by the list of the kind, whatever stands on the test', () => {
    const limits = { rev: 3, values: {}, complete: false };
    expect(input({ limits }, { limitsRev: 3 }).limitsComplete).toBe(false);
    expect(input({}, { limitsRev: 1, waived: ['price_floor'] }).limitsComplete).toBe(true);
  });

  it('off as it was read: what is not false keeps the test as it is', () => {
    expect(input({ off: true }).off).toBe(true);
    const verdict = {
      ...{ state: 'no_better', winner: null, drop: [], leads: {}, leadsDiffer: false },
    } as const;
    expect(nextMove(input({ verdict }))).toEqual({ do: 'end', as: 'no_better' });
    for (const off of [true, undefined, null, 'f']) {
      expect(nextMove(input({ verdict, off: off as boolean }))).toEqual({ do: 'stay' });
    }
  });

  it.each([
    ['ai', 'ai'],
    ['kind', 'kind'],
    ['staff', 'staff'],
    ['watch', 'ai'],
  ] as const)('an apply by %s as one by %s', (by, wanted) => {
    expect(input({ applied: { by, winner: 'b' } }, WATCHING).applied).toEqual({
      by: wanted,
      winner: 'b',
    });
  });

  it('no apply unless the winner is watched', () => {
    expect(input({ applied: BY_AI }).applied).toBeNull();
    expect(input({}, WATCHING).applied).toBeNull();
  });

  it('the versions that are out', () => {
    const versions = row().versions.map((v) => (v.key === 'b' ? { ...v, droppedAt: START } : v));
    expect(input({}, { versions }).dropped).toEqual(['b']);
  });

  it('the code of a wanted return', () => {
    const found = input({}, { ...WATCHING, returnWanted: 'price_floor:EUR' });
    expect(found.returnCode).toBe('price_floor:EUR');
    // Also when nobody knows since when.
    const lost = input({}, { ...WATCHING, watchFrom: null, returnWanted: 'x' });
    expect(nextMove(lost)).toEqual({ do: 'return', code: 'x' });
  });

  it('refuses a test that is not open', () => {
    for (const state of ['draft', 'ended'] as const) {
      expect(() => input({}, { state })).toThrow('wrong_state');
    }
  });
});

describe('since when the state lasts', () => {
  const WAITED = events(['waits', DAY], ['off', 2 * DAY], ['waits', 3 * DAY], ['on', 4 * DAY]);

  it('a test that runs since its start, one that waits since the newest `waits`, a watched one since the apply', () => {
    expect(input({ events: WAITED }).since).toBe(START);
    expect(input({ events: WAITED }, { state: 'waits', winner: 'b' }).since).toBe(at(3 * DAY));
    expect(input({ events: WAITED }, WATCHING).since).toBe(at(DAY));
  });

  it('is refused by the rules when the rows do not say it', () => {
    const waits = input({}, { state: 'waits', winner: 'b' });
    expect(() => nextMove(waits)).toThrow(/since/);
    expect(() => nextMove(input({}, { startedAt: null }))).toThrow(/since/);
    expect(stateSince(row({ state: 'waits' }), [])).toBeNull();
  });

  it('counts from the UTC day on which it began, on both sides of midnight', () => {
    const dayAfter = (startedAt: string) => stateSince(row({ startedAt }), [])?.day;
    expect(dayAfter('2026-11-30T23:59:59.999Z')).toBe('2026-11-30');
    expect(dayAfter('2026-12-01T00:00:00.000Z')).toBe('2026-12-01');
  });
});

describe('the time it was switched off', () => {
  const offMs = (...list: [string, number][]) => input({ events: events(...list) }, WATCHING).offMs;

  it.each<[string, [string, number][], number]>([
    ['never', [], 0],
    [
      'once',
      [
        ['off', 2 * DAY],
        ['on', 5 * DAY],
      ],
      3 * DAY,
    ],
    [
      'twice, and it is off now',
      [
        ['off', 2 * DAY],
        ['on', 3 * DAY],
        ['off', 5 * DAY],
        ['on', 5 * DAY + HOUR],
        ['off', 9 * DAY],
      ],
      2 * DAY + HOUR,
    ],
    [
      'before the state began and on into it',
      [
        ['off', 0],
        ['on', 2 * DAY],
      ],
      DAY,
    ],
    [
      'only before the state began',
      [
        ['off', 0],
        ['on', HOUR],
      ],
      0,
    ],
    ['since before the state began until now', [['off', 0]], 9 * DAY],
    [
      'noted twice by two ticks',
      [
        ['off', 2 * DAY],
        ['off', 3 * DAY],
        ['on', 4 * DAY],
        ['on', 5 * DAY],
      ],
      2 * DAY,
    ],
    [
      'by a clock that is ahead',
      [
        ['off', 11 * DAY],
        ['on', 12 * DAY],
      ],
      0,
    ],
    [
      'with other events between',
      [
        ['off', 2 * DAY],
        ['worse', 3 * DAY],
        ['on', 4 * DAY],
      ],
      2 * DAY,
    ],
  ])('%s', (_, list, wanted) => {
    expect(offMs(...list)).toBe(wanted);
  });

  it('does not count for the 14 days of the watch', () => {
    const now = new Date(at(16 * DAY));
    const watched = (...list: [string, number][]) =>
      nextMove(input({ applied: BY_AI, now, events: events(...list) }, WATCHING));
    expect(watched()).toEqual({ do: 'end', as: 'applied' });
    expect(watched(['off', 2 * DAY], ['on', 4 * DAY])).toEqual({ do: 'stay' });
  });

  it('is noted when the switch changed, and only then', () => {
    const [off, on] = [events(['off', 1]), events(['off', 1], ['on', 2], ['worse', 3])];
    expect([switchNoteOf([], false), switchNoteOf([], true)]).toEqual([null, 'off']);
    expect([switchNoteOf(off, false), switchNoteOf(off, true)]).toEqual(['on', null]);
    expect([switchNoteOf(on, false), switchNoteOf(on, true)]).toEqual([null, 'off']);
  });
});

describe('the refusals', () => {
  const touch = (version: VersionKey, refused: number, code = 'discount_most') => ({
    ...{ version, code, refused },
  });
  const units = { a: 40, b: 20 };

  it('have the units as acts, and a row of `a` for every code', () => {
    const touches = [
      touch('b', 12),
      touch('c', 1),
      touch('a', 2, 'each_most:EUR'),
      touch('b', 4, 'each_most:EUR'),
    ];
    expect(input({ touches, units }).refusals).toEqual([
      { code: 'discount_most', key: 'b', refused: 12, acts: 20 },
      { code: 'discount_most', key: 'c', refused: 1, acts: 0 },
      { code: 'each_most:EUR', key: 'a', refused: 2, acts: 40 },
      { code: 'each_most:EUR', key: 'b', refused: 4, acts: 20 },
      { code: 'discount_most', key: 'a', refused: 0, acts: 40 },
    ]);
    expect(nextMove(input({ touches, units }))).toEqual({
      ...{ do: 'drop', key: 'b', code: 'discount_most' },
    });
  });

  it('are none while no version has three', () => {
    expect(input({ touches: [touch('a', 2), touch('b', 2)], units }).refusals).toEqual([]);
  });

  it.each([
    ['a `never` limit', 'price_floor'],
    ['a missing fact: an act no limit names', 'unknown_act'],
    ['a missing fact: the currency of a limit per currency', 'each_most'],
    ['the engine', 'engine.silent'],
  ])('leave out %s', (_, code) => {
    expect(input({ touches: [touch('b', 50, code)], units }).refusals).toEqual([]);
    const both = input({ touches: [touch('b', 50, code), touch('b', 3)], units }).refusals;
    expect(new Set(both.map((one) => one.code))).toEqual(new Set(['discount_most']));
  });
});
