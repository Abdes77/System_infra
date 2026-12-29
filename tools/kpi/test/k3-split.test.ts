// tools/kpi/k3.mjs in the split layout (T02BS18): the KS2 row from the output of
// `pnpm db:online --target perf`, the reading of the harness's output, and the "not measured"
// path of the owner's rule of 9 December 2026 (K3 written as value null, pass false, detail
// `not measured: <reason>`, the same words in the log, exit 1).
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { NOT_MEASURED_LINE as HARNESS_LINE } from '../../perf/k3-run.ts';
import { MARKER_ID as MODEL_MARKER_ID } from '../../perf/model.ts';
import {
  ks2Row,
  LIST_P95_MAX_MS,
  MARKER_ID,
  NOT_MEASURED_LINE,
  readHarness,
  recordNotMeasured,
  splitLines,
  TOTAL_MAX_MS,
} from '../k3.mjs';
import { readKpi } from '../lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

const BIG = '0190f0a0-0000-7000-8000-00000000b16b';
const SMALL_1 = '0190f0a0-0000-7000-8000-000000000001';
const SMALL_2 = '0190f0a0-0000-7000-8000-000000000002';

/** An output of `pnpm db:online --target perf` as the step of T02BS07 logs it. */
const online = (bigMs: number, bigLock: number): string =>
  [
    '> erp@ db:online /repo',
    'online: running 0250_records_split',
    `records-split: tenant ${SMALL_1}: 200 rows in 140 ms, longest lock 3 ms, repaired 0`,
    `records-split: tenant ${BIG}: 2000000 rows in ${bigMs} ms, longest lock ${bigLock} ms, repaired 0`,
    `records-split: tenant ${SMALL_2}: 200 rows in 131 ms, longest lock 2 ms, repaired 0`,
    'records-split: database main: default split after walk 1',
    'records-split: done: 3 tenants, 2000400 rows in 500000 ms, longest lock 41 ms, repaired 0',
    'online: ok on erp_perf, 1 step(s) run, 4 already done',
  ].join('\n');

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'k3-split-test-'));
  mkdirSync(join(root, 'autobuild'));
  mkdirSync(join(root, 'docs'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const logLines = (): string[] =>
  readFileSync(join(root, 'docs', 'KPI_LOG.md'), 'utf8')
    .trimEnd()
    .split('\n');

describe('the KS2 row', () => {
  it('reads the big tenant line and counts the tenants moved', () => {
    expect(splitLines(online(754_321, 41))).toHaveLength(3);
    expect(ks2Row('2026-12-09', 'T02BS18', online(754_321, 41), BIG)).toBe(
      '| 2026-12-09 | T02BS18 | KS2 | split of 2000000 records in 12.6 min; longest lock 41 ms | target met; 3 tenants moved |',
    );
  });

  it('says target missed past 20 minutes or past a 500 ms lock', () => {
    expect(ks2Row('2026-12-09', 'x', online(20 * 60_000 + 1, 41), BIG)).toContain('target missed');
    expect(ks2Row('2026-12-09', 'x', online(1_000, 501), BIG)).toContain('target missed');
    expect(ks2Row('2026-12-09', 'x', online(20 * 60_000, 500), BIG)).toContain('target met');
  });

  it('is null when the output has no line for the big tenant (no split in this run)', () => {
    const again = 'online: ok on erp_perf, 0 step(s) run, 5 already done';
    expect(ks2Row('2026-12-09', 'x', again, BIG)).toBeNull();
    const smallOnly = online(1, 1)
      .split('\n')
      .filter((l) => !l.includes(BIG))
      .join('\n');
    expect(ks2Row('2026-12-09', 'x', smallOnly, BIG)).toBeNull();
  });
});

const result = (extra: Record<string, unknown> = {}) =>
  `K3_RESULT ${JSON.stringify({
    conditionApplied: true,
    listP95Ms: 30,
    totalMs: 700,
    records: 2_000_000,
    pageSize: 50,
    layout: 'split',
    index: { fields: 3, readyFields: 3, entries: 6_000_000, needed: 6_000_000 },
    list: {},
    totals: {},
    ...extra,
  })}`;

describe('what the harness said', () => {
  it('shares the marker id and the refusal line with tools/perf', () => {
    expect(MARKER_ID).toBe(MODEL_MARKER_ID);
    expect(NOT_MEASURED_LINE).toBe(HARNESS_LINE);
  });

  it('is a reading for a result in the split layout with a ready index', () => {
    const said = readHarness(`k3: noise\n${result()}\n`, 0, {});
    expect(said.kind).toBe('result');
  });

  it("is not measured when the harness refused by the owner's rule", () => {
    const said = readHarness(
      `${NOT_MEASURED_LINE}not measured: the big tenant is legacy, not split\n`,
      1,
      {},
    );
    expect(said).toEqual({
      kind: 'notMeasured',
      reason: 'not measured: the big tenant is legacy, not split',
    });
  });

  it('is not measured for a result without the split layout or a full ready index', () => {
    for (const extra of [
      { layout: 'legacy' },
      { layout: undefined },
      { index: undefined },
      { index: { fields: 3, readyFields: 2, entries: 6_000_000, needed: 6_000_000 } },
      { index: { fields: 3, readyFields: 3, entries: 5_999_999, needed: 6_000_000 } },
      { index: { fields: 0, readyFields: 0, entries: 0, needed: 0 } },
    ]) {
      expect(readHarness(result(extra), 0, {}).kind).toBe('notMeasured');
    }
  });

  it('is not measured with RECORD_INDEX=off, whatever the harness printed', () => {
    const said = readHarness(result(), 0, { RECORD_INDEX: 'off' });
    expect(said.kind).toBe('notMeasured');
    expect((said as { reason: string }).reason).toMatch(/^not measured: RECORD_INDEX=off/);
  });

  it('is no reading for a failed harness or an unreadable line', () => {
    expect(readHarness('', 1, {}).kind).toBe('noReading');
    expect(readHarness('nothing', 0, {}).kind).toBe('noReading');
    expect(readHarness('K3_RESULT {"listP95Ms":1}', 0, {}).kind).toBe('noReading');
  });
});

describe('a run that is not measured', () => {
  it('writes value null, pass false and the reason, logs it and exits 1', () => {
    const code = recordNotMeasured(
      root,
      '2026-12-09',
      'T02BS18',
      'not measured: 1 of the 3 indexed fields have no ready state row',
      ['node', 'k3.mjs'],
    );
    expect(code).toBe(1);
    expect(readKpi(root).K3).toEqual({
      value: null,
      target: 'list p95 <= 300 ms, grouped total <= 1000 ms',
      pass: false,
      detail: 'not measured: 1 of the 3 indexed fields have no ready state row',
    });
    expect(logLines()[2]).toBe(
      '| 2026-12-09 | T02BS18 | K3 | not measured: 1 of the 3 indexed fields have no ready state row | |',
    );
  });

  it('exits 1 with --gate too, and keeps the targets', () => {
    expect(recordNotMeasured(root, '2026-12-09', 'x', 'RECORD_INDEX=off', ['--gate'])).toBe(1);
    expect(readKpi(root).K3?.detail).toBe('not measured: RECORD_INDEX=off');
    expect(LIST_P95_MAX_MS).toBe(300);
    expect(TOTAL_MAX_MS).toBe(1000);
  });
});
