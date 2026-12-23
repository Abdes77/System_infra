import { describe, expect, it } from 'vitest';
import {
  type MadeAnswer,
  mayMakeTarget,
  nextTargetStep,
  nextTie,
  routeIdOf,
  type TargetStep,
  type TargetStepInput,
  type TieOutcome,
  type TieRow,
  type TieStepInput,
  targetKind,
  targetName,
  tieAfter,
} from '../../../src/advertising/results/targets-rules.ts';
import type { WireError } from '../../../src/advertising/results/wire-shape.ts';
import { factsOf, type ResultAttack, resultAttack } from './attacks/cases.ts';

const NOW = '2026-07-01T12:00:00.000Z';
const NAME = 'Customers won abcdefghijkl';
const at = (seconds: number) => new Date(Date.parse(NOW) + seconds * 1000).toISOString();

const wireError = (
  cause: WireError['class'],
  outcome: WireError['outcome'] = 'not_applied',
  retryAfterMs: number | null = null,
): WireError => ({ class: cause, code: 'x', message: 'x', retryAfterMs, field: null, outcome });
const refusal = (cause: WireError['class'], outcome?: WireError['outcome']): MadeAnswer => ({
  kind: 'error',
  error: wireError(cause, outcome),
});

const making = {
  number: 1,
  state: 'making',
  platformId: null,
  name: NAME,
  madeAt: null,
} as const;
const listed = (seconds: number, ...entries: [string, string][]) => ({
  readAt: at(seconds),
  entries: entries.map(([id, name]) => ({ id, name })),
});
const step = (more: Partial<TargetStepInput> = {}): TargetStep =>
  nextTargetStep({
    platform: 'google',
    kind: 'won',
    connected: false,
    name: NAME,
    row: null,
    list: listed(-60),
    made: null,
    chosenAt: null,
    missingSince: null,
    now: NOW,
    ...more,
  });

describe('targets', () => {
  it('has one kind at Meta and TikTok and names of at most 40 characters', () => {
    expect(targetKind('meta', 'won')).toBe('both');
    expect(targetKind('tiktok', 'qualified')).toBe('both');
    expect(targetKind('google', 'won')).toBe('won');
    expect(targetKind('linkedin', 'qualified')).toBe('qualified');
    for (const kind of ['qualified', 'won', 'both'] as const) {
      expect(targetName(kind, 'abcdefghijkl').length).toBeLessThanOrEqual(40);
    }
  });

  it('goes from no row to ready: list, make, take, and take again', () => {
    expect(step({ list: null })).toEqual({ do: 'list', missingSince: null });
    expect(step()).toEqual({ do: 'make', lostBefore: false, missingSince: null });
    expect(step({ row: making, made: { kind: 'ok', value: { id: '5' } } })).toMatchObject({
      do: 'take',
      id: '5',
    });
    const ready = { ...making, state: 'ready', platformId: '5', madeAt: at(-5) } as const;
    expect(step({ row: ready, list: null })).toMatchObject({ do: 'take', id: '5' });
    expect(step({ row: { ...ready, state: 'gone' } })).toMatchObject({ do: 'next_number' });
  });

  it('takes ours by its exact name, the same one of two', () => {
    expect(step({ list: listed(-1, ['8', NAME], ['7', NAME]) })).toMatchObject({ id: '7' });
    expect(step({ list: listed(-1, ['8', `${NAME} `]) })).toMatchObject({ do: 'make' });
  });

  it('reads the list until the name is there, and makes again after two lists 60 s apart', () => {
    for (const made of [null, { kind: 'lost' }, refusal('transient', 'unknown')] as const) {
      const row = making;
      expect(step({ row, made, list: null })).toMatchObject({ do: 'list' });
      const first = step({ row, made, list: listed(-70) });
      expect(first).toEqual({ do: 'wait', until: at(-10), missingSince: at(-70) });
      const missingSince = first.missingSince;
      expect(step({ row, made, missingSince, list: listed(-11) })).toMatchObject({ do: 'wait' });
      expect(step({ row, made, missingSince, list: null })).toEqual({ do: 'list', missingSince });
      expect(step({ row, made, missingSince, list: listed(-10) })).toEqual({
        do: 'make',
        lostBefore: true,
        missingSince: null,
      });
      expect(step({ row, made, missingSince, list: listed(-10, ['5', NAME]) })).toMatchObject({
        do: 'take',
        id: '5',
      });
    }
  });

  it('tries the next number three times on a conflict with an empty list, then asks', () => {
    const made = refusal('conflict');
    for (const number of [1, 2, 3]) {
      expect(step({ row: { ...making, number }, made })).toMatchObject({ do: 'next_number' });
    }
    expect(step({ row: { ...making, number: 4 }, made })).toMatchObject({
      do: 'choose',
      choices: [{ id: 'new' }],
    });
  });

  it('reads `invalid` at TikTok as a name that is taken, and nowhere else', () => {
    const made = refusal('invalid');
    const tiktok = { platform: 'tiktok', kind: 'both', row: making, made } as const;
    expect(step(tiktok)).toMatchObject({ do: 'next_number' });
    expect(step({ ...tiktok, lostBefore: true })).toMatchObject({ do: 'choose' });
    expect(step({ ...tiktok, list: listed(-1, ['9', 'Theirs']) })).toMatchObject({ do: 'choose' });
    expect(step({ ...tiktok, platform: 'meta' })).toMatchObject({ do: 'wait', until: at(86_400) });
  });

  it('asks staff about a foreign target, and after a lost answer about a taken name', () => {
    const made = refusal('conflict');
    expect(step({ row: making, made, list: listed(-1, ['9', 'Theirs']) })).toMatchObject({
      do: 'choose',
      choices: [{ id: '9', name: 'Theirs' }, { id: 'new' }],
    });
    expect(step({ row: making, made, lostBefore: true })).toMatchObject({ do: 'choose' });
    expect(step({ row: { ...making, state: 'choose' } })).toMatchObject({ do: 'choose' });
  });

  it('waits after another refusal and makes nothing', () => {
    expect(step({ row: making, made: refusal('permission') })).toMatchObject({
      do: 'wait',
      until: at(86_400),
    });
    expect(step({ row: making, made: refusal('rate') })).toMatchObject({ until: at(3600) });
    expect(step({ row: making, made: { kind: 'not_sent', retryAfterMs: 5 } })).toMatchObject({
      do: 'wait',
      until: at(60),
    });
    expect(step({ row: making, made: { kind: 'not_sent' } })).toMatchObject({ do: 'make' });
  });

  it('makes it again when the wait after a refusal is over, and not before', () => {
    const held: MadeAnswer = { kind: 'not_sent', retryAfterMs: 60_000 };
    for (const made of [refusal('permission'), refusal('rate'), held]) {
      const first = step({ row: making, made });
      const until = first.do === 'wait' ? first.until : '';
      const row = { ...making, nextAt: until };
      const before = new Date(Date.parse(until) - 1000).toISOString();
      expect(step({ row, made, now: before })).toMatchObject({ do: 'wait', until });
      expect(step({ row, made, now: until, lostBefore: true })).toEqual({
        do: 'make',
        lostBefore: true,
        missingSince: null,
      });
    }
  });

  it('looks for the name that was sent, also after the account was connected again', () => {
    const more = {
      row: making,
      made: { kind: 'lost' },
      name: 'Customers won mnopqrstuvwx',
    } as const;
    const missingSince = at(-120);
    expect(step({ ...more, missingSince, list: listed(-1, ['5', NAME]) })).toMatchObject({
      do: 'take',
      id: '5',
    });
  });

  it('leaves kind qualified of a connected Google account to staff', () => {
    for (const list of [listed(-1), listed(-1, ['9', 'Theirs'])]) {
      const connected = { connected: true, list };
      expect(step({ ...connected, kind: 'qualified' })).toMatchObject({ do: 'choose' });
      expect(step({ ...connected, kind: 'won' })).toMatchObject({ do: 'make' });
      expect(step({ ...connected, kind: 'qualified', chosenAt: at(-5) })).toMatchObject({
        do: 'make',
      });
      expect(step({ ...connected, kind: 'qualified', platform: 'microsoft' })).toMatchObject({
        do: 'make',
      });
    }
  });

  it('lets one new target a day and 20 in all', () => {
    expect(mayMakeTarget([], NOW)).toEqual({ may: true });
    expect(mayMakeTarget([at(-86_400)], NOW)).toEqual({ may: true });
    expect(mayMakeTarget([at(-200_000), at(-86_399)], NOW)).toEqual({
      may: false,
      stopped: false,
      waits: at(1),
    });
    const old = Array.from({ length: 19 }, () => '2026-05-01T00:00:00.000Z');
    expect(mayMakeTarget(old, NOW)).toEqual({ may: true });
    expect(mayMakeTarget([...old, old[0] as string], NOW)).toMatchObject({ stopped: true });
  });

  it('claims the target id at Meta and TikTok, and account and target elsewhere', () => {
    expect(routeIdOf('tiktok', '1', '2')).toBe('2');
    for (const platform of ['google', 'microsoft', 'linkedin'] as const) {
      expect(routeIdOf(platform, '1', '2')).toBe('1/2');
    }
  });
});

const tie = (more: Partial<TieStepInput> = {}) =>
  nextTie({
    platform: 'linkedin',
    adGroupId: 'G1',
    adGroupUnknown: false,
    originAt: at(-86_400),
    row: null,
    now: NOW,
    ...more,
  });

describe('ties', () => {
  it('ties before the first result of a pair, at LinkedIn alone', () => {
    expect(tie()).toEqual({ tie: true });
    expect(tie({ platform: 'meta' })).toEqual({ go: true });
    expect(tie({ adGroupId: null })).toEqual({ go: true });
  });

  it('waits a week for an ad group that is not ours yet', () => {
    const unknown = { adGroupId: null, adGroupUnknown: true };
    expect(tie({ ...unknown, originAt: at(-2 * 86_400) })).toEqual({ waits: at(3600) });
    expect(tie({ ...unknown, originAt: at(-7 * 86_400) })).toEqual({ go: true });
    expect(tie({ ...unknown, originAt: at(-8 * 86_400) })).toEqual({ go: true });
  });

  it('lets a result go only when tied', () => {
    for (const state of ['tying', 'refused'] as const) {
      const row = (nextAt: string): TieRow => ({ state, attempt: 1, nextAt });
      expect(tie({ row: row(at(1)) })).toEqual({ waits: at(1) });
      expect(tie({ row: row(NOW) })).toEqual({ tie: true });
      expect(tie({ row: row(at(-1)) })).toEqual({ tie: true });
    }
    expect(tie({ row: { state: 'tied', attempt: 1, nextAt: null } })).toEqual({ go: true });
  });

  it('knows every outcome of a tie', () => {
    const error = (...args: Parameters<typeof wireError>): TieOutcome => ({
      kind: 'error',
      error: wireError(...args),
    });
    const tying = (seconds: number) => ({ state: 'tying', nextAt: at(seconds), alarm: null });
    expect(tieAfter({ kind: 'ok' }, 1, NOW)).toEqual({ state: 'tied', nextAt: null, alarm: null });
    for (const [attempt, seconds] of [
      [1, 300],
      [2, 3600],
      [3, 21_600],
      [4, 86_400],
      [30, 86_400],
    ] as const) {
      expect(tieAfter({ kind: 'lost' }, attempt, NOW)).toEqual(tying(seconds));
    }
    for (const cause of ['invalid', 'notFound', 'permission', 'conflict'] as const) {
      expect(tieAfter(error(cause), 1, NOW)).toMatchObject({
        state: 'refused',
        alarm: 'results_target',
      });
      expect(tieAfter(error(cause, 'unknown'), 1, NOW)).toEqual(tying(300));
    }
    for (const cause of ['auth', 'policy', 'billing', 'transient', 'unknown'] as const) {
      expect(tieAfter(error(cause), 1, NOW)).toEqual(tying(300));
    }
    expect(tieAfter(error('rate', 'not_applied', 120_000), 3, NOW)).toEqual(tying(120));
    expect(tieAfter(error('quota'), 3, NOW)).toEqual(tying(3600));
    expect(tieAfter({ kind: 'not_sent', retryAfterMs: 1 }, 3, NOW)).toEqual(tying(60));
  });
});

const target = (attack: ResultAttack, call = 1) =>
  nextTargetStep(factsOf(attack, 'nextTargetStep', call) as unknown as TargetStepInput);
const tied = (attack: ResultAttack) =>
  nextTie(factsOf(attack, 'nextTie') as unknown as TieStepInput);

describe('attack cases', () => {
  it('a foreign target with exactly our name is taken: the route sees to it', () => {
    expect(target(resultAttack('lying-platform-19'))).toMatchObject({ do: 'take', id: '999' });
  });

  it('a lost answer and a list that broke off make no second target', () => {
    const one = target(resultAttack('same-person-55'));
    expect(one.do).toBe('wait');
    expect(one.missingSince).toBe('2026-07-01T11:59:00.000Z');
    const twice = resultAttack('same-person-56');
    expect(target(twice).do).not.toBe('make');
    expect(target(twice, 2).do).toBe('make');
    expect(target(resultAttack('same-person-57'))).toMatchObject({ do: 'take', id: '555' });
    expect(target(resultAttack('same-person-58')).do).toBe('list');
  });

  it('a taken name and foreign targets', () => {
    expect(target(resultAttack('same-person-59')).do).toBe('next_number');
    expect(target(resultAttack('same-person-60'))).toMatchObject({
      do: 'choose',
      choices: [{ id: 'new' }],
    });
    expect(target(resultAttack('same-person-61'))).toMatchObject({
      do: 'choose',
      choices: [{ id: '900000000000007' }, { id: 'new' }],
    });
    const many = target(resultAttack('same-person-65'));
    expect(many.do === 'choose' && many.choices.length).toBe(51);
    expect(many.do === 'choose' && many.choices.at(-1)).toEqual({ id: 'new' });
  });

  it('a connected Google account', () => {
    expect(target(resultAttack('same-person-62'))).toMatchObject({
      do: 'choose',
      choices: [{ id: 'new' }],
    });
    expect(target(resultAttack('same-person-63')).do).toBe('make');
    expect(target(resultAttack('same-person-64')).do).toBe('make');
  });

  it('names, the second net and route ids', () => {
    const names = resultAttack('same-person-66');
    const made = [1, 2, 3].map((call) => {
      const f = factsOf(names, 'targetName', call) as { kind: 'won'; marker: string };
      return targetName(f.kind, f.marker);
    });
    expect(made).toEqual([
      'Leads and customers abcdefghijkl',
      'Leads qualified abcdefghijkl',
      'Customers won abcdefghijkl',
    ]);
    const net = resultAttack('same-person-67');
    const may = (call: number) => {
      const f = factsOf(net, 'mayMakeTarget', call) as { made: string[]; now: string };
      return mayMakeTarget(f.made, f.now);
    };
    expect(may(1)).toMatchObject({ may: false, stopped: false });
    expect(may(2)).toMatchObject({ may: false, stopped: true, alarm: 'results_target' });
    const route = resultAttack('same-person-68');
    const id = (call: number) => {
      const f = factsOf(route, 'routeIdOf', call) as {
        platform: 'google';
        accountExternalId: string;
        targetId: string;
      };
      return routeIdOf(f.platform, f.accountExternalId, f.targetId);
    };
    expect([id(1), id(2)]).toEqual(['1000000001/555', '900000000000007']);
  });

  it('what lets a result go at LinkedIn', () => {
    expect(tied(resultAttack('same-person-71'))).toEqual({ tie: true });
    expect(tied(resultAttack('same-person-72'))).toEqual({ waits: '2026-07-01T12:05:00.000Z' });
    expect(tied(resultAttack('same-person-73'))).toEqual({ tie: true });
    expect(tied(resultAttack('same-person-74'))).toEqual({ waits: '2026-07-02T09:00:00.000Z' });
    expect(tied(resultAttack('same-person-75'))).toEqual({ waits: '2026-07-01T13:00:00.000Z' });
    expect(tied(resultAttack('same-person-76'))).toEqual({ go: true });
    expect(tied(resultAttack('same-person-77'))).toEqual({ go: true });
  });

  it('what the answer to a tie leaves behind', () => {
    const attack = resultAttack('same-person-78');
    const got = [1, 2, 3, 4].map((call) => {
      const f = factsOf(attack, 'tieAfter', call) as {
        outcome: TieOutcome;
        attempt: number;
        now: string;
      };
      return tieAfter(f.outcome, f.attempt, f.now);
    });
    expect(got).toEqual([
      { state: 'tying', nextAt: '2026-07-01T12:05:00.000Z', alarm: null },
      { state: 'tying', nextAt: '2026-07-02T12:00:00.000Z', alarm: null },
      { state: 'refused', nextAt: '2026-07-02T12:00:00.000Z', alarm: 'results_target' },
      { state: 'tied', nextAt: null, alarm: null },
    ]);
  });
});
