// Tests of the KI1 and KI2 measurements (tools/kpi/device.mjs): reading the result lines of the
// warm-start spec and of the `device.open` harness from recorded output, refusing a result that
// does not measure the target, judging each reading, the KPI_LOG row, the reading of a run with no
// result, and the exit code with and without `--gate`. Nothing is run here.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  exitCode,
  KI1_COMMAND,
  KI1_TARGET,
  KI2_COMMAND,
  KI2_TARGET,
  ki1Reading,
  ki1Refusal,
  ki2Reading,
  ki2Refusal,
  logLine,
  noReading,
  parseKi1,
  parseKi2,
  readingOf,
} from '../device.mjs';
import { record } from '../lib.mjs';

type Runs = { runs: number; medianMs: number; p95Ms: number; maxMs?: number };
type Ki1 = { rows: number; cold: Runs; warm: Runs };
type Ki2 = { calls: number; ids: number; types: number; p95Ms: number; medianMs: number };

const ki1 = (warm: Partial<Runs> = {}, cold: Partial<Runs> = {}, rows = 50): Ki1 => ({
  rows,
  cold: { runs: 15, medianMs: 640.2, p95Ms: 811.5, maxMs: 830, ...cold },
  warm: { runs: 15, medianMs: 310.4, p95Ms: 402.7, maxMs: 420, ...warm },
});
const ki2 = (over: Partial<Ki2> = {}): Ki2 => ({
  calls: 50,
  ids: 1000,
  types: 10,
  p95Ms: 99.9,
  medianMs: 76,
  ...over,
});

// What the two runs print, as recorded (Playwright's list reporter; Vitest's console block).
const playwrightOut = (r: Ki1) =>
  `Running 1 test using 1 worker\n\n[chromium] › e2e/perf/warm-start.spec.ts:105:1 › warm start\nKI1_RESULT ${JSON.stringify(r)}\n  ✓  1 [chromium] › e2e/perf/warm-start.spec.ts (1.9m)\n\n  1 passed (2.1m)\n`;
const vitestOut = (r: Ki2) =>
  ` RUN  v5.1.2 /repo\n\nstdout | packages/server/test/device/open-timing.ts > KI2: device.open\nKI2_RESULT ${JSON.stringify({ ...r, maxMs: 115.3, warmup: 5 })}\n\n Test Files  1 passed (1)\n`;

describe('KI1', () => {
  it('reads the result line out of the browser test output', () => {
    const r = ki1();
    expect(parseKi1(playwrightOut(r))).toEqual(r);
    expect(parseKi1('1 passed')).toBeNull();
    expect(parseKi1('KI1_RESULT not json')).toBeNull();
    expect(parseKi1('KI1_RESULT {"rows":50,"warm":{"runs":15}}')).toBeNull();
    expect(parseKi1(`KI1_RESULT ${JSON.stringify({ ...r, cold: undefined })}`)).toBeNull();
  });

  it('takes the warm p95 as the value and passes on both conditions', () => {
    const reading = ki1Reading(ki1());
    expect(reading).toMatchObject({ value: 402.7, target: KI1_TARGET, pass: true });
    expect(reading.detail).toContain('warm median 310.4 ms');
    expect(reading.detail).toContain('cold median 640.2 ms');
    expect(reading.detail).toContain('warm/cold median 0.48');
    expect(reading.detail).toContain('15 warm and 15 cold runs, 50 rows');
    // At the limits.
    expect(ki1Reading(ki1({ p95Ms: 1000, medianMs: 600 }, { medianMs: 1000 })).pass).toBe(true);
  });

  it('misses with a warm p95 above 1,000 ms', () => {
    expect(ki1Reading(ki1({ p95Ms: 1000.1 }))).toMatchObject({ value: 1000.1, pass: false });
  });

  it('misses with a warm median above 60 % of the cold median, however fast', () => {
    const reading = ki1Reading(ki1({ medianMs: 61, p95Ms: 70 }, { medianMs: 100 }));
    expect(reading).toMatchObject({ value: 70, pass: false });
    expect(reading.detail).toContain('warm/cold median 0.61');
  });

  it('judges the exact ratio of the medians, not the rounded one', () => {
    // 60.4 % rounds to 0.6 but is above the limit.
    const reading = ki1Reading(ki1({ medianMs: 60.4, p95Ms: 70 }, { medianMs: 100 }));
    expect(reading).toMatchObject({ value: 70, pass: false });
    expect(reading.detail).toContain('warm/cold median 0.6 ');
  });

  it('refuses a page that is not 50 rows, or too few runs', () => {
    expect(ki1Refusal(ki1())).toBeNull();
    expect(ki1Refusal(ki1({}, {}, 30))).toMatch(/30 rows, not 50/);
    expect(ki1Refusal(ki1({ runs: 14 }))).toMatch(/14 warm runs, fewer than 15/);
    expect(ki1Refusal(ki1({}, { runs: 3 }))).toMatch(/3 cold runs/);
    expect(ki1Refusal(ki1({}, { medianMs: 0 }))).toMatch(/cold median/);
  });

  it('runs the one spec on the production build, with nothing filtered', () => {
    expect(KI1_COMMAND).toEqual([
      'exec',
      'playwright',
      'test',
      '--config',
      'playwright.perf.config.ts',
      'e2e/perf/warm-start.spec.ts',
      '--trace',
      'off',
    ]);
    expect(KI1_COMMAND.join(' ')).not.toMatch(/--grep|--retries|--repeat/);
  });
});

describe('KI2', () => {
  it('reads the result line out of the harness output', () => {
    const r = ki2();
    expect(parseKi2(vitestOut(r))).toEqual({ ...r, maxMs: 115.3, warmup: 5 });
    expect(parseKi2('Test Files 1 passed')).toBeNull();
    expect(parseKi2('KI2_RESULT {')).toBeNull();
    expect(parseKi2('KI2_RESULT {"calls":50,"ids":1000,"types":10}')).toBeNull();
  });

  it('takes the p95 and passes at most 250 ms', () => {
    const reading = ki2Reading(ki2());
    expect(reading).toMatchObject({ value: 99.9, target: KI2_TARGET, pass: true });
    expect(reading.detail).toContain('median 76 ms over 50 calls');
    expect(reading.detail).toContain('1000 ids over 10 types');
    expect(ki2Reading(ki2({ p95Ms: 250 })).pass).toBe(true);
    expect(ki2Reading(ki2({ p95Ms: 250.1 }))).toMatchObject({ value: 250.1, pass: false });
  });

  it('refuses fewer calls, another number of ids or types', () => {
    expect(ki2Refusal(ki2())).toBeNull();
    expect(ki2Refusal(ki2({ calls: 49 }))).toMatch(/49 calls, fewer than 50/);
    expect(ki2Refusal(ki2({ ids: 999 }))).toMatch(/999 ids, not 1000/);
    expect(ki2Refusal(ki2({ types: 9 }))).toMatch(/9 types, not 10/);
  });

  it('runs the harness with its own Vitest configuration', () => {
    expect(KI2_COMMAND).toEqual([
      'exec',
      'vitest',
      'run',
      '--config',
      'tools/kpi/ki2.vitest.config.mjs',
    ]);
  });
});

describe('a run and its record', () => {
  const ki2Kpi = { parse: parseKi2, refusal: ki2Refusal, reading: ki2Reading, target: KI2_TARGET };
  const ki1Kpi = { parse: parseKi1, refusal: ki1Refusal, reading: ki1Reading, target: KI1_TARGET };

  it('judges a run with a result line', () => {
    expect(readingOf(vitestOut(ki2()), 0, ki2Kpi)).toMatchObject({ value: 99.9, pass: true });
    expect(readingOf(playwrightOut(ki1()), 0, ki1Kpi)).toMatchObject({ value: 402.7, pass: true });
  });

  it('records no value for a run without a result line, a failed run or a refused result', () => {
    expect(readingOf('1 passed', 0, ki2Kpi)).toEqual({
      value: null,
      target: KI2_TARGET,
      pass: false,
      detail: 'no reading: no result line',
    });
    expect(readingOf(playwrightOut(ki1()), 1, ki1Kpi)).toMatchObject({
      value: null,
      pass: false,
      detail: 'no reading: the run failed (exit 1)',
    });
    expect(readingOf(playwrightOut(ki1({ runs: 2 })), 0, ki1Kpi)).toMatchObject({
      value: null,
      detail: expect.stringContaining('2 warm runs'),
    });
  });

  it('writes a KPI_LOG row in the table format', () => {
    const met = logLine('2026-12-09', 'T13AS10', 'KI1', ki1Reading(ki1()));
    expect(met).toMatch(
      /^\| 2026-12-09 \| T13AS10 \| KI1 \| warm p95 402\.7 ms \| target met; warm p95 402\.7 ms, .* \|$/,
    );
    expect(met.split('|').slice(1, -1)).toHaveLength(5);
    const missed = logLine('2026-12-09', 'T13AS11', 'KI2', ki2Reading(ki2({ p95Ms: 300 })));
    expect(missed).toMatch(/^\| 2026-12-09 \| T13AS11 \| KI2 \| p95 300 ms \| target missed; /);
    const none = logLine('2026-12-09', 'T13AS10', 'KI2', noReading(KI2_TARGET, 'no result line'));
    expect(none).toBe(
      '| 2026-12-09 | T13AS10 | KI2 | none | no reading; no reading: no result line |',
    );
  });

  it('writes both readings to kpi.json with their targets', () => {
    const root = mkdtempSync(join(tmpdir(), 'kpi-device-'));
    record('KI1', ki1Reading(ki1()), ['node', 'device.mjs'], root);
    record('KI2', noReading(KI2_TARGET, 'no result line'), ['node', 'device.mjs'], root);
    const kpi = JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8'));
    expect(kpi.KI1).toMatchObject({ value: 402.7, target: KI1_TARGET, pass: true });
    expect(kpi.KI2).toEqual({
      value: null,
      target: KI2_TARGET,
      pass: false,
      detail: 'no reading: no result line',
    });
  });

  it('exits 1 for a missing reading; with --gate also for a miss', () => {
    const met = [ki1Reading(ki1()), ki2Reading(ki2())];
    const missed = [ki1Reading(ki1({ p95Ms: 1200 })), ki2Reading(ki2())];
    const none = [ki1Reading(ki1()), noReading(KI2_TARGET, 'no result line')];
    expect(exitCode(met, ['node', 'device.mjs'])).toBe(0);
    expect(exitCode(met, ['node', 'device.mjs', '--gate'])).toBe(0);
    expect(exitCode(missed, ['node', 'device.mjs'])).toBe(0);
    expect(exitCode(missed, ['node', 'device.mjs', '--gate'])).toBe(1);
    expect(exitCode(none, ['node', 'device.mjs'])).toBe(1);
    expect(exitCode(none, ['node', 'device.mjs', '--gate'])).toBe(1);
  });
});
