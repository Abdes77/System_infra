// The lists of the K1 self-test (FAULT_CASES): a file or a case that is gone, or that no longer
// names its leak, is a problem; and K1's own configuration takes the files of the suite.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { closeConnections, K1_DATABASE } from '../../../packages/db/src/testing.ts';
import { coverageOf, K1_CONFIG, K1_SUITE } from '../k1.mjs';
import { LONG_FILES } from '../k1.vitest.config.ts';
import {
  FAULT_CASES,
  faultCaseProblems,
  faultPaths,
  LEFT_OUT,
  SCRATCH_DATABASE,
} from '../k1-selftest.mjs';
import { repoRoot } from '../lib.mjs';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const lists = FAULT_CASES as Record<string, { files: string[]; cases: string[] }[]>;
const failure = (file: string, title: string) =>
  `${join(repoRoot, K1_SUITE, file)}: ${title}\nAssertionError: x`;
/** The failures of a run in which every case of the fault's list failed in the first of its files. */
const failuresOf = (name: string): string[] =>
  (lists[name] ?? []).flatMap(({ files, cases }) => [
    ...cases.map((title) => failure(files[0] as string, title)),
    ...files.slice(1).map((file) => failure(file, 'another case')),
  ]);

/** The files Vitest would run for the suite with the arguments, relative to the repository. */
function listed(...args: string[]): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'k1-files-'));
  const out = join(dir, 'files.json');
  try {
    const run = spawnSync(
      'pnpm',
      ['exec', 'vitest', 'list', K1_SUITE, '--filesOnly', `--json=${out}`, ...args],
      { cwd: repoRoot, env: { ...process.env, ERP_CONTRACT: '1' }, encoding: 'utf8' },
    );
    if (!existsSync(out)) throw new Error(run.stderr);
    const files = JSON.parse(readFileSync(out, 'utf8')) as { file: string }[];
    return files.map((f) => f.file.slice(repoRoot.length + 1)).sort();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

it('looks for the planted leaks on connections handed on, as K1 itself runs', () => {
  expect(SCRATCH_DATABASE).toMatch(K1_DATABASE);
});

describe('the lists of the K1 self-test', () => {
  it('holds files of the suite and at least one case for each', () => {
    expect(Object.keys(lists)).toEqual(['policy', 'membership', 'handoff', 'workspace-host']);
    for (const [name, entries] of Object.entries(lists)) {
      const files = entries.flatMap((e) => e.files);
      for (const { cases } of entries) expect(cases.length, name).toBeGreaterThan(0);
      for (const file of [...files, ...Object.keys((LEFT_OUT as never)[name] ?? {})]) {
        expect(existsSync(join(repoRoot, K1_SUITE, file)), file).toBe(true);
      }
      const paths = name === 'policy' ? [K1_SUITE] : files.map((file) => `${K1_SUITE}/${file}`);
      expect(faultPaths(name)).toEqual(paths);
      expect(faultPaths(name, true)).toEqual([K1_SUITE]);
    }
  });

  it('turns red when a case or a file no longer names the leak, a case fails in another file only, or a file is gone', () => {
    for (const [name, entries] of Object.entries(lists)) {
      const failures = failuresOf(name);
      expect(faultCaseProblems(name, { failures }), name).toEqual([]);
      const { files, cases } = entries[0] as { files: string[]; cases: string[] };
      const title = cases[0] as string;
      const silent = failures.filter((f) => !f.includes(`: ${title}\n`));
      expect(faultCaseProblems(name, { failures: silent }).join('\n')).toContain(title);
      const elsewhere = [...silent, failure('org-units.test.ts', title)];
      expect(faultCaseProblems(name, { failures: elsewhere }).join('\n')).toContain(title);
      const gone = failures.filter((f) => !f.includes(`/${files[0]}: `));
      expect(faultCaseProblems(name, { failures: gone }).join('\n')).toContain(
        `no case of ${K1_SUITE}/${files[0]} named the fault "${name}"`,
      );
      expect(faultCaseProblems(name, { failures }, { root: '/nowhere' })[0]).toContain(
        'does not exist',
      );
    }
  });

  it('with --whole, turns red on a file that names a leak and is neither listed nor left out', () => {
    const failures = [...failuresOf('handoff'), failure('offline.test.ts', 'x')];
    expect(faultCaseProblems('handoff', { failures }, { whole: true })).toEqual([]);
    const more = [...failures, failure('org-units.test.ts', 'x')];
    expect(faultCaseProblems('handoff', { failures: more })).toEqual([]);
    expect(faultCaseProblems('handoff', { failures: more }, { whole: true })).toEqual([
      'org-units.test.ts names the fault "handoff": list it or say in LEFT_OUT why not',
    ]);
  });
});

describe('the files and the coverage of K1', () => {
  it('takes exactly the files `vitest run` takes for the suite with the ordinary configuration', () => {
    const files = listed(`--config=${K1_CONFIG}`);
    expect(files.length).toBeGreaterThan(50);
    expect(files).toEqual(listed());
  }, 120_000);

  it('starts long files first that are files of the suite', () => {
    const files = readdirSync(join(repoRoot, K1_SUITE));
    expect(LONG_FILES.filter((file) => !files.includes(file))).toEqual([]);
  });

  it('counts a table or a procedure covered only by a case that ran', () => {
    const expected = { tables: ['records'], procedures: ['me.get'], jobs: [] };
    const cases = (status: string) =>
      ['tenant table records: x', 'tenant procedure me.get: x'].map((title) => ({ title, status }));
    for (const status of ['skipped', 'todo', 'pending']) {
      expect(coverageOf(cases(status), expected).missing, status).toEqual([
        'table records',
        'procedure me.get',
      ]);
    }
    for (const status of ['passed', 'failed']) {
      expect(coverageOf(cases(status), expected).missing, status).toEqual([]);
    }
  });
});
