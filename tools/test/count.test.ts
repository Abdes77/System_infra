// tools/test/count.mjs: the test-count guard of track TVSP. Small vitest JSON reports are written
// to a temporary folder; the tool runs as every later step runs it.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '..', '..');
const tool = join(root, 'tools/test/count.mjs');
const dir = mkdtempSync(join(tmpdir(), 'count-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Status = 'passed' | 'failed' | 'skipped' | 'pending' | 'todo';
type Test = { ancestorTitles: string[]; title: string; status: Status; duration: number };
type FileResult = {
  name: string;
  status: 'passed' | 'failed';
  startTime: number;
  endTime: number;
  message: string;
  assertionResults: Test[];
};

const t = (title: string, status: Status = 'passed', ancestors = ['suite']): Test => ({
  ancestorTitles: ancestors,
  title,
  status,
  duration: 5,
});
const file = (path: string, tests: Test[], status?: 'passed' | 'failed'): FileResult => ({
  name: join(root, path),
  status: status ?? (tests.some((x) => x.status === 'failed') ? 'failed' : 'passed'),
  startTime: 1000,
  endTime: 1000 + 10 * tests.length,
  message: '',
  assertionResults: tests,
});

let n = 0;
function report(files: FileResult[]): string {
  const path = join(dir, `report-${++n}.json`);
  writeFileSync(path, JSON.stringify({ success: true, testResults: files }));
  return path;
}

function count(...args: string[]) {
  const r = spawnSync('node', [tool, ...args], { cwd: root, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}

const A = 'packages/a/test/a.test.ts';
const B = 'packages/b/test/b.test.ts';
const C = 'packages/c/test/c.test.ts';
const baseFiles = () => [
  file(A, [t('one'), t('two'), t('two'), t('skipped one', 'skipped')]),
  file(B, [t('three'), t('four', 'passed', [])]),
];

function baseline(files = baseFiles(), extra: string[] = []): string {
  const path = join(dir, `baseline-${++n}.json`);
  const r = count('--write', path, report(files), ...extra);
  expect(r.status, r.out).toBe(0);
  return path;
}

describe('count.mjs --write and --show', () => {
  it('writes the files, names as multisets and the totals with repository-relative paths', () => {
    const path = baseline();
    const b = JSON.parse(readFileSync(path, 'utf8'));
    expect(Object.keys(b.files)).toEqual([A, B]);
    expect(b.files[A]).toEqual({
      tests: 4,
      skipped: 1,
      names: { 'suite > one': [1, 0], 'suite > two': [2, 0], 'suite > skipped one': [1, 1] },
    });
    expect(b.files[B].names).toEqual({ 'suite > three': [1, 0], four: [1, 0] });
    expect([b.tests, b.skipped]).toEqual([6, 1]);
    expect(b.commit).toBeTruthy();
    expect(b.sources).toHaveLength(1);
    expect(b.rerun).toBeNull();
    const shown = count('--show', path);
    expect(shown.status).toBe(0);
    expect(shown.out).toContain('2 files, 6 tests (1 skipped)');
  });

  it('refuses a failed test, a failed file and one file in two reports', () => {
    const out = join(dir, 'refused.json');
    let r = count('--write', out, report([file(A, [t('one'), t('bad', 'failed')])]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`${A} > suite > bad`);
    r = count('--write', out, report([file(A, [], 'failed')]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`failed file: ${A}`);
    r = count('--write', out, report([file(A, [t('one')])]), report([file(A, [t('one')])]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`file in two reports: ${A}`);
  });

  it('--show exits 1 on an unreadable baseline', () => {
    expect(count('--show', join(dir, 'missing.json')).status).toBe(1);
  });
});

describe('count.mjs --compare', () => {
  const b = baseline();

  it('passes a clean compare', () => {
    const r = count('--compare', b, report(baseFiles()));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(
      'count: 2 files, 6 tests (1 skipped); baseline 2 files, 6 tests (1 skipped); added 0 tests in 0 files',
    );
  });

  it('reads every report of a directory', () => {
    const sub = join(dir, 'shards');
    mkdirSync(sub);
    const [a, bb] = baseFiles();
    writeFileSync(join(sub, '1.json'), JSON.stringify({ testResults: [a] }));
    writeFileSync(join(sub, '2.json'), JSON.stringify({ testResults: [bb] }));
    expect(count('--compare', b, sub).status).toBe(0);
  });

  it('fails a removed test, also one of two repeated names', () => {
    let r = count(
      '--compare',
      b,
      report([file(A, [t('one'), t('two'), t('two')]), baseFiles()[1]]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${A} > suite > skipped one`);
    r = count(
      '--compare',
      b,
      report([file(A, [t('one'), t('two'), t('skipped one', 'skipped')]), baseFiles()[1]]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${A} > suite > two (baseline 2, now 1)`);
  });

  it('fails a removed file', () => {
    const r = count('--compare', b, report([baseFiles()[0]]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`baseline file missing: ${B}`);
  });

  it('fails a renamed test that --moves does not list', () => {
    const r = count(
      '--compare',
      b,
      report([baseFiles()[0], file(B, [t('three again'), t('four', 'passed', [])])]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${B} > suite > three`);
  });

  it('fails a newly skipped test (skipped, pending or todo)', () => {
    for (const status of ['skipped', 'pending', 'todo'] as const) {
      const r = count(
        '--compare',
        b,
        report([baseFiles()[0], file(B, [t('three', status), t('four', 'passed', [])])]),
      );
      expect(r.status).toBe(1);
      expect(r.out).toContain(`test newly skipped: ${B} > suite > three`);
    }
  });

  it('fails a failed test and a failed file, naming them', () => {
    let r = count(
      '--compare',
      b,
      report([baseFiles()[0], file(B, [t('three', 'failed'), t('four', 'passed', [])])]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`failed test: ${B} > suite > three`);
    r = count(
      '--compare',
      b,
      report([baseFiles()[0], { ...baseFiles()[1], status: 'failed', message: 'afterAll hook' }]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`failed file: ${B} (afterAll hook)`);
  });

  it('fails when no report is given or found', () => {
    expect(count('--compare', b).out).toContain('no report was given or found');
    expect(count('--compare', b).status).toBe(1);
    const empty = join(dir, 'empty');
    mkdirSync(empty);
    const r = count('--compare', b, empty);
    expect(r.status).toBe(1);
    expect(r.out).toContain('no report was given or found');
  });

  it('fails a file named in two reports', () => {
    const r = count('--compare', b, report(baseFiles()), report([baseFiles()[1]]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`file in two reports: ${B}`);
  });

  it('passes and lists an added file and an added test', () => {
    const r = count(
      '--compare',
      b,
      report([
        baseFiles()[0],
        file(B, [t('three'), t('four', 'passed', []), t('five')]),
        file(C, [t('six')]),
      ]),
    );
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('added 2 tests in 2 files');
    expect(r.out).toContain(`added: ${B} > suite > five`);
    expect(r.out).toContain(`added: ${C} > suite > six`);
  });

  it('passes a moved file and a renamed test only when --moves lists them', () => {
    const moved = report([baseFiles()[0], file(C, [t('three'), t('four', 'passed', [])])]);
    expect(count('--compare', b, moved).status).toBe(1);
    const moves = join(dir, 'moves.json');
    writeFileSync(moves, JSON.stringify({ files: { [B]: [C] } }));
    let r = count('--compare', b, moved, '--moves', moves);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`moved file: ${B} -> ${C}`);
    expect(r.out).toContain('added 0 tests in 0 files');

    const renamed = report([baseFiles()[0], file(B, [t('three again'), t('four', 'passed', [])])]);
    writeFileSync(
      moves,
      JSON.stringify({ tests: [{ file: B, from: 'suite > three', to: 'suite > three again' }] }),
    );
    r = count('--compare', b, renamed, '--moves', moves);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`renamed test: ${B} > suite > three -> suite > three again`);

    // A file split in two, one test renamed on the way.
    const split = report([
      baseFiles()[0],
      file(C, [t('three')]),
      file('packages/c/test/d.test.ts', [t('four renamed', 'passed', [])]),
    ]);
    writeFileSync(
      moves,
      JSON.stringify({
        files: { [B]: [C, 'packages/c/test/d.test.ts'] },
        tests: [{ file: B, from: 'four', to: 'four renamed' }],
      }),
    );
    r = count('--compare', b, split, '--moves', moves);
    expect(r.status, r.out).toBe(0);

    // A listed move does not excuse a lost test in the new file, nor a stale entry.
    writeFileSync(moves, JSON.stringify({ files: { [B]: [C] } }));
    r = count('--compare', b, report([baseFiles()[0], file(C, [t('three')])]), '--moves', moves);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${B} > four`);
    writeFileSync(
      moves,
      JSON.stringify({ tests: [{ file: B, from: 'suite > nothing', to: 'x' }] }),
    );
    r = count('--compare', b, report(baseFiles()), '--moves', moves);
    expect(r.status).toBe(1);
    expect(r.out).toContain(`moves: no baseline test ${B} > suite > nothing`);
  });

  it('--rerun replaces only the failed files and is refused for any other file', () => {
    const failing = report([
      baseFiles()[0],
      file(B, [t('three', 'failed'), t('four', 'passed', [])]),
    ]);
    let r = count('--compare', b, failing, '--rerun', report([baseFiles()[1]]));
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`rerun: ${B}`);
    // A rerun that fails again, or that also holds a file which did not fail.
    r = count(
      '--compare',
      b,
      failing,
      '--rerun',
      report([file(B, [t('three', 'failed'), t('four', 'passed', [])])]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`failed test: ${B} > suite > three (rerun)`);
    r = count('--compare', b, failing, '--rerun', report(baseFiles()));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`rerun refused: ${A} did not fail`);
    // A rerun that lacks the failed file, and one that loses a test there.
    r = count('--compare', b, failing, '--rerun', report([]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`rerun report lacks failed file: ${B}`);
    r = count('--compare', b, failing, '--rerun', report([file(B, [t('four', 'passed', [])])]));
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${B} > suite > three`);
  });

  it('--write takes the failed files from --rerun and records them', () => {
    const failing = report([
      baseFiles()[0],
      file(B, [t('three', 'failed'), t('four', 'passed', [])]),
    ]);
    const path = baseline(undefined, []);
    const out = join(dir, 'with-rerun.json');
    const rerun = report([baseFiles()[1]]);
    const r = count('--write', out, failing, '--rerun', rerun);
    expect(r.status, r.out).toBe(0);
    const w = JSON.parse(readFileSync(out, 'utf8'));
    expect(w.rerun).toBe(rerun);
    expect(w.rerunFiles).toEqual([B]);
    expect(w.files).toEqual(JSON.parse(readFileSync(path, 'utf8')).files);
  });
});

describe('count.mjs with test names that are Object.prototype keys', () => {
  it('counts `constructor`, `toString` and `__proto__` as ordinary names', () => {
    const odd = () => [
      file(A, [
        t('constructor', 'passed', []),
        t('toString', 'passed', []),
        t('__proto__', 'passed', []),
      ]),
    ];
    const path = baseline(odd());
    const b = JSON.parse(readFileSync(path, 'utf8'));
    expect(b.files[A].tests).toBe(3);
    expect(Object.entries(b.files[A].names)).toEqual([
      ['constructor', [1, 0]],
      ['toString', [1, 0]],
      ['__proto__', [1, 0]],
    ]);
    expect(count('--show', path).status).toBe(0);
    let r = count('--compare', path, report(odd()));
    expect(r.status, r.out).toBe(0);
    r = count(
      '--compare',
      path,
      report([file(A, [t('toString', 'passed', []), t('__proto__', 'passed', [])])]),
    );
    expect(r.status).toBe(1);
    expect(r.out).toContain(`test lost: ${A} > constructor`);
  });
});

describe('count.mjs --slowest', () => {
  it('prints the slowest files with project and share, then the slowest tests', () => {
    const r = count(
      '--slowest',
      '1',
      report([
        file(A, [t('one'), t('two')]),
        file('tools/x/x.test.ts', [{ ...t('slow'), duration: 4200 }]),
      ]),
    );
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain(`| 1 | ${A} | browser | 0.0 | 2 | 66.7% |`);
    expect(r.out).toContain('| 1 | tools/x/x.test.ts | suite > slow | 4.2 | passed |');
  });
});
