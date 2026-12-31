// Tests of `pnpm kpi:lifecycle` (KL3, KL4, KL5) that need no database: its options, the reading of
// the result lines, the results it refuses to record, the verdicts, the log rows, the exit code and
// the names its cleanup removes; and, of the harness, the reader of an export file and the
// comparison of its counts. The measurements themselves are not run here.

import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, restoreProcessEnv } from '../../../packages/db/src/testing.ts';
import { tarEnd, tarEntry } from '../../../packages/server-admin/src/lifecycle/tar.ts';
import { countDifferences, readArchive, TICK_BUDGET_MS } from '../../perf/lifecycle-run.ts';
import { tenantArgs } from '../../perf/seed.ts';
import { kl5Row } from '../../rehearse/lib.mjs';
import {
  CLEANUP_SQL,
  DELETE_TENANT,
  EXPORT_TENANT,
  exitCodeOf,
  KL3,
  KL3_TARGET,
  KL4,
  KL4_TARGET,
  kl3Reading,
  kl3Refusal,
  kl4Reading,
  kl4Refusal,
  kl5Reading,
  kl5Refusal,
  lifecycleRow,
  OPERATION_REASON,
  parseArgs,
  RECORD_IDS,
  resultOf,
} from '../lifecycle.mjs';
import { KPIS as LIMITS_KPIS } from '../limits.mjs';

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

const page = (p95Ms: number, runs = 200) => ({ p95Ms, maxMs: p95Ms + 10, runs });

const kl3 = (over: Record<string, unknown> = {}) => ({
  records: 100_000,
  indexedFields: 3,
  deleted: { records: 100_000, entries: 300_000, left: 0 },
  durationMs: 20_000,
  ticks: 2,
  tickMs: [15_000, 5_000],
  phases: {
    check: { ms: 10, transactions: 5, maxMs: 3 },
    purge: { ms: 19_000, transactions: 900, maxMs: 80 },
  },
  batches: { count: 402, ...page(40, 402) },
  maxTransactionMs: 80,
  transactions: 905,
  listP95Ms: 60,
  list: { 'page 1': page(50), 'page 21': page(60) },
  alone: { 'page 1': page(20), 'page 21': page(25) },
  ...over,
});

const kl4 = (over: Record<string, unknown> = {}) => ({
  records: 2_000_000,
  snapshot: 'live',
  slices: 2,
  budgetMs: 20_000,
  maxSliceMs: 13_000,
  maxPeakMb: 120,
  startMb: 180,
  durationMs: 25_000,
  wallMs: 30_000,
  bytes: 200 * 1024 * 1024,
  tables: 150,
  differences: [],
  sliceMs: [13_000, 12_000],
  peakMb: [120, 100],
  ...over,
});

const kl5 = (over: Record<string, unknown> = {}) => ({
  requests: 6000,
  failed: 0,
  archiveMs: 20_000,
  dropMs: 3000,
  saveMaxMsDuringDrop: 200,
  savesDuringDrop: 30,
  auditReadMaxMsDuringDrop: 90,
  auditReads: 5,
  auditReadsFailed: 0,
  tenants: 1000,
  rows: 25_000,
  files: 1000,
  mismatched: 0,
  state: 'done',
  dropped: true,
  changedParts: [],
  ...over,
});

describe('the options', () => {
  it('reads --gate, --full, --only and --kl4-records, and refuses anything else', () => {
    expect(parseArgs([])).toEqual({ gate: false, full: false, only: null, kl4Records: null });
    expect(parseArgs(['--gate', '--full'])).toMatchObject({ gate: true, full: true, only: null });
    for (const only of ['KL3', 'KL4', 'KL5']) {
      expect(parseArgs(['--only', only])).toMatchObject({ gate: false, only });
      expect(parseArgs([`--only=${only}`, '--gate'])).toMatchObject({ gate: true, only });
    }
    for (const bad of [['--only'], ['--only', 'KL1'], ['--only=KL3,KL4'], ['--only', '--gate']]) {
      expect(() => parseArgs(bad), bad.join(' ')).toThrow('--only takes one of KL3, KL4, KL5');
    }
    expect(parseArgs(['--kl4-records', '500000']).kl4Records).toBe(500_000);
    expect(parseArgs(['--kl4-records=1000', '--gate'])).toMatchObject({
      gate: true,
      kl4Records: 1000,
    });
    for (const bad of [['--kl4-records'], ['--kl4-records', '0'], ['--kl4-records', '2000001']]) {
      expect(() => parseArgs(bad)).toThrow('--kl4-records takes a whole number');
    }
    expect(() => parseArgs(['--fast'])).toThrow('unknown option --fast');
  });

  it('reads the tenant of `pnpm perf:seed --tenant` and never takes one of the K3 data set', () => {
    expect(tenantArgs(['--resplit'])).toBeNull();
    expect(tenantArgs(['--tenant', DELETE_TENANT, '--records', '100000'])).toEqual({
      subdomain: DELETE_TENANT,
      records: 100_000,
    });
    for (const bad of [
      ['--tenant', DELETE_TENANT],
      ['--records', '10'],
      ['--tenant', 'other', '--records', '10'],
      ['--tenant', DELETE_TENANT, '--records', '2000001'],
      ['--tenant', DELETE_TENANT, '--records', '1.5'],
    ]) {
      expect(() => tenantArgs(bad), bad.join(' ')).toThrow('usage: pnpm perf:seed --tenant');
    }
    for (const own of ['perf-big', 'perf-0001', 'perf-1000']) {
      expect(() => tenantArgs(['--tenant', own, '--records', '10'])).toThrow('K3 data set');
    }
  });
});

describe('the result lines', () => {
  it('reads the line of its marker only', () => {
    const out = `seed: x\nKL3_RESULT ${JSON.stringify(kl3())}\nmore\n`;
    expect(resultOf(out, 'KL3_RESULT')).toEqual(kl3());
    expect(resultOf(out, 'KL4_RESULT')).toBeNull();
    expect(resultOf('KL3_RESULT {no', 'KL3_RESULT')).toBeNull();
    expect(resultOf('KL3_RESULT 3', 'KL3_RESULT')).toBeNull();
  });
});

describe('KL3', () => {
  const records = 100_000;

  it('refuses a result that shows less than a whole deletion beside a read list', () => {
    expect(kl3Refusal(kl3(), { records })).toBeNull();
    expect(kl3Refusal(null, { records })).toContain('no KL3_RESULT');
    expect(kl3Refusal(kl3({ records: 99 }), { records })).toContain('held 99 records');
    expect(kl3Refusal(kl3({ list: { 'page 1': page(50) } }), { records })).toContain('1 list');
    expect(
      kl3Refusal(kl3({ list: { 'page 1': page(50), 'page 21': page(60, 19) } }), { records }),
    ).toBe('page 21 was read 19 times during the deletion, fewer than 20');
    expect(kl3Refusal(kl3({ maxTransactionMs: null }), { records })).toBe('a time is missing');
    expect(kl3Refusal(kl3({ batches: { count: 399 } }), { records })).toBe(
      '399 deletion batches were timed, fewer than 400',
    );
    for (const deleted of [
      { records: 99_999, entries: 300_000, left: 0 },
      { records: 100_000, entries: 299_999, left: 0 },
      { records: 100_000, entries: 300_000, left: 1 },
    ]) {
      expect(kl3Refusal(kl3({ deleted }), { records })).toContain('not whole');
    }
  });

  it('meets the target up to 300 ms and 2 s, and misses it past either', () => {
    expect(KL3).toMatchObject({ listP95Ms: 300, transactionMs: 2000 });
    expect(kl3Reading(kl3())).toMatchObject({ value: 60, target: KL3_TARGET, pass: true });
    expect(kl3Reading(kl3({ listP95Ms: 300, maxTransactionMs: 2000 })).pass).toBe(true);
    expect(kl3Reading(kl3({ listP95Ms: 300.1 })).pass).toBe(false);
    expect(kl3Reading(kl3({ maxTransactionMs: 2000.1 })).pass).toBe(false);
  });

  it('records the duration, scaled to 500,000 records only when fewer were deleted', () => {
    expect(kl3Reading(kl3()).detail).toContain(
      'deleted in 20 s, 100 s scaled linearly to 500,000, 2 tick(s)',
    );
    const full = kl3Reading(
      kl3({ records: 500_000, deleted: { records: 500_000, entries: 1_500_000, left: 0 } }),
    );
    expect(full.detail).toContain('deleted in 20 s, 2 tick(s)');
  });
});

describe('KL4', () => {
  const records = 2_000_000;

  it('refuses a result with a slice or a number missing', () => {
    expect(TICK_BUDGET_MS).toBe(KL4.budgetMs);
    expect(kl4Refusal(kl4(), { records })).toBeNull();
    expect(kl4Refusal(null, { records })).toContain('no KL4_RESULT');
    expect(kl4Refusal(kl4({ records: 5 }), { records })).toContain('holds 5 records');
    expect(kl4Refusal(kl4({ budgetMs: 60_000 }), { records })).toContain('60000 ms');
    expect(kl4Refusal(kl4({ sliceMs: [1] }), { records })).toBe('a slice has no reading');
    expect(kl4Refusal(kl4({ peakMb: [1, null] }), { records })).toBe('a number is missing');
    expect(kl4Refusal(kl4({ maxPeakMb: 0 }), { records })).toBe('no memory was measured');
    expect(kl4Refusal(kl4({ bytes: 0 }), { records })).toBe('the file has no size');
    expect(kl4Refusal(kl4({ differences: undefined }), { records })).toContain('not compared');
  });

  it('meets the target at 15 s, 256 MB and equal counts, and misses it past any', () => {
    expect(KL4).toMatchObject({ sliceMs: 15_000, peakMb: 256 });
    expect(kl4Reading(kl4())).toMatchObject({ value: 13, target: KL4_TARGET, pass: true });
    expect(kl4Reading(kl4({ maxSliceMs: 15_000, maxPeakMb: 256 })).pass).toBe(true);
    expect(kl4Reading(kl4({ maxSliceMs: 15_001 })).pass).toBe(false);
    expect(kl4Reading(kl4({ maxPeakMb: 256.1 })).pass).toBe(false);
    const differ = kl4Reading(kl4({ differences: ['tenant.roles: manifest 1, database 2'] }));
    expect(differ.pass).toBe(false);
    expect(differ.detail).toContain('1 table(s) differ: tenant.roles');
  });

  it('counts the lines of every entry of an archive, however its bytes are cut', async () => {
    const line = (n: number) => Buffer.from('{"a":"x"}\n'.repeat(n));
    const manifest = { tenantId: 't', snapshot: 'live', counts: { 'tenant.records_v2': 130 } };
    const tar = Buffer.concat([
      tarEntry('tenant/records_v2/00001.jsonl', line(100), 0),
      tarEntry('tenant/records_v2/00002.jsonl', line(30), 0),
      tarEntry('files/0190f0a0-0000-7000-8000-000000000001', Buffer.from('a\nb\n'), 0),
      tarEntry('platform/tenants.jsonl', line(1), 0),
      tarEntry('auth/users.jsonl', line(0), 0),
      tarEntry('manifest.json', Buffer.from(JSON.stringify(manifest)), 0),
      tarEnd(),
    ]);
    for (const size of [1, 511, 700, tar.length]) {
      const chunks = async function* () {
        for (let at = 0; at < tar.length; at += size) yield tar.subarray(at, at + size);
      };
      const read = await readArchive(chunks());
      expect(read.manifest).toEqual(manifest);
      expect(read.lines).toEqual({ 'tenant.records_v2': 130, 'platform.tenants': 1 });
    }
    const cut = async function* () {
      yield tar.subarray(0, 2000);
    };
    await expect(readArchive(cut())).rejects.toThrow('the archive has no end');
  });

  it('names a table whose count, lines or place in the manifest is wrong', () => {
    const same = { 'tenant.a': 2, 'tenant.b': 0 };
    expect(countDifferences(same, { 'tenant.a': 2 }, { ...same, 'tenant.c': 0 })).toEqual([]);
    expect(countDifferences(same, { 'tenant.a': 2 }, { ...same, 'tenant.a': 3 })).toHaveLength(1);
    expect(countDifferences(same, { 'tenant.a': 1 }, same)).toHaveLength(1);
    expect(countDifferences(same, { 'tenant.a': 2 }, { ...same, 'tenant.c': 1 })).toEqual([
      'tenant.c: manifest undefined, database 1, lines 0',
    ]);
  });
});

describe('KL5', () => {
  it('takes the rehearsal verdict, and refuses a result that contradicts its exit code', () => {
    expect(kl5Refusal(null)).toBe('the rehearsal printed no KL5_RESULT line');
    expect(kl5Refusal(kl5({ requests: 4999 }))).toContain('fewer than 5000');
    expect(kl5Refusal(kl5({ saveMaxMsDuringDrop: null }))).toBe('a number is missing');
    expect(kl5Refusal(kl5(), 1)).toContain('exited 1 although its result meets the target');
    expect(kl5Refusal(kl5())).toBeNull();
    // A missed target exits 1 and is still a reading.
    expect(kl5Refusal(kl5({ saveMaxMsDuringDrop: 501 }), 1)).toBeNull();
    expect(kl5Reading(kl5())).toMatchObject({ value: 200, pass: true });
    const missed = kl5Reading(kl5({ saveMaxMsDuringDrop: 501 }));
    expect(missed).toMatchObject({ value: 501, pass: false });
    expect(missed.detail).toContain('missed: a save took 501 ms');
  });
});

describe('the record of a run', () => {
  it('records under ids that carry the track, never those of `pnpm kpi:limits`', () => {
    expect(RECORD_IDS).toEqual({ KL3: 'T11F-KL3', KL4: 'T11F-KL4', KL5: 'T11F-KL5' });
    for (const id of Object.values(RECORD_IDS)) expect(LIMITS_KPIS).not.toContain(id);
    const reading = kl5Reading(kl5());
    expect(kl5Row('d', 't', kl5(), reading.verdict)).toMatch(`| d | t | ${RECORD_IDS.KL5} | `);
  });

  it('writes one row per reading, with its verdict', () => {
    const row = lifecycleRow('2026-12-22', 'T11FS15a', RECORD_IDS.KL3, kl3Reading(kl3()));
    expect(row).toMatch(
      /^\| 2026-12-22 \| T11FS15a \| T11F-KL3 \| list p95 60 ms .* \| target met; /,
    );
    const bad = lifecycleRow('d', 't', RECORD_IDS.KL4, { detail: 'a | b', pass: false });
    expect(bad).toBe('| d | t | T11F-KL4 | a / b | target missed; pnpm kpi:lifecycle |');
  });

  it('exits 1 for a broken measurement always, for a missed target with --gate', () => {
    expect(exitCodeOf(['pass', 'pass', 'pass'], true)).toBe(0);
    expect(exitCodeOf(['pass', 'missed', 'pass'], false)).toBe(0);
    expect(exitCodeOf(['pass', 'missed', 'pass'], true)).toBe(1);
    expect(exitCodeOf(['pass', 'broken', 'pass'], false)).toBe(1);
  });

  it('cleans up its own tenants and operations by name, and nothing of the K3 data set', () => {
    expect(CLEANUP_SQL).toContain(`in ('${DELETE_TENANT}', '${EXPORT_TENANT}')`);
    expect(CLEANUP_SQL).toContain(`reason = '${OPERATION_REASON}'`);
    expect(CLEANUP_SQL).not.toMatch(/like|perf-big|perf_seed|truncate/);
    const statements = CLEANUP_SQL.split(';').filter((s) => /\bdelete from\b/.test(s));
    expect(statements).toHaveLength(5);
    for (const s of statements) expect(s).toContain('where');
  });
});
