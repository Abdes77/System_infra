// The last line of `pnpm kpi:k1` says that a reading is red, and that the exit code does not say it
// when it is 0; the exit codes are those of `gateExit`. Nothing is measured here.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections } from '../../../packages/db/src/testing.ts';
import { K1_MIN_CASES, k1Reading, readingLines } from '../k1.mjs';
import { record } from '../lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const root = mkdtempSync(join(tmpdir(), 'k1-verdict-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const cases = ['tenant table files: x', 'tenant procedure me.get: x'].map((title) => ({
  title,
  status: 'passed',
}));
const expected = { tables: ['files'], procedures: ['me.get'] };
const run = (failed: number, failedFiles: string[], argv: string[] = []) => {
  const reading = k1Reading({ total: K1_MIN_CASES, failed }, { cases, failedFiles }, expected);
  const recorded = record('K1', reading, argv, root);
  return { exitCode: recorded.exitCode, last: readingLines(recorded).at(-1) };
};

describe('the last line of kpi:k1', () => {
  it('says red, and that exit code 0 does not, for a failed case and for a file that did not run', () => {
    for (const red of [run(1, []), run(0, ['a.test.ts'])]) {
      expect(red.exitCode).toBe(0);
      expect(red.last).toMatch(/^K1 IS RED\. The exit code is 0 .*does not say so/);
    }
  });

  it('says red beside exit code 1 with --gate', () => {
    expect(run(1, [], ['--gate'])).toEqual({ exitCode: 1, last: 'K1 IS RED (exit code 1).' });
  });

  it('is the reading itself when it is green', () => {
    const green = run(0, []);
    expect(green.exitCode).toBe(0);
    expect(green.last).toMatch(/^K1: 0 leaks/);
  });
});
