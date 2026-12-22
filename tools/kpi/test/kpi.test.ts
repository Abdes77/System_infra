// Tests of the KPI measurement skeleton: the flags of validate.mjs, the readings, isBuilt,
// if-built.mjs, the suite runner and the kpi-log check. Every file is in a temporary folder.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withConn } from '../../../packages/db/src/testing.ts';
import { TEST_LOCKS } from '../../db/lib.mjs';
import { ifBuilt } from '../if-built.mjs';
import { isBuilt, readKpi, repoRoot, writeReading } from '../lib.mjs';
import { runSuite } from '../suite.mjs';
import { validate } from '../validate.mjs';

type Entries = Record<string, Record<string, unknown>>;
const ids = ['K1', 'K2', 'K3', 'K4', 'K5', 'K6', 'K7'];
let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kpi-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const kpiFile = () => join(root, 'autobuild', 'kpi.json');
const writeKpi = (kpi: unknown) => {
  mkdirSync(join(root, 'autobuild'), { recursive: true });
  writeFileSync(kpiFile(), JSON.stringify(kpi));
};
const writeState = (steps: Record<string, { status: string }>) => {
  mkdirSync(join(root, 'autobuild'), { recursive: true });
  writeFileSync(join(root, 'autobuild', 'state.json'), JSON.stringify({ steps }));
};

// The skeleton: all seven readings null, not measured, no notBuilt.
const skeleton = () =>
  Object.fromEntries(
    ids.map((id) => [
      id,
      { value: null, target: `t-${id}`, pass: false, detail: 'not measured yet' },
    ]),
  );

describe('validate flags', () => {
  it('accepts the skeleton with no flags', () => {
    expect(validate([], skeleton())).toEqual([]);
  });

  it('rejects a file without all seven KPIs or without value, target and pass', () => {
    const missing = skeleton() as Entries;
    delete missing.K7;
    expect(validate([], missing)).toContain('K7 is missing');
    const bare = { ...skeleton(), K2: { value: null, target: 't' } };
    expect(validate([], bare)).toContain('K2 has no pass');
  });

  it('--complete, --has, --pass and --reported fail on the skeleton', () => {
    expect(validate(['--complete'], skeleton()).length).toBeGreaterThan(0);
    expect(validate(['--reported'], skeleton()).length).toBeGreaterThan(0);
    expect(validate(['--reported', 'K1'], skeleton()).length).toBeGreaterThan(0);
    expect(validate(['--pass', 'K1'], skeleton()).length).toBeGreaterThan(0);
    expect(validate(['--has', 'K1'], skeleton()).length).toBeGreaterThan(0);
  });

  it('--has and --pass pass for a measured, passing reading', () => {
    const kpi = { ...skeleton(), K1: { value: 0, target: 't', pass: true } };
    expect(validate(['--has', 'K1'], kpi)).toEqual([]);
    expect(validate(['--pass', 'K1'], kpi)).toEqual([]);
    const failing = { ...skeleton(), K1: { value: 3, target: 't', pass: false } };
    expect(validate(['--has', 'K1'], failing)).toEqual([]);
    expect(validate(['--pass', 'K1'], failing)).not.toEqual([]);
  });

  it('--complete fails on any null value and passes when all are measured', () => {
    const measured = Object.fromEntries(
      ids.map((id) => [id, { value: 1, target: 't', pass: true }]),
    );
    expect(validate(['--complete'], measured)).toEqual([]);
    expect(
      validate(['--complete'], { ...measured, K4: { value: null, target: 't', pass: false } }),
    ).not.toEqual([]);
  });

  it('--reported allows null only with notBuilt, for all or the named KPI', () => {
    const reported = Object.fromEntries(
      ids.map((id) => [id, { value: null, target: 't', pass: false, notBuilt: 'S030' }]),
    );
    expect(validate(['--reported'], reported)).toEqual([]);
    expect(validate(['--reported', 'K5'], reported)).toEqual([]);
    const oneUnreported = { ...reported, K5: { value: null, target: 't', pass: false } };
    expect(validate(['--reported', 'K5'], oneUnreported)).not.toEqual([]);
    expect(validate(['--reported', 'K1'], oneUnreported)).toEqual([]);
    expect(validate(['--reported'], oneUnreported)).not.toEqual([]);
  });

  it('rejects an unknown flag or KPI id', () => {
    expect(validate(['--nope'], skeleton())).toEqual(['unknown argument --nope']);
    expect(validate(['--has', 'K9'], skeleton())).toEqual(['K9 is not a KPI']);
  });
});

describe('writeReading', () => {
  it('merges one entry and keeps the others, including notBuilt', () => {
    writeKpi(skeleton());
    writeReading('K3', { value: 12, pass: true, detail: 'ok' }, root);
    writeReading('K4', { value: null, pass: false, notBuilt: 'S040' }, root);
    const kpi = readKpi(root) as Entries;
    expect(kpi.K3).toEqual({
      value: 12,
      target: 'list p95 <= 300 ms, grouped total <= 1000 ms',
      pass: true,
      detail: 'ok',
    });
    expect(kpi.K4).toEqual({
      value: null,
      target: '0 failed of >= 5000; 0 jobs lost or run twice',
      pass: false,
      notBuilt: 'S040',
    });
    expect(kpi.K1.detail).toBe('not measured yet');
    expect(Object.keys(kpi)).toEqual(ids);
  });

  it('creates the file when it is missing', () => {
    writeReading('K7', { value: 1, pass: true }, root);
    expect(Object.keys(readKpi(root))).toEqual(['K7']);
  });
});

describe('isBuilt', () => {
  it('is true for a done step and false for a blocked one', () => {
    writeState({ S010: { status: 'done' }, S011: { status: 'blocked' } });
    expect(isBuilt('S010', root)).toBe(true);
    expect(isBuilt('S011', root)).toBe(false);
  });

  it('is true for a done rescue replacement such as S025a', () => {
    writeState({ S025a: { status: 'done' }, S026: { status: 'todo' } });
    expect(isBuilt('S025', root)).toBe(true);
    expect(isBuilt('S026', root)).toBe(false);
    expect(isBuilt('S02', root)).toBe(false);
  });

  it('is true for a step done in a finished run kept under autobuild/archive', () => {
    writeState({ P01S01: { status: 'done' } });
    mkdirSync(join(root, 'autobuild', 'archive', 'mvp'), { recursive: true });
    writeFileSync(
      join(root, 'autobuild', 'archive', 'mvp', 'state.json'),
      JSON.stringify({ steps: { S010: { status: 'done' }, S011: { status: 'blocked' } } }),
    );
    mkdirSync(join(root, 'autobuild', 'archive', 'empty'), { recursive: true });
    expect(isBuilt('S010', root)).toBe(true);
    expect(isBuilt('S011', root)).toBe(false);
    expect(isBuilt('P01S01', root)).toBe(true);
  });

  it('is false for a blocked rescue and when there is no state file', () => {
    writeState({ S025a: { status: 'blocked' } });
    expect(isBuilt('S025', root)).toBe(false);
    expect(isBuilt('S099', join(root, 'missing'))).toBe(false);
  });
});

describe('if-built', () => {
  it('writes a null reading with notBuilt when the step is not built', () => {
    writeState({ S030: { status: 'todo' } });
    let called = false;
    const code = ifBuilt('K4', 'S030', {
      root,
      run: () => {
        called = true;
        return 0;
      },
    });
    expect(code).toBe(0);
    expect(called).toBe(false);
    const entry = (readKpi(root) as Entries).K4;
    expect(entry).toMatchObject({ value: null, pass: false, notBuilt: 'S030' });
  });

  it('passes on the exit code of the measurement when the step is built', () => {
    writeState({ S031a: { status: 'done' } });
    const seen: string[] = [];
    const code = ifBuilt('K2', 'S031', {
      root,
      run: (kpi) => {
        seen.push(kpi);
        return 7;
      },
    });
    expect(code).toBe(7);
    expect(seen).toEqual(['K2']);
    expect(existsKpi()).toBe(false);
  });

  it('rejects an unknown KPI', () => {
    expect(() => ifBuilt('K8', 'S001', { root, run: () => 0 })).toThrow('not a KPI');
  });

  function existsKpi() {
    try {
      readFileSync(kpiFile());
      return true;
    } catch {
      return false;
    }
  }
});

describe('runSuite', () => {
  const report = (total: number, passed: number, failed: number) => ({
    numTotalTests: total,
    numPassedTests: passed,
    numFailedTests: failed,
  });
  const fakeRun = (body: object) => (_paths: string[], outFile: string) => {
    writeFileSync(outFile, JSON.stringify(body));
  };
  // The real suite is a Vitest process of its own, with its global setup: it runs once, when
  // the file starts, and its case reads the summary. That setup also deletes the closed test
  // tenants past its cutoffs unless another process holds the delete lock (`TEST_LOCKS`); the
  // delete is not this test's subject, and the connection pools it opens keep the nested Vitest
  // from exiting for its 10 s close limit. The lock is held here while the suite runs (or is found
  // held by a delete already running), so the nested setup skips the delete as it does beside any
  // other one.
  let real: ReturnType<typeof runSuite>;
  beforeAll(async () => {
    const key = [TEST_LOCKS.namespace, TEST_LOCKS.delete];
    await withConn('migrator', 'platform', async (c) => {
      const [lock] = await c.query('select pg_try_advisory_lock($1, $2) as got', key);
      try {
        real = runSuite(['tools/test/sample.test.ts'], { minCases: 1 });
      } finally {
        if (lock?.got) await c.query('select pg_advisory_unlock($1, $2)', key);
      }
    });
  });

  it('returns the summary of the Vitest JSON report, failures included', () => {
    const summary = runSuite(['tools/x.test.ts'], { run: fakeRun(report(10, 8, 2)) });
    expect(summary).toEqual({ total: 10, passed: 8, failed: 2 });
  });

  it('throws when fewer cases ran than minCases', () => {
    expect(() => runSuite([], { minCases: 40, run: fakeRun(report(39, 39, 0)) })).toThrow(
      '39 cases ran, at least 40 required',
    );
  });

  it('throws when no report was written', () => {
    expect(() => runSuite(['x'], { run: () => undefined })).toThrow('no test report');
  });

  it('runs the real contract suite on the sample test', () => {
    const summary = real;
    expect(summary.total).toBeGreaterThanOrEqual(1);
    expect(summary.failed).toBe(0);
  });
});

describe('kpi-log check', () => {
  const check = (id: string, dir: string) =>
    spawnSync('node', [join(repoRoot, 'tools', 'checks', 'kpi-log.mjs'), id, dir], {
      encoding: 'utf8',
    });

  it('fails without a row for the KPI and passes with one', () => {
    mkdirSync(join(root, 'docs'), { recursive: true });
    writeFileSync(
      join(root, 'docs', 'KPI_LOG.md'),
      '# KPI log\n\n| Date | Step | KPI | Reading | Note |\n| --- | --- | --- | --- | --- |\n| 2026-12-05 | S010 | K2 | 100% | ok |\n',
    );
    expect(check('K1', root).status).toBe(1);
    expect(check('K2', root).status).toBe(0);
  });

  it('fails when the log file is missing', () => {
    expect(check('K2', root).status).toBe(1);
  });
});
