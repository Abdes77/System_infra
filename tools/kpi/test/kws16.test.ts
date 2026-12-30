// The measure KWS16 (tools/kpi/knowledge/kws16.mjs) with a test run that is only pretended: the
// value and both targets, and what is no reading at all.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { measure, readingOf, SUITE, siteFolders } from '../knowledge/kws16.mjs';

const EMPTY = { sites: 0, asked: 0, given: 0, right: 0, missing: 0, wrong: 0 };
const group = (right: number, wrong: number, missing: number, sites = 2) => ({
  sites,
  asked: right + wrong + missing,
  given: right + wrong,
  right,
  missing,
  wrong,
});

let dir = '';
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), 'kws16-test-'));
  mkdirSync(join(dir, '01-one'));
  mkdirSync(join(dir, '02-two'));
  writeFileSync(join(dir, 'count.ts'), '');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A run that leaves a report of `failed` failed cases (with `more` in it) and, when given, the counts. */
const pretend =
  (counts: unknown, failed = 0, more = {}) =>
  (paths: string[], outFile: string) => {
    expect(paths).toEqual([SUITE]);
    const file = process.env.KWS16_COUNTS as string;
    if (counts !== undefined) writeFileSync(file, JSON.stringify(counts));
    writeFileSync(
      outFile,
      JSON.stringify({
        numTotalTests: 5,
        numPassedTests: 5 - failed,
        numFailedTests: failed,
        ...more,
      }),
    );
  };

describe('KWS16', () => {
  it('gives the right share as its value and passes only when both targets are met', () => {
    const folders = { measure: 2, holdout: 0 };
    const read = (m: ReturnType<typeof group>) =>
      readingOf({ measure: m, holdout: EMPTY }, folders);
    expect(read(group(98, 2, 0))).toMatchObject({ value: 98, pass: true });
    expect(read(group(90, 1, 9))).toMatchObject({ value: 90, pass: true });
    // One of the two missed is enough, also when its rounded share looks met.
    expect(read(group(8999, 0, 1001))).toMatchObject({ value: 90, pass: false });
    expect(read(group(97, 3, 0))).toMatchObject({ value: 97, pass: false });
    expect(read(group(2, 1, 0)).detail).toBe(
      '2 sites: 2 of 3 right (66.7 %), 1 of 3 given wrong (33.3 %), 0 missing; holdout: none yet',
    );
  });

  it('shows the holdout beside it, in no target', () => {
    const reading = readingOf(
      { measure: group(10, 0, 0), holdout: group(1, 1, 0, 1) },
      { measure: 2, holdout: 1 },
    );
    expect(reading).toMatchObject({ value: 100, pass: true });
    expect(reading.detail).toContain('holdout: 1 sites: 1 of 2 right (50 %)');
  });

  it('counts the folders of both groups and no file', () => {
    expect(siteFolders(dir)).toEqual({ measure: 2, holdout: 0 });
    mkdirSync(join(dir, 'holdout-01-three'));
    expect(siteFolders(dir)).toEqual({ measure: 2, holdout: 1 });
    rmSync(join(dir, 'holdout-01-three'), { recursive: true });
  });

  it('runs the test, prints its list and puts the variable back', async () => {
    const lines: string[] = [];
    const counts = { measure: group(9, 0, 1), holdout: EMPTY, text: 'the list' };
    const before = process.env.KWS16_COUNTS;
    const reading = await measure({ dir, run: pretend(counts), log: (l: string) => lines.push(l) });
    expect(reading).toMatchObject({ value: 90, pass: true });
    expect(lines).toEqual(['the list']);
    expect(process.env.KWS16_COUNTS).toBe(before);
  });

  it.each([
    ['no counts', undefined, 0, 'wrote no counts'],
    ['fewer sites than folders', { measure: group(9, 0, 1, 1), holdout: EMPTY }, 0, '1 of 2 sites'],
    ['no group', { measure: group(9, 0, 1) }, 0, 'no of 0 sites'],
    ['nothing asked', { measure: group(0, 0, 0), holdout: EMPTY }, 0, 'no value was asked'],
    ['a failed case', { measure: group(9, 0, 1), holdout: EMPTY }, 1, '5 cases, 1 failed'],
  ])('is no reading with %s', async (_, counts, failed, message) => {
    await expect(measure({ dir, run: pretend(counts, failed), log: () => {} })).rejects.toThrow(
      message,
    );
  });

  it('is no reading when the run broke outside its cases, or left cases out', async () => {
    const counts = { measure: group(9, 0, 1), holdout: EMPTY };
    const broken = (more: object) => measure({ dir, run: pretend(counts, 0, more), log: () => {} });
    await expect(broken({ success: false })).rejects.toThrow('outside its cases');
    await expect(broken({ numPassedTests: 3 })).rejects.toThrow('2 of 5 cases did not run');
    await expect(measure({ dir, run: () => {}, log: () => {} })).rejects.toThrow('no test report');
  });

  it('never takes the counts of an earlier run', async () => {
    const earlier = join(dir, 'earlier.json');
    const counts = { measure: group(9, 0, 1), holdout: EMPTY };
    writeFileSync(earlier, JSON.stringify(counts));
    const before = process.env.KWS16_COUNTS;
    process.env.KWS16_COUNTS = earlier;
    try {
      const files: string[] = [];
      const run = (paths: string[], outFile: string) => {
        files.push(process.env.KWS16_COUNTS as string);
        pretend(files.length === 1 ? counts : undefined)(paths, outFile);
      };
      await expect(measure({ dir, run, log: () => {} })).resolves.toMatchObject({ value: 90 });
      await expect(measure({ dir, run, log: () => {} })).rejects.toThrow('wrote no counts');
      expect(new Set([...files, earlier]).size).toBe(3);
      expect(process.env.KWS16_COUNTS).toBe(earlier);
    } finally {
      if (before === undefined) delete process.env.KWS16_COUNTS;
      else process.env.KWS16_COUNTS = before;
    }
  });
});
