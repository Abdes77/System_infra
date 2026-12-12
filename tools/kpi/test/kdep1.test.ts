// Tests of the KDEP1 reading of `pnpm check:deploy-build -- --kpi`: it is written without
// autobuild/plan.json (the run files are archived once a track ends).
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KDEP1_TARGET, recordKdep1 } from '../kdep1.mjs';
import { readKpi, writeReading } from '../lib.mjs';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kdep1-test-'));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('recordKdep1', () => {
  it('writes a passing reading with no autobuild/plan.json', () => {
    expect(existsSync(join(root, 'autobuild', 'plan.json'))).toBe(false);
    const details = { client: { result: 'passed' }, admin: { result: 'passed' } };
    const entry = recordKdep1({ passed: 2, apps: ['client', 'admin'], details }, root);
    expect(entry).toEqual({ value: 2, target: KDEP1_TARGET, pass: true, detail: details });
    expect(readKpi(root).KDEP1).toEqual(entry);
  });

  it('is missed when an app failed', () => {
    const entry = recordKdep1({ passed: 1, apps: ['client', 'admin'], details: {} }, root);
    expect(entry.pass).toBe(false);
    expect(entry.value).toBe(1);
  });

  it('is missed with fewer than two apps', () => {
    expect(recordKdep1({ passed: 1, apps: ['client'], details: {} }, root).pass).toBe(false);
    expect(recordKdep1({ passed: 0, apps: [], details: {} }, root).pass).toBe(false);
  });

  it('keeps the other readings', () => {
    writeReading('K1', { value: 0, pass: true }, root);
    recordKdep1({ passed: 2, apps: ['client', 'admin'], details: {} }, root);
    expect(Object.keys(readKpi(root)).sort()).toEqual(['K1', 'KDEP1']);
  });
});
