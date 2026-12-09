// Tests of the K4 measurement: reading the rehearsal's result line and judging the target (0
// failed requests of at least 5,000, an old browser session that kept working, no job lost or
// run twice, and rows written by the online steps 0300 and 0301 under load). The rehearsal
// itself (`pnpm rehearse:upgrade`) is not run here.
import { describe, expect, it } from 'vitest';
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
});
