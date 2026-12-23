// The lists of the K1 self-test (FAULT_CASES): a file or a case that is gone, or that no longer
// names its leak, is a problem; and K1's own configuration still holds the whole suite.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { K1_CONFIG, K1_SUITE } from '../k1.mjs';
import { LONG_FILES } from '../k1.vitest.config.ts';
import { FAULT_CASES, faultCaseProblems, faultPaths } from '../k1-selftest.mjs';
import { repoRoot } from '../lib.mjs';

const lists = FAULT_CASES as Record<string, Record<string, string[]>>;
/** A run in which every case of the fault's list failed, but the ones `without` names. */
const runOf = (name: string, without: { file?: string; title?: string } = {}) => {
  const failures: string[] = [];
  const failedTitles: string[] = [];
  for (const [file, titles] of Object.entries(lists[name] ?? {})) {
    if (file === without.file) continue;
    for (const title of titles) {
      if (title === without.title) continue;
      failedTitles.push(title);
      failures.push(`${join(repoRoot, K1_SUITE, file)}: ${title}\nAssertionError`);
    }
  }
  return { failures, failedTitles };
};

describe('the lists of the K1 self-test', () => {
  it('holds files of the suite and at least one case for each', () => {
    expect(Object.keys(lists)).toEqual(['membership', 'handoff', 'workspace-host']);
    for (const [name, files] of Object.entries(lists)) {
      expect(Object.keys(files).length, name).toBeGreaterThan(0);
      for (const [file, titles] of Object.entries(files)) {
        expect(existsSync(join(repoRoot, K1_SUITE, file)), file).toBe(true);
        expect(titles.length, file).toBeGreaterThan(0);
      }
      expect(faultPaths(name)).toEqual(Object.keys(files).map((file) => `${K1_SUITE}/${file}`));
    }
    // The leak nearly every file names has no list: the whole suite.
    expect(faultPaths('policy')).toEqual([K1_SUITE]);
    expect(faultCaseProblems('policy', { failures: [], failedTitles: [] })).toEqual([]);
  });

  it('turns red when a file or a case of a list no longer names the leak, or a file is gone', () => {
    for (const [name, files] of Object.entries(lists)) {
      expect(faultCaseProblems(name, runOf(name)), name).toEqual([]);
      const [file, titles] = Object.entries(files)[0] as [string, string[]];
      const title = titles[0] as string;
      expect(faultCaseProblems(name, runOf(name, { title })).join('\n')).toContain(title);
      expect(faultCaseProblems(name, runOf(name, { file }))[0]).toContain(
        `no case of ${K1_SUITE}/${file} named the fault "${name}"`,
      );
      expect(faultCaseProblems(name, runOf(name), '/nowhere')[0]).toContain('does not exist');
    }
  });

  it("runs K1 with its own configuration, whose long files are the suite's", () => {
    expect(existsSync(join(repoRoot, K1_CONFIG))).toBe(true);
    const files = readdirSync(join(repoRoot, K1_SUITE));
    expect(LONG_FILES.filter((file) => !files.includes(file))).toEqual([]);
  });
});
