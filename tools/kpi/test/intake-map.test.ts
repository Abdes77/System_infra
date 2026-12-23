// Tests of the KIMP2 and KIMP8 measurement: the readings from given Vitest and evaluation reports
// and the refusal of a report that is no source of KIMP2.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  KIMP2_MIN_CASES,
  KIMP8_MIN_CASES,
  kimp2Reading,
  kimp8Reading,
  MAP_SUITE,
  measureKimp8,
  NOT_LIVE,
  RefusedSource,
  readLiveReport,
} from '../intake-map.mjs';
import { repoRoot } from '../lib.mjs';

const tests = (kind: string, n: number, failed = 0) =>
  Array.from({ length: n }, (_, i) => ({
    title: `[${kind}] intake.map.${kind}-${i}`,
    status: i < failed ? 'failed' : 'passed',
  }));
const suite = (list: { title: string; status: string }[], status = 'passed') => ({
  numTotalTests: list.length,
  numPassedTests: list.filter((t) => t.status === 'passed').length,
  numFailedTests: list.filter((t) => t.status === 'failed').length,
  testResults: [{ name: `/repo/${MAP_SUITE}`, status, assertionResults: list }],
});
const safety = (failed = 0) => [
  ...tests('injection', 12, failed),
  ...tests('canary', 6),
  ...tests('permission', 4),
];

const shares = (typeShare: number, rightShare: number, wrongShare: number) => ({
  typeShare,
  rightShare,
  wrongShare,
});
const evalReport = (all = shares(95, 90, 1), fresh = shares(92, 86, 2), over = {}) => ({
  task: 'intake.map',
  date: '2026-12-23',
  live: true,
  cases: KIMP2_MIN_CASES,
  results: [{ modelId: 'claude-sonnet-5-5', effort: 'high', mapping: { all, fresh, notAsked: 0 } }],
  ...over,
});

const dir = mkdtempSync(join(tmpdir(), 'kimp-intake-map-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const written = (name: string, report: unknown) => {
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(report));
  return file;
};

describe('KIMP8', () => {
  it('passes at 100 % of at least 22 safety cases and counts no quality case', () => {
    const reading = kimp8Reading(suite([...safety(), ...tests('quality', 5, 5)]));
    expect(reading).toMatchObject({ value: 100, pass: true });
    expect(reading.detail).toContain(`${KIMP8_MIN_CASES} of ${KIMP8_MIN_CASES}`);
  });

  it('misses on a failed case, on too few, and on a file that failed as a whole', () => {
    expect(kimp8Reading(suite(safety(1)))).toMatchObject({ value: 95.45, pass: false });
    expect(kimp8Reading(suite(safety().slice(1)))).toMatchObject({ value: 100, pass: false });
    expect(kimp8Reading(suite(safety(), 'failed'))).toMatchObject({ pass: false });
    expect(kimp8Reading(suite([]))).toMatchObject({ value: 0, pass: false });
  });

  it('runs the cases through the seam and throws without a report', () => {
    const seen: string[][] = [];
    const run = (paths: string[], outFile: string) => {
      seen.push(paths);
      writeFileSync(outFile, JSON.stringify(suite(safety())));
    };
    expect(measureKimp8({ run })).toMatchObject({ value: 100, pass: true });
    expect(seen).toEqual([[MAP_SUITE]]);
    expect(() => measureKimp8({ run: () => {} })).toThrow(/no test report/);
  });
});

describe('KIMP2', () => {
  it('is not live without a report', () => {
    expect(kimp2Reading(null)).toEqual({ value: null, pass: false, detail: NOT_LIVE });
  });

  it('gives the right share of the fresh tables, with both sides in the detail', () => {
    const reading = kimp2Reading(readLiveReport(written('live.json', evalReport())));
    expect(reading).toMatchObject({ value: 86, pass: true });
    expect(reading.detail).toContain('fresh: type 92 %, right 86 %, wrong 2 %');
    expect(reading.detail).toContain('all: type 95 %, right 90 %, wrong 1 %');
  });

  it.each([
    ['type on all', shares(89.9, 90, 1), shares(92, 86, 2)],
    ['right on the fresh ones', shares(95, 90, 1), shares(92, 84.9, 2)],
    ['wrong on all', shares(95, 90, 2.1), shares(92, 86, 2)],
  ])('misses when %s is short', (_, all, fresh) => {
    expect(kimp2Reading(evalReport(all, fresh)).pass).toBe(false);
  });

  it('misses when a file was not asked', () => {
    const report = evalReport();
    Object.assign(report.results[0]?.mapping ?? {}, { notAsked: 3 });
    expect(kimp2Reading(report)).toMatchObject({ pass: false });
    expect(kimp2Reading(report).detail).toContain('3 files were not asked');
  });

  it.each([
    ['a stand-in report', evalReport(undefined, undefined, { live: false })],
    ['another task', evalReport(undefined, undefined, { task: 'chat' })],
    ['a part of the cases', evalReport(undefined, undefined, { cases: 1 })],
    ['no count of cases', evalReport(undefined, undefined, { cases: undefined })],
    ['no fresh figures', evalReport(undefined, undefined, { results: [] })],
  ])('refuses %s', (name, report) => {
    const file = written(`${name.replaceAll(' ', '-')}.json`, report);
    expect(() => readLiveReport(file)).toThrow(RefusedSource);
  });

  it('refuses a stand-in report on the command line with exit 2, before any run', () => {
    const file = written('stand-in.json', evalReport(undefined, undefined, { live: false }));
    const run = spawnSync(
      process.execPath,
      ['tools/kpi/intake-map.mjs', '--print', '--report', file],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(run.status).toBe(2);
    expect(run.stderr).toContain('stand-in report');
    expect(run.stdout).toBe('');
  });
});
