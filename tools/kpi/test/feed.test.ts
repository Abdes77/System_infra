// Tests of the pure parts of `pnpm kpi:feed` (tools/kpi/feed.mjs): the percentiles, the missed
// and twice count of KFD2, the verdict and the throws of each reading, the gate and the reading
// text. No database, no process: the measurement itself (feed-run.ts) is not run here.
import { describe, expect, it } from 'vitest';
import { localDbEnv } from '../../../packages/db/src/env.ts';
import {
  countDeliveries,
  feedDbEnv,
  gateCode,
  KFD1_AFTER_MS,
  KFD2_CHANGES,
  KFD2_HELD,
  KFD2_POLLERS,
  KFD5_REQUESTS,
  kfd1Reading,
  kfd2Reading,
  kfd3Reading,
  kfd4Reading,
  kfd5Reading,
  logText,
  parseResult,
  percentile,
  RESULT_PREFIX,
  TARGETS,
} from '../feed.mjs';

describe('the feed target', () => {
  it('feedDbEnv names the URLs of localDbEnv("feed")', () => {
    expect(feedDbEnv()).toEqual(localDbEnv('feed'));
  });
});

describe('percentile', () => {
  it('takes the nearest rank', () => {
    const values = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(values, 95)).toBe(95);
    expect(percentile(values, 99)).toBe(99);
    expect(percentile(values, 50)).toBe(50);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([3, 1, 2], 100)).toBe(3);
    expect(percentile([], 95)).toBeNull();
  });
});

describe('countDeliveries', () => {
  it('counts nothing for each id delivered once', () => {
    const seen = new Map([
      ['a', 1],
      ['b', 1],
    ]);
    expect(countDeliveries(['a', 'b'], seen)).toEqual({ missed: 0, twice: 0, unexpected: 0 });
  });

  it('counts an id never delivered, one delivered three times and one nobody wrote', () => {
    const seen = new Map([
      ['a', 3],
      ['x', 2],
    ]);
    expect(countDeliveries(new Set(['a', 'b', 'c']), seen)).toEqual({
      missed: 2,
      twice: 2,
      unexpected: 2,
    });
  });
});

type Change = { commitAt: number; seenAt: number | null; nextPollAt: number | null };
const changes = (n: number, delay: number): Change[] =>
  Array.from({ length: n }, (_, i) => ({
    commitAt: i * 100,
    seenAt: i * 100 + delay,
    nextPollAt: i * 100 + KFD1_AFTER_MS + 50,
  }));

describe('KFD1 freshness', () => {
  it('passes when every change is named within 1.5 s and names the p99 and the path', () => {
    const r = kfd1Reading({ changes: changes(240, 900), waitedMs: 30_000 });
    expect(r).toMatchObject({ value: 0.9, pass: true });
    expect(r.detail).toContain('240 of 240 changes');
    expect(r.detail).toContain('HTTP request path');
  });

  it('counts a change named by the first poll that started 1.5 s or more after the commit', () => {
    // Named by the first poll after 1.5 s, which started at 1.55 s: on time.
    const r = kfd1Reading({ changes: changes(240, KFD1_AFTER_MS + 50), waitedMs: 30_000 });
    expect(r.pass).toBe(true);
    expect(r.value).toBe(1.55);
  });

  it('fails when more than 1 % come later than that poll', () => {
    const late = changes(240, 800);
    for (let i = 0; i < 3; i++) {
      const c = late[i] as Change;
      c.seenAt = (c.nextPollAt as number) + 100;
    }
    expect(kfd1Reading({ changes: late, waitedMs: 30_000 }).pass).toBe(false);
    const two = changes(240, 800);
    for (let i = 0; i < 2; i++) {
      const c = two[i] as Change;
      c.seenAt = (c.nextPollAt as number) + 100;
    }
    expect(kfd1Reading({ changes: two, waitedMs: 30_000 }).pass).toBe(true);
  });

  it('counts a change never named as late, for the whole wait', () => {
    const lost = changes(200, 500);
    for (let i = 0; i < 3; i++) (lost[i] as Change).seenAt = null;
    const r = kfd1Reading({ changes: lost, waitedMs: 30_000 });
    expect(r.pass).toBe(false);
    expect(r.value).toBe(30);
    expect(r.detail).toContain('3 never named');
  });

  it('throws below 200 changes or without the next poll of a change', () => {
    expect(() => kfd1Reading({ changes: changes(199, 500), waitedMs: 1 })).toThrow(
      /fewer than 200/,
    );
    const cut = changes(200, 500);
    (cut[199] as Change).nextPollAt = null;
    expect(() => kfd1Reading({ changes: cut, waitedMs: 1 })).toThrow(/stopped/);
  });
});

const poller = (extra = {}) => ({
  polls: 300,
  overflow: 0,
  missed: 0,
  twice: 0,
  unexpected: 0,
  ...extra,
});
const held = () => Array.from({ length: KFD2_HELD }, (_, i) => 1000 + i * 487);
const kfd2 = (extra = {}) => ({
  changes: KFD2_CHANGES,
  writers: 8,
  held: held(),
  pollers: Array.from({ length: KFD2_POLLERS }, () => poller()),
  logRows: KFD2_CHANGES,
  logRecords: KFD2_CHANGES,
  tookMs: 260_000,
  ...extra,
});

describe('KFD2 nothing skipped', () => {
  it('passes with nothing missed or twice and says how it was measured', () => {
    const r = kfd2Reading(kfd2());
    expect(r).toMatchObject({ value: 0, pass: true });
    expect(r.detail).toContain('20000 changes');
    expect(r.detail).toContain('40 of them in transactions held 1 to 19.99 s');
    expect(r.detail).toContain('continues from the returned cursor');
  });

  it('fails on one change missed by one poller, or delivered twice', () => {
    const pollers = kfd2().pollers;
    pollers[7] = poller({ missed: 1 });
    expect(kfd2Reading(kfd2({ pollers }))).toMatchObject({ value: 1, pass: false });
    pollers[7] = poller({ twice: 2 });
    expect(kfd2Reading(kfd2({ pollers }))).toMatchObject({ value: 2, pass: false });
  });

  it('throws when the run is smaller than stated or an answer cannot be counted', () => {
    expect(() => kfd2Reading(kfd2({ changes: 19_999 }))).toThrow(/fewer than 20000/);
    expect(() => kfd2Reading(kfd2({ writers: 7 }))).toThrow(/writers/);
    expect(() => kfd2Reading(kfd2({ held: held().slice(1) }))).toThrow(/fewer than 40/);
    expect(() => kfd2Reading(kfd2({ held: [...held().slice(1), 500] }))).toThrow(/fewer than 40/);
    expect(() => kfd2Reading(kfd2({ pollers: kfd2().pollers.slice(1) }))).toThrow(/fewer than 50/);
    const idle = kfd2().pollers;
    idle[0] = poller({ polls: 0 });
    expect(() => kfd2Reading(kfd2({ pollers: idle }))).toThrow(/never polled/);
    const full = kfd2().pollers;
    full[0] = poller({ overflow: 1 });
    expect(() => kfd2Reading(kfd2({ pollers: full }))).toThrow(/not countable/);
    const stray = kfd2().pollers;
    stray[0] = poller({ unexpected: 1 });
    expect(() => kfd2Reading(kfd2({ pollers: stray }))).toThrow(/nobody wrote/);
    expect(() => kfd2Reading(kfd2({ logRows: KFD2_CHANGES + 1 }))).toThrow(/not one each/);
  });
});

const kfd3 = (extra = {}) => ({
  polls: 1000,
  statements: 0,
  writes: 0,
  dbWrites: 0,
  headsReads: 3,
  notMemory: 0,
  warmupStatements: 9,
  ...extra,
});

describe('KFD3 idle poll', () => {
  it('passes with no statement and no write and names the method', () => {
    const r = kfd3Reading(kfd3());
    expect(r).toMatchObject({ value: 0, pass: true });
    expect(r.detail).toContain('HTTP request path');
    expect(r.detail).toContain('getTenantDb');
    expect(r.detail).toContain('pg_stat_all_tables');
  });

  it('fails on one statement, one tenant write or one row written anywhere', () => {
    expect(kfd3Reading(kfd3({ statements: 1 }))).toMatchObject({ value: 1, pass: false });
    expect(kfd3Reading(kfd3({ writes: 1 })).pass).toBe(false);
    expect(kfd3Reading(kfd3({ dbWrites: 1 })).pass).toBe(false);
  });

  it('throws below 1,000 polls or when an answer was not "nothing new"', () => {
    expect(() => kfd3Reading(kfd3({ polls: 999 }))).toThrow(/fewer than 1000/);
    expect(() => kfd3Reading(kfd3({ notMemory: 1 }))).toThrow(/nothing new/);
  });

  it('throws when the counter saw nothing (it would read 0 without counting)', () => {
    expect(() => kfd3Reading(kfd3({ warmupStatements: 0 }))).toThrow(/does not count/);
    expect(() => kfd3Reading(kfd3({ headsReads: 0 }))).toThrow(/does not count/);
  });
});

describe('KFD4 large import', () => {
  const times = (n: number, ms: number) => Array.from({ length: n }, () => ms);

  it('passes with a p95 of at most 150 ms', () => {
    const r = kfd4Reading({ rows: 50_000, timesMs: [...times(24, 40), 900], allAnswers: 25 });
    expect(r).toMatchObject({ value: 40, pass: true });
    expect(r.detail).toContain('50000 new change-log rows');
  });

  it('fails with a p95 over 150 ms', () => {
    const r = kfd4Reading({ rows: 50_000, timesMs: [...times(23, 40), 151, 151], allAnswers: 25 });
    expect(r).toMatchObject({ value: 151, pass: false });
  });

  it('throws on too few rows or polls, or an answer that is not all', () => {
    expect(() => kfd4Reading({ rows: 49_999, timesMs: times(25, 1), allAnswers: 25 })).toThrow(
      /fewer than 50000/,
    );
    expect(() => kfd4Reading({ rows: 50_000, timesMs: times(19, 1), allAnswers: 19 })).toThrow(
      /fewer than 20/,
    );
    expect(() => kfd4Reading({ rows: 50_000, timesMs: times(25, 1), allAnswers: 24 })).toThrow(
      /not all/,
    );
  });
});

const kfd5 = (extra = {}) => ({
  requests: KFD5_REQUESTS,
  users: 50,
  spanMs: 9500,
  errors: 0,
  computations: 1,
  memoryRuns: KFD5_REQUESTS,
  other: { requests: 10, computations: 1, memoryRuns: 10, shared: 0 },
  ...extra,
});

describe('KFD5 shared totals', () => {
  it('passes with at most 3 computations and nothing shared', () => {
    const r = kfd5Reading(kfd5({ computations: 3 }));
    expect(r).toMatchObject({ value: 3, pass: true });
    expect(r.detail).toContain('50 users');
  });

  it('fails with 4 computations, or one answer shared with the other rule', () => {
    expect(kfd5Reading(kfd5({ computations: 4 })).pass).toBe(false);
    const other = { requests: 10, computations: 0, memoryRuns: 10, shared: 1 };
    expect(kfd5Reading(kfd5({ other })).pass).toBe(false);
  });

  it('throws when the run is smaller than stated or a request failed', () => {
    expect(() => kfd5Reading(kfd5({ requests: 499 }))).toThrow(/fewer than 500/);
    expect(() => kfd5Reading(kfd5({ users: 49 }))).toThrow(/fewer than 50/);
    expect(() => kfd5Reading(kfd5({ spanMs: 10_001 }))).toThrow(/not 10 s/);
    expect(() => kfd5Reading(kfd5({ errors: 1 }))).toThrow(/failed/);
    const other = { requests: 0, computations: 0, memoryRuns: 0, shared: 0 };
    expect(() => kfd5Reading(kfd5({ other }))).toThrow(/another rule/);
  });

  it('throws when a request computed its total past the memory (0 computations is no pass)', () => {
    expect(() => kfd5Reading(kfd5({ computations: 0, memoryRuns: 0 }))).toThrow(
      /reached the totals memory/,
    );
    expect(() => kfd5Reading(kfd5({ memoryRuns: KFD5_REQUESTS - 1 }))).toThrow(
      /reached the totals memory/,
    );
    const other = { requests: 10, computations: 0, memoryRuns: 9, shared: 0 };
    expect(() => kfd5Reading(kfd5({ other }))).toThrow(/reached the totals memory/);
  });
});

describe('the gate, the text and the result line', () => {
  const pass = { value: 0, pass: true, detail: '' };
  const missed = { value: 9, pass: false, detail: '' };

  it('exits 1 only with --gate and a missed reading', () => {
    expect(gateCode({ KFD1: pass, KFD2: missed }, ['node', 'feed.mjs'])).toBe(0);
    expect(gateCode({ KFD1: pass, KFD2: missed }, ['node', 'feed.mjs', '--gate'])).toBe(1);
    expect(gateCode({ KFD1: pass, KFD2: pass }, ['node', 'feed.mjs', '--gate'])).toBe(0);
  });

  it('names each reading in its log text and has a target for each', () => {
    expect(logText('KFD1', { value: 1.1 })).toBe(
      'p99 1.1 s from commit to the poll that named the change',
    );
    expect(logText('KFD4', { value: 12.5 })).toBe('p95 12.5 ms over 50,000 new rows');
    expect(Object.keys(TARGETS)).toEqual(['KFD1', 'KFD2', 'KFD3', 'KFD4', 'KFD5']);
  });

  it('reads the result line and nothing else', () => {
    expect(parseResult(`x\n${RESULT_PREFIX}{"a":1}\n`)).toEqual({ a: 1 });
    expect(parseResult('no result')).toBeNull();
    expect(parseResult(`${RESULT_PREFIX}{broken`)).toBeNull();
  });
});
