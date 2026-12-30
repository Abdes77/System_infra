// TS10BS03: the decisions of a move (docs/design/part-33.md 2.7, 2.10 to 2.13).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answersOf,
  type ColumnState,
  type FlagDecision,
  type FlagInput,
  flagDecision,
  hasWork,
  inQuietHours,
  isNewRequest,
  mayOpenWindow,
  type PlacementState,
  type Work,
  type WorkColumn,
  type WorkPlacement,
  type WorkRequests,
  type WorkSettings,
  windowIsStale,
} from '../../src/move/decide.ts';
import { progressOf } from '../../src/move/progress.ts';

/** The time of the tests: 12:00 UTC. */
const NOW = new Date('2027-03-10T12:00:00.000Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const SEC = 1000;
const HOUR = 3600 * SEC;
const DAY = 24 * HOUR;

beforeEach(() => {
  vi.stubEnv('TYPE_MOVE_FLAG_AT', '');
  vi.stubEnv('TYPE_MOVE_STAFF_MIN', '');
});
afterEach(() => vi.unstubAllEnvs());

const PLAN: FlagDecision = { do: 'plan' };
const NOTHING: FlagDecision = { do: 'nothing' };
const CAP: FlagDecision = { do: 'wait', code: 'table_cap' };
const TAKEN_BACK: FlagDecision = { do: 'withdraw', code: null };
const UNKNOWN: FlagDecision = { do: 'withdraw', code: 'unknown_type' };
const SMALL: FlagDecision = { do: 'withdraw', code: 'too_small' };

const flag = (more: Partial<FlagInput>): FlagDecision =>
  flagDecision({
    split: true,
    known: true,
    jsonType: true,
    liveCount: 0,
    requestedAt: null,
    cancelRequestedAt: null,
    withdrawn: null,
    hasTable: false,
    tables: 0,
    cap: 200,
    ...more,
  });

describe('isNewRequest', () => {
  it('is set and later than what was answered', () => {
    expect(isNewRequest(null, undefined)).toBe(false);
    expect(isNewRequest(NOW, undefined)).toBe(true);
    expect(isNewRequest(NOW, ago(1).toISOString())).toBe(true);
    expect(isNewRequest(NOW, NOW.toISOString())).toBe(false);
    expect(isNewRequest(ago(1), NOW)).toBe(false);
  });
});

describe('flagDecision', () => {
  it('flag decision, every rule', () => {
    const asked = ago(HOUR);
    const rows: [string, Partial<FlagInput>, FlagDecision][] = [
      ['taken back before', { requestedAt: asked, cancelRequestedAt: ago(1) }, TAKEN_BACK],
      ['taken back at once', { requestedAt: asked, cancelRequestedAt: asked }, TAKEN_BACK],
      [
        'taken back, not split',
        { split: false, requestedAt: asked, cancelRequestedAt: ago(1) },
        TAKEN_BACK,
      ],
      [
        'taken back, unknown type',
        { known: false, requestedAt: asked, cancelRequestedAt: ago(1) },
        TAKEN_BACK,
      ],
      ['not split, at the threshold', { split: false, liveCount: 900_000 }, NOTHING],
      ['not split, asked', { split: false, requestedAt: asked, liveCount: 30_000 }, NOTHING],
      ['not split, unknown', { split: false, known: false, requestedAt: asked }, NOTHING],
      ['asked, unknown type', { known: false, requestedAt: asked, liveCount: 30_000 }, UNKNOWN],
      ['asked, not json', { jsonType: false, requestedAt: asked, liveCount: 30_000 }, UNKNOWN],
      ['asked, too small', { requestedAt: asked, liveCount: 24_999 }, SMALL],
      ['asked at the minimum', { requestedAt: asked, liveCount: 25_000 }, PLAN],
      [
        'asked after a cancel',
        { requestedAt: asked, cancelRequestedAt: ago(DAY), liveCount: 25_000 },
        PLAN,
      ],
      [
        'asked after a withdrawal',
        { requestedAt: asked, withdrawn: { at: ago(DAY) }, liveCount: 25_000 },
        PLAN,
      ],
      [
        'answered request',
        { requestedAt: ago(DAY), withdrawn: { at: asked }, liveCount: 900_000 },
        NOTHING,
      ],
      ['withdrawn', { withdrawn: { at: asked }, liveCount: 900_000 }, NOTHING],
      ['cancelled', { cancelRequestedAt: asked, liveCount: 900_000 }, NOTHING],
      ['below the threshold', { liveCount: 799_999 }, NOTHING],
      ['at the threshold', { liveCount: 800_000 }, PLAN],
      ['large, not json', { jsonType: false, liveCount: 900_000 }, NOTHING],
      ['large, unknown', { known: false, liveCount: 900_000 }, NOTHING],
      ['at the cap', { liveCount: 800_000, tables: 200 }, CAP],
      ['asked at the cap', { requestedAt: asked, liveCount: 25_000, tables: 201 }, CAP],
      ['one below the cap', { liveCount: 800_000, tables: 199 }, PLAN],
    ];
    for (const [name, input, expected] of rows) expect(flag(input), name).toEqual(expected);
  });

  it('a cancelled type stays cancelled above the threshold until staff ask again', () => {
    const cancelled = {
      liveCount: 2_000_000,
      cancelRequestedAt: ago(DAY),
      withdrawn: { at: ago(DAY).toISOString() },
      hasTable: true,
    };
    expect(flag(cancelled)).toEqual(NOTHING);
    expect(flag({ ...cancelled, requestedAt: ago(2 * DAY) })).toEqual(NOTHING);
    expect(flag({ ...cancelled, requestedAt: ago(HOUR) })).toEqual(PLAN);
  });

  it('a request cancelled before it was looked at is withdrawn, split or not', () => {
    for (const split of [true, false]) {
      const input = { split, requestedAt: ago(HOUR), cancelRequestedAt: ago(SEC) };
      expect(flag({ ...input, liveCount: 900_000 })).toEqual(TAKEN_BACK);
      // Once answered, the same two times change nothing.
      expect(flag({ ...input, liveCount: 900_000, withdrawn: { at: NOW } })).toEqual(NOTHING);
    }
  });

  it('a type whose table exists passes the cap', () => {
    expect(flag({ liveCount: 800_000, tables: 200, hasTable: true })).toEqual(PLAN);
    expect(flag({ liveCount: 800_000, tables: 200, hasTable: false })).toEqual(CAP);
  });
});

const YES: Work = { work: true };
const NO: Work = { work: false };
const wait = (waitMs: number): Work => ({ work: true, waitMs });

interface Case {
  state: PlacementState;
  progress?: Record<string, unknown>;
  times?: Partial<Omit<WorkPlacement, 'state' | 'progress'>>;
  columns?: WorkColumn[];
  requests?: WorkRequests;
  settings?: Partial<WorkSettings>;
}
const column = (state: ColumnState, age = HOUR, fieldId = 'f1'): WorkColumn => ({
  fieldId,
  state,
  updatedAt: ago(age),
});
const work = (c: Case): Work =>
  hasWork(
    { ...c.times, state: c.state, progress: progressOf(c.progress) },
    c.columns ?? [],
    c.requests ?? {},
    { autoSwitch: false, quietFrom: 2, quietTo: 5, ...c.settings },
    NOW,
  );

const cancel = { cancelRequestedAt: ago(SEC) };
const retry = { retryRequestedAt: ago(SEC) };
const answered = { answered: { cancelAt: NOW.toISOString(), retryAt: NOW.toISOString() } };
const recent = { movedAt: ago(DAY) };
const unfit = (age: number) => ({
  unfit: { f1: { recordId: 'r', at: ago(age).toISOString() } },
});

describe('hasWork', () => {
  it('work and no work, every state', () => {
    const rows: [string, Case, Work][] = [
      ['flagged', { state: 'flagged' }, NO],
      ['flagged, cancel is the watch job', { state: 'flagged', requests: cancel }, NO],
      ['planned', { state: 'planned', columns: [column('requested')] }, NO],
      ['planned, cancel', { state: 'planned', requests: cancel }, YES],
      ['created', { state: 'created' }, YES],
      ['copying', { state: 'copying' }, YES],
      [
        'copying, checked half',
        {
          state: 'copying',
          progress: { stage: 'checking', vacuumAskedAt: ago(HOUR).toISOString() },
        },
        YES,
      ],
      ['copying, checked, not asked', { state: 'copying', progress: { stage: 'checked' } }, YES],
      [
        'copying, waits for the vacuum',
        {
          state: 'copying',
          progress: { stage: 'checked', vacuumAskedAt: ago(HOUR).toISOString() },
        },
        wait(600_000),
      ],
      [
        'copying, waits for the vacuum, cancel',
        {
          state: 'copying',
          progress: { stage: 'checked', vacuumAskedAt: ago(HOUR).toISOString() },
          requests: cancel,
        },
        YES,
      ],
      ['ready', { state: 'ready' }, wait(600_000)],
      [
        'ready, confirmed',
        { state: 'ready', times: { readyAt: ago(HOUR) }, requests: { confirmedAt: ago(SEC) } },
        YES,
      ],
      [
        'ready, confirmed before it was ready',
        { state: 'ready', times: { readyAt: ago(HOUR) }, requests: { confirmedAt: ago(DAY) } },
        wait(600_000),
      ],
      [
        'ready, quiet hours',
        { state: 'ready', settings: { autoSwitch: true, quietFrom: 11, quietTo: 13 } },
        YES,
      ],
      ['ready, cancel', { state: 'ready', requests: cancel }, YES],
      ['switching', { state: 'switching', times: { switchStartedAt: ago(25 * SEC) } }, NO],
      ['switching, stale', { state: 'switching', times: { switchStartedAt: ago(26 * SEC) } }, YES],
      [
        'switching, cancel comes too late',
        { state: 'switching', times: { switchStartedAt: ago(SEC) }, requests: cancel },
        NO,
      ],
      ['failed', { state: 'failed' }, NO],
      ['failed, retry', { state: 'failed', requests: retry }, YES],
      ['failed, cancel', { state: 'failed', requests: cancel }, YES],
      [
        'failed, requests answered',
        { state: 'failed', progress: answered, requests: { ...retry, ...cancel } },
        NO,
      ],
      ['cancelled', { state: 'cancelled', requests: { ...cancel, ...retry } }, NO],
      ['cancelled, emptying', { state: 'cancelled', progress: { emptying: true } }, YES],
      ['reverting', { state: 'reverting', requests: cancel }, NO],
      ['reverted', { state: 'reverted', requests: retry }, NO],
      ['moved', { state: 'moved', times: recent, requests: cancel }, NO],
      [
        'moved, requested and live columns',
        { state: 'moved', times: recent, columns: [column('requested'), column('live')] },
        NO,
      ],
      ['moved, added', { state: 'moved', times: recent, columns: [column('added', 0)] }, YES],
      [
        'moved, filling and settled',
        { state: 'moved', times: recent, columns: [column('filling')] },
        YES,
      ],
      [
        'moved, filling and settling',
        { state: 'moved', times: recent, columns: [column('filling', 5 * SEC)] },
        wait(30 * SEC),
      ],
      [
        'moved, backfill on its way',
        {
          state: 'moved',
          times: recent,
          progress: { fillCursor: 'c' },
          columns: [column('filling', 5 * SEC)],
        },
        YES,
      ],
      [
        'moved, strip left',
        { state: 'moved', times: recent, progress: { strip: ['f1'] }, columns: [column('live')] },
        YES,
      ],
      [
        'moved, strip waits',
        {
          state: 'moved',
          times: recent,
          progress: { strip: ['f1'] },
          columns: [column('live', 15 * SEC)],
        },
        wait(20 * SEC),
      ],
      ['moved, cleaning not due', { state: 'moved', times: { movedAt: ago(7 * DAY) } }, NO],
      ['moved, cleaning due', { state: 'moved', times: { movedAt: ago(7 * DAY + 1) } }, YES],
      [
        'moved, cleaned',
        { state: 'moved', times: { movedAt: ago(8 * DAY), cleanedAt: ago(DAY) } },
        NO,
      ],
    ];
    for (const [name, input, expected] of rows) expect(work(input), name).toEqual(expected);
  });

  it('an old cancel, retry or confirmation carried over is no work, a later one is', () => {
    const old = ago(DAY);
    const progress = {
      answered: answersOf({
        requestedAt: ago(HOUR),
        confirmedAt: old,
        cancelRequestedAt: old,
        retryRequestedAt: old,
      }),
    };
    const at = (state: PlacementState, requests: WorkRequests, times = {}) =>
      work({ state, progress, requests, times });
    const carried = { confirmedAt: old, cancelRequestedAt: old, retryRequestedAt: old };
    expect(at('planned', carried)).toEqual(NO);
    expect(at('failed', carried)).toEqual(NO);
    expect(at('ready', carried, { readyAt: ago(2 * DAY) })).toEqual(wait(600_000));
    for (const state of ['planned', 'failed', 'ready'] as const) {
      expect(at(state, { ...carried, ...cancel }), state).toEqual(YES);
    }
    expect(at('failed', { ...carried, ...retry })).toEqual(YES);
    expect(at('ready', { ...carried, confirmedAt: ago(SEC) })).toEqual(YES);

    // One that was never made has the epoch, so the first one counts.
    const epoch = '1970-01-01T00:00:00.000Z';
    const none = { requestedAt: epoch, confirmedAt: epoch, cancelAt: epoch, retryAt: epoch };
    expect(answersOf({})).toEqual(none);
    expect(answersOf({ cancelRequestedAt: null, retryRequestedAt: old })).toEqual({
      ...none,
      retryAt: old.toISOString(),
    });
    expect(work({ state: 'failed', progress: { answered: none }, requests: retry })).toEqual(YES);
  });

  it('a cleaning that a missing record stopped is looked at again once a day', () => {
    const due = (age: number) =>
      work({
        state: 'moved',
        times: { movedAt: ago(9 * DAY) },
        progress: { cleanStoppedAt: ago(age).toISOString() },
      });
    expect(due(0)).toEqual(NO);
    expect(due(DAY - 1)).toEqual(NO);
    expect(due(DAY)).toEqual(YES);
  });

  it('a value that does not fit is tried again once a day', () => {
    const moved = (age: number, columns: WorkColumn[] = [column('filling')]) =>
      work({ state: 'moved', times: recent, progress: unfit(age), columns });
    expect(moved(0)).toEqual(NO);
    expect(moved(DAY - 1)).toEqual(NO);
    expect(moved(DAY)).toEqual(YES);
    // The other columns go on meanwhile.
    expect(moved(HOUR, [column('filling'), column('added', 0, 'f2')])).toEqual(YES);
    expect(moved(HOUR, [column('filling'), column('filling', 5 * SEC, 'f2')])).toEqual(
      wait(30 * SEC),
    );
  });
});

describe('the window', () => {
  it('quiet hours across midnight and when equal', () => {
    const hours = (from: number, to: number) =>
      Array.from({ length: 24 }, (_, h) => h).filter((h) => inQuietHours(h, from, to));
    expect(hours(2, 5)).toEqual([2, 3, 4]);
    expect(hours(22, 2)).toEqual([0, 1, 22, 23]);
    expect(hours(3, 3)).toEqual([]);
    expect(hours(0, 0)).toEqual([]);
  });

  it('a window opens on a confirmation after ready or in the quiet hours', () => {
    const base = {
      readyAt: ago(HOUR),
      confirmedAt: null,
      autoSwitch: false,
      hour: 3,
      quietFrom: 2,
      quietTo: 5,
    };
    expect(mayOpenWindow(base)).toBe(false);
    expect(mayOpenWindow({ ...base, confirmedAt: ago(SEC) })).toBe(true);
    expect(mayOpenWindow({ ...base, confirmedAt: ago(HOUR) })).toBe(false);
    expect(mayOpenWindow({ ...base, confirmedAt: ago(DAY) })).toBe(false);
    expect(mayOpenWindow({ ...base, readyAt: null, confirmedAt: ago(SEC) })).toBe(false);
    expect(mayOpenWindow({ ...base, autoSwitch: true })).toBe(true);
    expect(mayOpenWindow({ ...base, autoSwitch: true, hour: 5 })).toBe(false);
  });

  it('a confirmation is compared with the last one answered, not with the clock of the tenant database', () => {
    const base = {
      // The clock of the tenant's database is an hour ahead of the platform's.
      readyAt: new Date(NOW.getTime() + HOUR),
      confirmedAt: NOW,
      autoSwitch: false,
      hour: 3,
      quietFrom: 2,
      quietTo: 5,
    };
    expect(mayOpenWindow(base)).toBe(false);
    expect(mayOpenWindow({ ...base, answeredConfirmedAt: answersOf({}).confirmedAt })).toBe(true);
    expect(mayOpenWindow({ ...base, answeredConfirmedAt: ago(1).toISOString() })).toBe(true);
    // The very one that was answered, or an older one, also when the type was ready long before.
    const early = { ...base, readyAt: ago(DAY) };
    expect(mayOpenWindow({ ...early, answeredConfirmedAt: NOW.toISOString() })).toBe(false);
    expect(mayOpenWindow({ ...early, confirmedAt: ago(1), answeredConfirmedAt: NOW })).toBe(false);
    expect(mayOpenWindow({ ...early, confirmedAt: null, answeredConfirmedAt: ago(1) })).toBe(false);
  });

  it('is stale after 25 seconds', () => {
    expect(windowIsStale(ago(25 * SEC), NOW)).toBe(false);
    expect(windowIsStale(ago(25 * SEC + 1), NOW)).toBe(true);
  });
});
