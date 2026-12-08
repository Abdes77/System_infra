// Tests of the result rule of the KPI commands: kpiVerdict, gateExit and record.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gateExit, kpiVerdict, readKpi, record } from '../lib.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'record-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('kpiVerdict', () => {
  it('is pass for a value that meets the target', () => {
    expect(kpiVerdict({ value: 0, pass: true })).toBe('pass');
    expect(kpiVerdict({ value: { navP95Ms: 1 }, pass: true })).toBe('pass');
  });

  it('is missed for a value with any other pass', () => {
    expect(kpiVerdict({ value: 569.8, pass: false })).toBe('missed');
    expect(kpiVerdict({ value: 1 })).toBe('missed');
    expect(kpiVerdict({ value: 1, pass: 'yes' })).toBe('missed');
  });

  it('is none for no value or no entry', () => {
    expect(kpiVerdict({ value: null, pass: false })).toBe('none');
    expect(kpiVerdict({ pass: true })).toBe('none');
    expect(kpiVerdict(undefined)).toBe('none');
    expect(kpiVerdict(null)).toBe('none');
  });
});

describe('gateExit', () => {
  const miss = { value: 5, pass: false };
  const hit = { value: 5, pass: true };
  const none = { value: null, pass: false };

  it('is 0 without --gate whatever the verdict', () => {
    for (const e of [miss, hit, none, undefined]) expect(gateExit(e, ['node', 'k3.mjs'])).toBe(0);
  });

  it('is 1 with --gate unless the verdict is pass', () => {
    const argv = ['node', 'k3.mjs', '--gate'];
    expect(gateExit(hit, argv)).toBe(0);
    expect(gateExit(miss, argv)).toBe(1);
    expect(gateExit(none, argv)).toBe(1);
    expect(gateExit(undefined, argv)).toBe(1);
  });

  it('reads process.argv by default', () => {
    expect(gateExit(miss)).toBe(process.argv.includes('--gate') ? 1 : 0);
  });
});

describe('record', () => {
  it('writes the reading and exits 0 without --gate, even for a miss', () => {
    const r = record('K3', { value: 569.8, pass: false, detail: 'd' }, ['node', 'k3.mjs'], root);
    expect(r.verdict).toBe('missed');
    expect(r.exitCode).toBe(0);
    expect(r.entry).toMatchObject({ value: 569.8, pass: false, detail: 'd' });
    expect(readKpi(root).K3).toEqual(r.entry);
    expect(JSON.parse(readFileSync(join(root, 'autobuild', 'kpi.json'), 'utf8')).K3.value).toBe(
      569.8,
    );
  });

  it('exits 1 with --gate for a miss and for no value, 0 for a pass', () => {
    const argv = ['node', 'k3.mjs', '--gate'];
    expect(record('K3', { value: 569.8, pass: false }, argv, root)).toMatchObject({
      verdict: 'missed',
      exitCode: 1,
    });
    expect(record('K3', { value: null, pass: false }, argv, root)).toMatchObject({
      verdict: 'none',
      exitCode: 1,
    });
    expect(record('K3', { value: 100, pass: true }, argv, root)).toMatchObject({
      verdict: 'pass',
      exitCode: 0,
    });
    expect(readKpi(root).K3.value).toBe(100);
  });

  it('keeps the other readings and does not touch process', () => {
    const code = process.exitCode;
    record('K1', { value: 0, pass: true }, [], root);
    record('K2', { value: 3, pass: false }, ['--gate'], root);
    expect(Object.keys(readKpi(root))).toEqual(['K1', 'K2']);
    expect(process.exitCode).toBe(code);
  });
});
