// Tests of the K4 measurement: reading the rehearsal's result line and judging the target (0
// failed requests of at least 5,000, an old browser session that kept working, no job lost or
// run twice, and rows written by the online steps 0300 and 0301 under load). The rehearsal
// itself (`pnpm rehearse:upgrade`) is not run here.
import { describe, expect, it } from 'vitest';
// TK4S03: `k4.k4Row` writes the K4 row of docs/KPI_LOG.md.
import * as k4 from '../k4.mjs';
import { k4Reading, onlineRowsOf, parseResult } from '../k4.mjs';

const line = (r: object) => `rehearse: totals\nK4_RESULT ${JSON.stringify(r)}\n`;
const jobs = { events: 900, lost: 0, twice: 0 };
const online = { rows: { '0300_record_versions': 120, '0301_record_links': 85 }, ms: 4200 };
const ok = { failed: 0, total: 5400, oldSession: true, jobs, online };

describe('K4', () => {
  it('reads the result line out of the rehearsal output', () => {
    const r = { ...ok, rate: 60 };
    expect(parseResult(line(r))).toMatchObject(r);
    expect(parseResult('nothing here')).toBeNull();
    expect(parseResult('K4_RESULT not json')).toBeNull();
    expect(parseResult(line({ failed: 0, total: 5400 }))).toBeNull();
  });

  it('refuses a result line without jobs or with incomplete job counts', () => {
    expect(parseResult(line({ failed: 0, total: 5400, oldSession: true }))).toBeNull();
    expect(parseResult(line({ ...ok, jobs: null }))).toBeNull();
    expect(parseResult(line({ ...ok, jobs: { events: 900, lost: 0 } }))).toBeNull();
    expect(parseResult(line({ ...ok, jobs: { events: 900, twice: 0 } }))).toBeNull();
    expect(parseResult(line({ ...ok, jobs: { lost: 0, twice: 0 } }))).toBeNull();
    expect(parseResult(line({ ...ok, jobs: { ...jobs, lost: '0' } }))).toBeNull();
  });

  it('passes only with no failed request and a working old session', () => {
    expect(k4Reading(ok)).toMatchObject({ value: 0, pass: true });
    expect(k4Reading({ ...ok, failed: 1 })).toMatchObject({ value: 1, pass: false });
    expect(k4Reading({ ...ok, oldSession: false }).pass).toBe(false);
  });

  it('fails on a job lost or run twice, and names the three numbers', () => {
    expect(k4Reading({ ...ok, jobs: { ...jobs, lost: 1 } }).pass).toBe(false);
    expect(k4Reading({ ...ok, jobs: { ...jobs, twice: 1 } }).pass).toBe(false);
    const reading = k4Reading(ok);
    expect(reading.pass).toBe(true);
    expect(reading.detail).toContain('900 events counted, 0 lost, 0 run twice');
    expect(k4Reading({ ...ok, jobs: { events: 7, lost: 2, twice: 3 } }).detail).toContain(
      '7 events counted, 2 lost, 3 run twice',
    );
  });

  it('names the migrations the rehearsal held to step 4 and applied under load (T06BS07a)', () => {
    const files = ['platform/0640_billing_plans.sql', 'platform/0641_billing_state.sql'];
    const held = { base: 'abcdef0123456789abcdef0123456789abcdef01', files };
    const reading = k4Reading({ ...ok, held });
    expect(reading.pass).toBe(true);
    expect(reading.detail).toContain(
      'migrations held to step 4 and applied under load: platform/0640_billing_plans.sql, platform/0641_billing_state.sql (release before: main at abcdef012345)',
    );
    // Nothing held (on main): the detail of before.
    expect(k4Reading({ ...ok, held: { base: held.base, files: [] } }).detail).toBe(
      k4Reading(ok).detail,
    );
    expect(k4Reading(ok).detail).not.toContain('held');
  });

  it('names the rows each online step wrote under load and fails when either wrote none', () => {
    const reading = k4Reading(ok);
    expect(reading.pass).toBe(true);
    expect(reading.detail).toContain(
      'online steps under load: 0300_record_versions 120 rows, 0301_record_links 85 rows',
    );
    const none = (step: string) => ({
      ...ok,
      online: { ...online, rows: { ...online.rows, [step]: 0 } },
    });
    expect(k4Reading(none('0300_record_versions')).pass).toBe(false);
    expect(k4Reading(none('0301_record_links')).pass).toBe(false);
    expect(k4Reading(none('0301_record_links')).detail).toContain('0301_record_links 0 rows');
    // A result without the online steps (a rehearsal before T03S11) misses the target.
    const { online: _, ...before } = ok;
    expect(parseResult(line(before))).toMatchObject(before);
    expect(k4Reading(before).pass).toBe(false);
    expect(onlineRowsOf(before)).toEqual({ '0300_record_versions': 0, '0301_record_links': 0 });
    expect(onlineRowsOf({ online: { rows: { '0300_record_versions': '5' } } })).toEqual({
      '0300_record_versions': 0,
      '0301_record_links': 0,
    });
  });

  it('refuses a reading over fewer than 5,000 requests', () => {
    expect(() => k4Reading({ ...ok, total: 4999 })).toThrow(/fewer than 5000/);
  });

  it('writes the request latency and the time the queue took to empty into the log row', () => {
    const result = {
      ...ok,
      latencyMs: { p50: 1446.4, p95: 3210 },
      jobs: { ...jobs, settleMs: 12_300 },
    };
    const row = k4.k4Row(result, k4Reading(result), {
      date: '2026-12-09',
      step: 'TK4S03',
      note: 'builder trial',
    });
    expect(row).toBe(
      '| 2026-12-09 | TK4S03 | K4 | 0 failed of 5400; old session worked; jobs 900 events, 0 lost, ' +
        '0 twice; 0300_record_versions 120 rows, 0301_record_links 85 rows; latency p50 1446 ms, p95 3210 ms; queue empty after 13 s | target met; ' +
        'pnpm rehearse:upgrade; builder trial |',
    );
  });

  it('marks a missing latency or queue time with ? and keeps the pass rule', () => {
    const missed = { ...ok, failed: 2 };
    const row = k4.k4Row(missed, k4Reading(missed), { date: '2026-12-09', step: 'S083' });
    expect(row).toContain('latency p50 ? ms, p95 ? ms; queue empty after ? s');
    expect(row).toContain('| target missed; pnpm rehearse:upgrade |');
    expect(
      k4.k4Row({ ...ok, jobs: { ...jobs, settleMs: 0 } }, k4Reading(ok), { date: 'd', step: 's' }),
    ).toContain('queue empty after 0 s');
  });

  it('does not call a queue empty that still held pointers or jobs when the wait ran out', () => {
    // The rehearsal waits at most 90 s; `left` is what was still due or queued after the wait.
    const at = { date: '2026-12-09', step: 'TK4S03' };
    const stuck = {
      ...ok,
      latencyMs: { p50: 8400, p95: 11_200 },
      jobs: {
        events: 1729,
        lost: 120,
        twice: 0,
        settleMs: 90_412,
        left: { pointers: 2, jobs: 60 },
      },
    };
    const row = k4.k4Row(stuck, k4Reading(stuck), at);
    expect(row).toBe(
      '| 2026-12-09 | TK4S03 | K4 | 0 failed of 5400; old session worked; jobs 1729 events, ' +
        '120 lost, 0 twice; 0300_record_versions 120 rows, 0301_record_links 85 rows; latency p50 8400 ms, p95 11200 ms; queue not empty after 91 s ' +
        '(62 left) | target missed; pnpm rehearse:upgrade |',
    );
    // No emptying time is named, so a check that reads `queue empty after <n> s` finds none.
    expect(row).not.toMatch(/queue empty after/);
    // A queue that emptied, with or without `left` in the result, keeps the row as it was.
    const emptied = { ...ok, jobs: { ...jobs, settleMs: 2100, left: { pointers: 0, jobs: 0 } } };
    expect(k4.k4Row(emptied, k4Reading(emptied), at)).toContain('; queue empty after 3 s |');
    const noLeft = { ...ok, jobs: { ...jobs, settleMs: 2100 } };
    expect(k4.k4Row(noLeft, k4Reading(noLeft), at)).toContain('; queue empty after 3 s |');
  });
});
