// TS10BS03: the JSON kept with a move, and the limits (docs/design/part-33.md 2.7).
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as limits from '../../src/move/constants.ts';
import { progressOf } from '../../src/move/progress.ts';

const DEFAULTS = { copied: 0, total: 0, copiedSeq: '0', verifiedSeq: '0', answered: {} };
const AT = '2027-01-02T03:04:05.000Z';

afterEach(() => vi.unstubAllEnvs());

describe('the numbers of a move', () => {
  it('limits from the environment', () => {
    vi.stubEnv('TYPE_MOVE_FLAG_AT', '');
    vi.stubEnv('TYPE_MOVE_STAFF_MIN', '');
    expect(limits.moveLimits()).toEqual({ flagAt: 800_000, staffMin: 25_000 });
    vi.stubEnv('TYPE_MOVE_FLAG_AT', '1000');
    vi.stubEnv('TYPE_MOVE_STAFF_MIN', '10');
    expect(limits.moveLimits()).toEqual({ flagAt: 1000, staffMin: 10 });
    for (const bad of ['0', '-5', '1.5', '1e3', 'many', ' 7']) {
      vi.stubEnv('TYPE_MOVE_FLAG_AT', bad);
      vi.stubEnv('TYPE_MOVE_STAFF_MIN', bad);
      expect(limits.moveLimits(), bad).toEqual({ flagAt: 800_000, staffMin: 25_000 });
    }
    expect({ ...limits, moveLimits: undefined }).toEqual({
      moveLimits: undefined,
      TYPE_MOVE_FLAG_AT: 800_000,
      TYPE_MOVE_STAFF_MIN: 25_000,
      TYPE_MOVE_BATCH: 2_000,
      TYPE_MOVE_CHECK_RANGE: 1_000,
      TYPE_MOVE_WINDOW_ROWS: 5_000,
      TYPE_MOVE_COUNT_RANGE: 20_000,
      TYPE_MOVE_COUNTS_FRESH_MS: 10 * 60 * 1000,
      TYPE_MOVE_VACUUM_WAIT_MS: 3 * 60 * 60 * 1000,
      TYPE_MOVE_CLEAN_AFTER_DAYS: 7,
      TYPE_MOVE_MAX_COLUMNS: 400,
      TYPE_MOVE_WINDOW_MAX_MS: 6_000,
      TYPE_MOVE_FENCE_MAX_MS: 2_000,
      TYPE_MOVE_WINDOW_ROOM_MS: 9_500,
      TYPE_MOVE_STALE_MS: 25_000,
      TYPE_MOVE_SETTLE_MS: 35_000,
      TYPE_MOVE_UNFIT_RETRY_MS: 24 * 60 * 60 * 1000,
    });
  });
});

describe('progressOf', () => {
  it('a damaged progress reads as defaults', () => {
    for (const json of [undefined, null, 7, 'x', true, [], {}]) {
      expect(progressOf(json)).toEqual(DEFAULTS);
    }
    const damaged = {
      stage: 1,
      cursor: {},
      copied: '5',
      total: -1,
      copiedSeq: 12,
      verifiedSeq: '1e3',
      checkCursor: null,
      checkedSource: '7',
      checkedTarget: -1,
      vacuumAskedAt: 'soon',
      lineSeq: 5,
      lineCursor: '-1',
      clearing: 1,
      countCursor: [],
      countUntil: 3,
      countedAt: 'yesterday',
      rounds: Number.NaN,
      windowMs: '1',
      lockWaitMs: null,
      sliceAt: 4,
      emptying: 'yes',
      cleanCursor: 0,
      strip: 'a',
      stripping: { fields: ['a'] },
      fillCursor: false,
      filled: 'a',
      unfit: [],
      configVersion: '3',
      answered: { confirmedAt: 1, cancelAt: 'no', retryAt: null },
      withdrawn: { code: 'too_small' },
      unknown: 'left out',
    };
    expect(progressOf(damaged)).toStrictEqual(DEFAULTS);
    expect(
      progressOf({
        strip: ['a', 1],
        filled: [2, 'b'],
        unfit: { a: { recordId: 'r', at: AT }, b: { at: AT }, c: 1 },
      }),
    ).toEqual({
      ...DEFAULTS,
      strip: ['a'],
      filled: ['b'],
      unfit: { a: { recordId: 'r', at: AT } },
    });
  });

  it('keeps every member of the right kind', () => {
    const full = {
      stage: 'copy',
      cursor: 'c',
      copied: 3,
      total: 9,
      copiedSeq: '12',
      verifiedSeq: '9223372036854775807',
      checkCursor: 'k',
      checkedSource: 4,
      checkedTarget: 0,
      vacuumAskedAt: AT,
      lineSeq: '15',
      lineCursor: '13',
      clearing: true,
      countCursor: 'n',
      countUntil: 'u',
      countedAt: AT,
      rounds: 2,
      windowMs: 100,
      lockWaitMs: 5,
      sliceAt: AT,
      emptying: false,
      cleanCursor: 'd',
      strip: ['f'],
      stripping: { fields: ['f'], cursor: 's' },
      fillCursor: 'g',
      filled: ['h'],
      unfit: { f: { recordId: 'r', at: AT } },
      configVersion: 4,
      answered: { confirmedAt: AT, cancelAt: AT, retryAt: AT },
      withdrawn: { code: null, at: AT },
    };
    expect(progressOf(JSON.parse(JSON.stringify(full)))).toStrictEqual(full);
  });

  it('keeps the time of the request that was judged and of a stopped cleaning', () => {
    const kept = { ...DEFAULTS, cleanStoppedAt: AT, answered: { requestedAt: AT } };
    expect(progressOf(JSON.parse(JSON.stringify(kept)))).toStrictEqual(kept);
    expect(progressOf({ cleanStoppedAt: 'now', answered: { requestedAt: 5 } })).toStrictEqual(
      DEFAULTS,
    );
  });
});
