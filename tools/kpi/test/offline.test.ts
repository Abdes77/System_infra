// Tests of `pnpm kpi:offline` (tools/kpi/offline.mjs): reading the three result lines out of
// recorded output, refusing a result that does not measure the target, each verdict at and past its
// limit, KOF1 recorded and not judged, the KPI_LOG rows, and the exit code with and without
// `--gate`. Nothing is run here.
import { describe, expect, it } from 'vitest';
import {
  COMMAND,
  exitCodeOf,
  KOF1_READING,
  KPIS,
  logLine,
  parseLine,
  readingsOf,
} from '../offline.mjs';

const kv2 = {
  creates: 100,
  updates: 150,
  removes: 50,
  colleague: 30,
  sameField: 10,
  sentMs: 14_625,
  unsent: 0,
  applied: 290,
  lost: 0,
  twice: 0,
  extra: 0,
  conflicts: 10,
  clashes: 10,
  overwritten: 0,
};
const kv4 = { calls: 50, items: 500, types: 10, p95Ms: 68.3, medianMs: 52.8, maxMs: 77.5 };
const kv5 = { rows: 2000, cut: 0, downloadMs: 323, changes: 10, storedMs: 1001, periodMs: 15_000 };

type Results = { KV2?: object | null; KV4?: object | null; KV5?: object | null };
/** What the run prints, as recorded; `null` leaves a line out. */
function output(over: Results = {}): string {
  const block = (marker: string, title: string, result: object | null) =>
    `stdout | packages/server/test/offline/x.ts > ${title}\n${
      result ? `${marker} ${JSON.stringify(result)}` : '{"msg":"limit.over"}'
    }\n\n`;
  const { KV2 = kv2, KV4 = kv4, KV5 = kv5 } = over;
  return ` RUN  v5.1.2 /repo\n\n${block('KV5', 'KOF5: a working set', KV5)}${block('KV2', 'KOF2: 300 offline changes', KV2)}${block('KV4', 'KOF4: offline.check', KV4)} Test Files  3 passed (3)\n`;
}
function read(over: Results = {}, status = 0) {
  const readings = readingsOf(output(over), status);
  const of = Object.fromEntries(readings.map((r) => [r.id, r.reading]));
  return { readings, of };
}
const GATE = ['node', 'offline.mjs', '--gate'];
const PLAIN = ['node', 'offline.mjs'];

describe('the result lines', () => {
  it('are read out of the output of the one run', () => {
    expect(parseLine(output(), 'KV2', ['sentMs'])).toEqual(kv2);
    expect(parseLine(output(), 'KV4', ['p95Ms'])).toEqual(kv4);
    expect(parseLine(output(), 'KV5', ['downloadMs'])).toEqual(kv5);
    expect(COMMAND).toEqual([
      'exec',
      'vitest',
      'run',
      '--config',
      'tools/kpi/offline.vitest.config.mjs',
    ]);
  });

  it('are none when missing, cut off or without a number', () => {
    expect(parseLine('KV24 {"p95Ms":1}', 'KV2', [])).toBeNull();
    expect(parseLine('KV2 {"sentMs":', 'KV2', [])).toBeNull();
    expect(parseLine('KV2 {"sentMs":null}', 'KV2', ['sentMs'])).toBeNull();
  });
});

describe('the verdicts', () => {
  it('pass with the recorded results', () => {
    const { of } = read();
    expect(of.KOF2).toMatchObject({ value: 14.63, pass: true });
    expect(of.KOF4).toMatchObject({ value: 68.3, pass: true });
    expect(of.KOF5).toMatchObject({ value: 0.32, pass: true });
    expect(of.KOF5?.detail).toContain('stored within 16 s');
    for (const { target } of KPIS) expect(target).toMatch(/<=/);
  });

  it.each([
    ['late', { sentMs: 60_001 }],
    ['not all sent', { unsent: 1 }],
    ['one lost', { lost: 1 }],
    ['one without an audit row', { applied: 289 }],
    ['one applied twice', { twice: 1 }],
    ['one more audit row', { extra: 1 }],
    ['a conflict too few', { conflicts: 9, clashes: 9 }],
    ['a conflict too many', { conflicts: 11 }],
    ['a conflict of another record', { clashes: 9 }],
    ["a colleague's change overwritten", { overwritten: 1 }],
  ])('KOF2 misses: %s', (_what, over) => {
    expect(read({ KV2: { ...kv2, ...over } }).of.KOF2).toMatchObject({ pass: false });
    expect(read({ KV2: { ...kv2, ...over } }).of.KOF2?.value).not.toBeNull();
  });

  it('hold at the limit and miss past it', () => {
    expect(read({ KV2: { ...kv2, sentMs: 60_000 } }).of.KOF2?.pass).toBe(true);
    expect(read({ KV4: { ...kv4, p95Ms: 300 } }).of.KOF4?.pass).toBe(true);
    expect(read({ KV4: { ...kv4, p95Ms: 300.1 } }).of.KOF4?.pass).toBe(false);
    const limit = { ...kv5, downloadMs: 15_000, storedMs: 5000 };
    expect(read({ KV5: limit }).of.KOF5?.pass).toBe(true);
    expect(read({ KV5: { ...limit, downloadMs: 15_001 } }).of.KOF5?.pass).toBe(false);
    expect(read({ KV5: { ...limit, storedMs: 5001 } }).of.KOF5?.pass).toBe(false);
  });

  it.each([
    ['KOF2', { KV2: { ...kv2, creates: 99 } }, 'creates is 99, not 100'],
    ['KOF4', { KV4: { ...kv4, calls: 49 } }, 'calls is 49, not 50'],
    ['KOF5', { KV5: { ...kv5, rows: 1999 } }, 'rows is 1999, not 2000'],
    ['KOF5', { KV5: { ...kv5, cut: 3 } }, 'cut is 3, not 0'],
  ])('%s has no reading of another size', (id, over, why) => {
    expect(read(over).of[id]).toMatchObject({
      value: null,
      pass: false,
      detail: `no reading: ${why}`,
    });
  });
});

describe('the run and its record', () => {
  it('KOF1 is recorded as not measured and not judged', () => {
    expect(KOF1_READING).toMatchObject({
      value: null,
      pass: false,
      detail: 'not measured (no new browser tests, chain B rule)',
    });
    expect(read().readings.map((r) => r.id)).toEqual(['KOF2', 'KOF4', 'KOF5']);
    expect(exitCodeOf(read().readings, 0, GATE)).toBe(0);
    expect(logLine('2026-12-23', 'T21CS14a', 'KOF1', KOF1_READING)).toBe(
      '| 2026-12-23 | T21CS14a | KOF1 | none | not measured (no new browser tests, chain B rule) |',
    );
  });

  it('exits 1 on a miss only with --gate', () => {
    const { readings } = read({ KV4: { ...kv4, p95Ms: 301 } });
    expect(exitCodeOf(readings, 0, PLAIN)).toBe(0);
    expect(exitCodeOf(readings, 0, GATE)).toBe(1);
  });

  it('exits 1 without a usable line, and keeps what the other harnesses read', () => {
    const { readings, of } = read({ KV2: null }, 1);
    expect(of.KOF2).toMatchObject({
      value: null,
      pass: false,
      detail: 'no reading: the run failed (exit 1)',
    });
    expect(of.KOF4).toMatchObject({ value: 68.3, pass: true });
    expect(exitCodeOf(readings, 1, PLAIN)).toBe(1);
    expect(read({ KV2: null }).of.KOF2?.detail).toBe('no reading: no result line');
    expect(exitCodeOf(read({ KV2: null }).readings, 0, PLAIN)).toBe(1);
    // All three lines are there, but the run failed after them.
    expect(exitCodeOf(read().readings, 1, PLAIN)).toBe(1);
  });

  it('writes one KPI_LOG row of five cells per reading', () => {
    const rows = [...read().readings, ...read({ KV5: null }).readings].map((r) =>
      logLine('2026-12-23', 'T21CS14a', r.id, r.reading),
    );
    for (const row of rows) expect(row.split('|').slice(1, -1)).toHaveLength(5);
    expect(rows[0]).toMatch(/\| KOF2 \| all sent in 14\.63 s \| target met; /);
    expect(rows[1]).toMatch(/\| KOF4 \| p95 68\.3 ms \| target met; /);
    expect(rows[2]).toMatch(/\| KOF5 \| 2,000 rows in 0\.32 s \| target met; /);
    expect(rows[5]).toMatch(/\| KOF5 \| none \| no reading; /);
  });
});
