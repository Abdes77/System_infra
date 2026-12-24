// Tests of the KOF measurements (tools/kpi/offline.mjs): reading the harnesses' result lines from
// recorded output, refusing a result that measured something else, judging KOF2, KOF4 and KOF5 at
// and beyond their limits, KOF1 recorded and never judged, the KPI_LOG rows and the exit code with
// and without `--gate`. Nothing is run here.
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { record } from '../lib.mjs';
import { COMMAND, gateOf, KOF1_READING, logLine, readingsOf } from '../offline.mjs';

type Line = Record<string, number>;
const kv2: Line = {
  creates: 100,
  updates: 150,
  removes: 50,
  colleague: 30,
  sameField: 10,
  lost: 0,
  twice: 0,
  auditRows: 290,
  conflicts: 10,
  clashesShown: 10,
  unsent: 0,
  sentMs: 12_618,
};
const kv4: Line = { calls: 50, items: 500, types: 10, p95Ms: 46.9, medianMs: 42.7 };
const kv5: Line = { rows: 2000, downloadMs: 3210, changes: 5, storedMs: 120, pollMs: 15_000 };

const block = (file: string, marker: string, line: Line) =>
  `stdout | packages/server/test/offline/${file}.ts > KOF\n${marker} ${JSON.stringify(line)}\n\n`;
/** What the one Vitest run prints, with some numbers changed. */
const out = ({ two = {}, four = {}, five = {} }: { two?: Line; four?: Line; five?: Line } = {}) =>
  ` RUN  v5.1.2 /repo\n\n${block('check-timing', 'KV4', { ...kv4, ...four })}${block('replay-kv2', 'KV2', { ...kv2, ...two })}${block('workset-kv5', 'KV5', { ...kv5, ...five })} Test Files  3 passed (3)\n`;

const plain = ['node', 'offline.mjs'];
const gate = [...plain, '--gate'];

describe('the readings of a run', () => {
  it('reads and passes all three, and records KOF1 as not measured', () => {
    const readings = readingsOf(out(), 0);
    expect(Object.keys(readings)).toEqual(['KOF1', 'KOF2', 'KOF4', 'KOF5']);
    expect(readings.KOF1).toMatchObject({
      value: null,
      pass: false,
      detail: 'not measured (no new browser tests, chain B rule)',
    });
    expect(readings.KOF2).toMatchObject({
      value: { lost: 0, twice: 0, conflicts: 10, sentMs: 12_618 },
      pass: true,
    });
    expect(readings.KOF4).toMatchObject({ value: 46.9, pass: true });
    expect(readings.KOF5).toMatchObject({
      value: { downloadMs: 3210, changeMs: 15_120 },
      pass: true,
    });
  });

  it('passes at the limits', () => {
    const at = readingsOf(
      out({
        two: { sentMs: 60_000 },
        four: { p95Ms: 300 },
        five: { downloadMs: 15_000, storedMs: 5000 },
      }),
      0,
    );
    expect([at.KOF2?.pass, at.KOF4?.pass, at.KOF5?.pass]).toEqual([true, true, true]);
  });

  it.each<[string, Line]>([
    ['a lost change', { lost: 1 }],
    ['a change applied twice', { twice: 1 }],
    ['a conflict too few', { conflicts: 9, clashesShown: 9 }],
    ['a conflict too many', { conflicts: 11 }],
    ['a conflict of another record', { clashesShown: 9 }],
    ['a change not sent', { unsent: 1 }],
    ['more than 60 s', { sentMs: 60_001 }],
  ])('KOF2 misses with %s', (_what, two) => {
    const { KOF2 } = readingsOf(out({ two }), 0);
    expect(KOF2?.pass).toBe(false);
    expect(KOF2?.value).not.toBeNull();
  });

  it('KOF4 misses above 300 ms, KOF5 with either number', () => {
    expect(readingsOf(out({ four: { p95Ms: 300.1 } }), 0).KOF4?.pass).toBe(false);
    expect(readingsOf(out({ five: { downloadMs: 15_001 } }), 0).KOF5?.pass).toBe(false);
    expect(readingsOf(out({ five: { storedMs: 5001 } }), 0).KOF5?.pass).toBe(false);
  });

  it('refuses a result that measured something else', () => {
    const readings = readingsOf(
      out({ two: { sameField: 9 }, four: { items: 499 }, five: { rows: 1999 } }),
      0,
    );
    expect(readings.KOF2).toMatchObject({
      value: null,
      pass: false,
      detail: 'no reading: sameField 9, not 10',
    });
    expect(readings.KOF4?.detail).toBe('no reading: items 499, not 500');
    expect(readings.KOF5?.detail).toBe('no reading: rows 1999, not 2000');
    // A poll period other than the feed's.
    expect(readingsOf(out({ five: { pollMs: 0 } }), 0).KOF5?.value).toBeNull();
  });

  it('has no reading without a usable line, and none of a failed run', () => {
    const some = readingsOf(block('check-timing', 'KV4', kv4), 0);
    expect(some.KOF4?.pass).toBe(true);
    expect(some.KOF2).toMatchObject({ value: null, detail: 'no reading: no result line' });
    expect(readingsOf('KV4 {"calls":50', 0).KOF4?.value).toBeNull();
    expect(readingsOf('KV4 null', 0).KOF4?.value).toBeNull();
    const { p95Ms: _p95, ...without } = kv4;
    expect(readingsOf(block('check-timing', 'KV4', without), 0).KOF4?.value).toBeNull();
    const failed = readingsOf(out(), 1);
    for (const id of ['KOF2', 'KOF4', 'KOF5']) {
      expect(failed[id]).toMatchObject({
        value: null,
        pass: false,
        detail: 'no reading: the run failed (exit 1)',
      });
    }
  });
});

describe('the exit code', () => {
  it('ignores KOF1; a miss counts with --gate, a missing reading always', () => {
    const met = readingsOf(out(), 0);
    expect([gateOf(met, plain), gateOf(met, gate)]).toEqual([0, 0]);
    for (const over of [
      { two: { lost: 1 } },
      { four: { p95Ms: 301 } },
      { five: { storedMs: 9e3 } },
    ]) {
      const missed = readingsOf(out(over), 0);
      expect([gateOf(missed, plain), gateOf(missed, gate)]).toEqual([0, 1]);
    }
    const none = readingsOf(block('check-timing', 'KV4', kv4), 0);
    expect([gateOf(none, plain), gateOf(none, gate)]).toEqual([1, 1]);
    expect(gateOf({ KOF1: KOF1_READING }, plain)).toBe(1);
  });
});

describe('what is written', () => {
  it('a KPI_LOG row for each, in the table format', () => {
    const readings = readingsOf(out(), 0);
    const rows = Object.entries(readings).map(([id, r]) => logLine('2026-12-23', 'S', id, r));
    for (const row of rows) expect(row.split('|').slice(1, -1)).toHaveLength(5);
    expect(rows[0]).toBe(
      '| 2026-12-23 | S | KOF1 | none | not measured (no new browser tests, chain B rule) |',
    );
    expect(rows[1]).toContain(
      '| KOF2 | 0 lost; 0 twice; 10 conflicts; sent in 12.62 s | target met; 100 creates',
    );
    expect(rows[2]).toContain('| KOF4 | p95 46.9 ms | target met; ');
    expect(rows[3]).toContain('| KOF5 | download 3.21 s; change stored 15.12 s | target met; ');
    const missed = readingsOf(out({ four: { p95Ms: 400 } }), 0).KOF4;
    expect(logLine('2026-12-23', 'S', 'KOF4', missed)).toContain('| target missed; p95 400 ms');
    const none = readingsOf('', 0).KOF5;
    expect(logLine('2026-12-23', 'S', 'KOF5', none)).toBe(
      '| 2026-12-23 | S | KOF5 | none | no reading: no result line |',
    );
  });

  it('the readings in kpi.json, each with its target', () => {
    const root = mkdtempSync(join(tmpdir(), 'kpi-offline-'));
    const readings = readingsOf(out(), 0);
    for (const [id, reading] of Object.entries(readings)) record(id, reading, plain, root);
    const kpi = JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8'));
    expect(kpi).toEqual(readings);
    expect(Object.values<{ target: string }>(kpi).every((entry) => entry.target.length > 0)).toBe(
      true,
    );
  });

  it('is one Vitest run with its own configuration', () => {
    expect(COMMAND.join(' ')).toBe('exec vitest run --config tools/kpi/offline.vitest.config.mjs');
  });
});
