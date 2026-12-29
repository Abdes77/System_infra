// @vitest-environment node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { judge } from './gate.mjs';

const file = 'packages/finder/test/a.test.ts';

/** A report of vitest's JSON reporter with one file whose tests have these states. */
const report = (states: string[], status = 'passed') => ({
  testResults: [
    { name: `/repo/${file}`, status, assertionResults: states.map((s) => ({ status: s })) },
  ],
});

describe('judge', () => {
  it('accepts files that ran and passed', () => {
    expect(judge(report(['passed', 'passed']), ['a'])).toEqual([]);
  });

  it('refuses a file that was not run, also next to one that was', () => {
    expect(judge(report(['passed']), ['a', 'b'])).toEqual([
      'packages/finder/test/b.test.ts was not run',
    ]);
    expect(judge({}, ['a'])).toEqual([`${file} was not run`]);
  });

  it('does not take a file for one with a longer path', () => {
    expect(judge(report(['passed']), ['a.node'])).toHaveLength(1);
  });

  it('refuses a file with no passed test', () => {
    expect(judge(report([]), ['a'])).toEqual([`${file} has no passed test`]);
  });

  it('refuses a failed test, and a file that failed without one', () => {
    expect(judge(report(['passed', 'failed'], 'failed'), ['a'])).toEqual([`${file} failed`]);
    expect(judge(report(['passed'], 'failed'), ['a'])).toEqual([`${file} failed`]);
  });

  it.each(['skipped', 'pending', 'todo'])('refuses a %s test', (state) => {
    expect(judge(report(['passed', state]), ['a'])).toEqual([
      `${file} has skipped, pending or todo tests: 1`,
    ]);
  });
});

describe('the gate as a process', () => {
  it('exits 1 with one line for a missing file', () => {
    const gate = fileURLToPath(new URL('./gate.mjs', import.meta.url));
    const result = spawnSync(process.execPath, [gate, 'no-such-name'], { encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'gate failed: packages/finder/test/no-such-name.test.ts is missing\n',
    );
  });
});
