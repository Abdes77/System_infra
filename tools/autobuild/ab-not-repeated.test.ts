// Selftest of autobuild/ab.mjs: the gate after a review leaves out the package tests only when they
// passed on a pushed commit and nothing but reports and briefs changed since (the coordinator's
// order 1454). Each case runs the real script on a throwaway repository with a remote of its own; a
// stand-in for `pnpm` and for tools/verify.mjs writes down every command that ran.
import { type SpawnSyncReturns, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '..', '..');
const CASE_MS = 120_000;
const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

type Check = string | { cmd: string; package_tests?: unknown; needs_env?: string[] };
type Out = Record<string, unknown> & { result?: string };
type GateRecord = {
  ran: string;
  tests_passed_on: string | null;
  because?: string;
  not_repeated?: string[];
  changed_since?: string[];
};

const TESTS = 'pnpm test packages/a packages/b';
const CONTRACT = 'pnpm test:contract packages/a/test/contract';
const STILL = ['typecheck', 'lint', 'check'].map((w) => `node tools/verify.mjs --only ${w}`);
const REPORT_LINE = 'grep -qx "STATUS: DONE" autobuild/reports/S1.md';
const CHECKS: Check[] = [TESTS, CONTRACT, ...STILL, REPORT_LINE];
const NOT_TESTS = STILL;
const WHOLE = [TESTS, CONTRACT, ...STILL];

type Setup = {
  checks?: Check[];
  step?: Record<string, unknown>;
  env?: Record<string, string>;
  /** Before the plan is committed. */
  files?: Record<string, string>;
  before?: (file: (f: string) => string) => void;
};

/** A repository whose step S1 was built, passed its gate and was pushed; its review is issued. */
function reviewed({ checks = CHECKS, step = {}, env: more = {}, files = {}, before }: Setup = {}) {
  const base = mkdtempSync(join(tmpdir(), 'ab-not-repeated-'));
  dirs.push(base);
  const [dir, remote, bin, ran] = ['work', 'remote.git', 'bin', 'ran.txt'].map((n) =>
    join(base, n),
  ) as [string, string, string, string];
  for (const d of [join(dir, 'autobuild', 'steps'), join(dir, 'tools'), bin]) {
    mkdirSync(d, { recursive: true });
  }
  writeFileSync(ran, '');
  // The stand-in fails while the file `fail` names its command; once, when it says `once`.
  const fail = join(base, 'fail');
  writeFileSync(
    join(bin, 'pnpm'),
    `#!/bin/sh\necho "pnpm $*" >> '${ran}'\nif [ -f '${fail}' ]; then rm '${fail}'; exit 1; fi\nif [ -x '${base}/during' ]; then '${base}/during'; fi\nexit 0\n`,
  );
  chmodSync(join(bin, 'pnpm'), 0o755);
  const config = join(base, 'gitconfig');
  writeFileSync(config, '[user]\n\tname = selftest\n\temail = selftest@example.invalid\n');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AUTOBUILD_SESSION: 'selftest',
    CLAUDE_CODE_REMOTE_SESSION_ID: '',
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: '1',
    PATH: `${bin}${delimiter}${process.env.PATH}`,
    ...more,
  };
  const run = (cmd: string, args: string[]): SpawnSyncReturns<string> =>
    spawnSync(cmd, args, { cwd: dir, env, encoding: 'utf8' });
  const git = (...a: string[]) => {
    const r = run('git', a);
    expect(r.status, `git ${a.join(' ')}: ${r.stderr}`).toBe(0);
    return r.stdout.trim();
  };
  const file = (f: string) => join(dir, f);
  const put = (f: string, text: string) => {
    mkdirSync(dirname(file(f)), { recursive: true });
    writeFileSync(file(f), text);
  };
  const ab = (...args: string[]): Out => {
    const r = run(process.execPath, [file('autobuild/ab.mjs'), ...args]);
    try {
      return JSON.parse(r.stdout);
    } catch {
      return { raw: r.stdout + r.stderr };
    }
  };
  copyFileSync(join(ROOT, 'autobuild', 'ab.mjs'), file('autobuild/ab.mjs'));
  put(
    'tools/verify.mjs',
    `import fs from 'node:fs';\nfs.appendFileSync(${JSON.stringify(ran)}, 'node tools/verify.mjs ' + process.argv.slice(2).join(' ') + '\\n');\n`,
  );
  put('packages/a/a.test.ts', 'the test\n');
  put('packages/a/b.test.ts', 'another test\n');
  put('.gitignore', 'autobuild/logs/\n');
  put('autobuild/reports/OLD.md', 'an older report\n');
  put('autobuild/steps/helper.mjs', '// a script\n');
  for (const [f, text] of Object.entries(files)) put(f, text);
  before?.(file);
  const plain = (id: string, depends: string[]) => ({
    ...{ id, title: `step ${id}`, milestone: 'M1', kind: 'build', model: 'opus' },
    ...{ effort: 'medium', why: 'selftest', depends_on: depends, covers: ['R1'] },
    ...{ checks: ['true'], review: null },
  });
  const steps = [
    {
      ...plain('S1', []),
      ...{ checks, review: { model: 'opus', effort: 'high' }, skip_verify: true },
      ...step,
    },
    { ...plain('S2', ['S1']), kind: 'accept' },
  ];
  for (const s of steps) {
    put(
      `autobuild/steps/${s.id}.md`,
      `# ${s.id}\n\n## Outcome\n\nx\n\n## Read\n\n- x\n\n## Done when\n\n- x\n`,
    );
  }
  const plan = {
    ...{ project: 'selftest', branch: 'track', verify: 'pnpm verify', models: ['opus'] },
    ...{ max_attempts: 2, requirements: { R1: 'x' }, milestones: [{ id: 'M1', title: 'one' }] },
    ...{ steps, kpis: [{ id: 'K1', name: 'k', target: 't', how: 'h', step: 'S2' }] },
  };
  put('autobuild/plan.json', `${JSON.stringify(plan, null, 2)}\n`);
  expect(run('git', ['init', '-q', '--bare', '-b', 'main', remote]).status).toBe(0);
  git('init', '-q', '-b', 'main');
  git('add', '-A');
  git('commit', '-q', '-m', 'main');
  git('remote', 'add', 'origin', remote);
  git('push', '-q', 'origin', 'main');
  git('checkout', '-q', '-b', 'track');
  expect(ab('init').result, JSON.stringify(ab('validate'))).not.toBe('error');

  const gate = () => ab('gate', '--wait', '60');
  const state = () => JSON.parse(readFileSync(file('autobuild/state.json'), 'utf8'));
  /** The commands that ran since the last call. */
  const took = () => {
    const all = readFileSync(ran, 'utf8').split('\n').filter(Boolean);
    writeFileSync(ran, '');
    return all;
  };
  const record = (): GateRecord => state().steps.S1.gate.review;
  return {
    ...{ base, dir, remote, fail, env, run, git, file, put, ab, gate, state, took, record },
  };
}
type Repo = ReturnType<typeof reviewed>;

/** The builder's work and the gate that passes it. */
function build(r: Repo) {
  expect(r.ab('next')).toMatchObject({ action: 'build', id: 'S1' });
  r.put('packages/a/a.test.ts', 'the test, changed\n');
  r.put('autobuild/reports/S1.md', 'STATUS: DONE\n\nbuilt\n');
  return r.gate();
}
/** Built, passed and pushed; the reviewer wrote a report and nothing else. */
function ready(setup?: Setup) {
  if (setup) return made(setup);
  // The plain one is made once and put back for each case, at the same place.
  kept ??= { r: made(), copy: '' };
  const { r } = kept;
  if (!kept.copy) {
    kept.copy = `${r.base}.kept`;
    dirs.push(kept.copy);
    cpSync(r.base, kept.copy, { recursive: true, preserveTimestamps: true });
  } else {
    rmSync(r.base, { recursive: true, force: true });
    cpSync(kept.copy, r.base, { recursive: true, preserveTimestamps: true });
  }
  return r;
}
let kept: { r: ReturnType<typeof made>; copy: string } | undefined;

function made(setup?: Setup) {
  const r = reviewed(setup);
  expect(build(r)).toMatchObject({ result: 'pass', done: false, next: { action: 'review' } });
  const built = r.git('rev-parse', 'HEAD');
  expect(r.state().current).toMatchObject({ phase: 'review', built });
  r.took();
  r.put('autobuild/reports/S1.review.md', 'Nothing to correct.\n');
  return { ...r, built };
}

/** The gate of the review passes and ran everything, for this reason. */
function expectWhole(r: ReturnType<typeof ready>, why: string | RegExp, all: string[] = WHOLE) {
  const g = r.gate();
  expect(g, JSON.stringify(g)).toMatchObject({ result: 'pass', done: true });
  expect(r.took()).toEqual(all);
  const { ran, because, tests_passed_on } = r.record();
  expect({ ran, tests_passed_on }).toEqual({
    ran: 'whole',
    // Where the files cannot be read, nobody knows what the commit holds.
    tests_passed_on: String(why).includes('read the working tree')
      ? null
      : 'the commit that carries this line',
  });
  expect(because).toMatch(why);
  expect(readFileSync(r.file('autobuild/reports/S1.review.md'), 'utf8')).not.toContain(
    'not repeated',
  );
}

describe('ab.mjs: the package tests after a review', () => {
  it(
    'are not repeated when only the report was written; the rest runs, and state and report say so',
    () => {
      const r = ready();
      expect(r.state().steps.S1.gate.build).toMatchObject({
        ran: 'whole',
        tests_passed_on: r.built,
      });
      const g = r.gate();
      expect(g).toMatchObject({
        ...{ result: 'pass', done: true, review: 'applied' },
        tests_not_repeated: { passed_on: r.built, commands: 2 },
      });
      expect(r.took()).toEqual(NOT_TESTS);
      expect(r.record()).toMatchObject({
        ...{ ran: 'without the package tests', tests_passed_on: r.built },
        ...{ not_repeated: [TESTS, CONTRACT], changed_since: ['autobuild/reports/S1.review.md'] },
      });
      const report = r.git('show', 'HEAD:autobuild/reports/S1.review.md');
      expect(report).toContain('Nothing to correct.');
      expect(report).toContain(`passed on the pushed commit ${r.built}`);
      expect(report).toContain(`- \`${TESTS}\`\n- \`${CONTRACT}\``);
      expect(report).toContain(
        'Changed since that commit, `autobuild/state.json` apart: `autobuild/reports/S1.review.md`.',
      );
    },
    CASE_MS,
  );

  it(
    'nor when the report of the step, another report and a new brief changed, committed or not',
    () => {
      const r = ready();
      r.put('autobuild/reports/S1.md', 'STATUS: DONE\n\nbuilt, a word added\n');
      r.git('add', '-A');
      r.git('commit', '-q', '-m', 'the track session writes');
      r.put('autobuild/reports/OLD.md', 'an older report, a word added\n');
      r.put('autobuild/steps/S1-NOTES.md', 'notes\n');
      expect(r.gate()).toMatchObject({ result: 'pass', done: true });
      expect(r.took()).toEqual(NOT_TESTS);
      expect(r.record().changed_since).toEqual([
        ...['autobuild/reports/OLD.md', 'autobuild/reports/S1.md'],
        ...['autobuild/reports/S1.review.md', 'autobuild/steps/S1-NOTES.md'],
      ]);
    },
    CASE_MS,
  );

  it(
    'a check that fails fails the gate all the same, and what the next try repairs brings them back',
    () => {
      const r = ready();
      r.put('autobuild/reports/S1.md', 'STATUS: done?\n');
      expect(r.gate()).toMatchObject({ result: 'fail', next: { action: 'review' } });
      expect(r.took()).toEqual(NOT_TESTS);
      r.put('autobuild/reports/S1.md', 'STATUS: DONE\n\nbuilt\n');
      r.put('packages/a/a.test.ts', 'the test, repaired in the review\n');
      r.put('autobuild/reports/S1.review.md', 'Repaired.\n');
      expectWhole(r, /changed since: packages\/a\/a\.test\.ts \(M\)/);
    },
    CASE_MS,
  );
});

describe('ab.mjs: the whole gate comes back after a review', () => {
  type Change = [string, (r: ReturnType<typeof ready>) => void, RegExp];
  it.each<Change>([
    [
      'a file of the code changed',
      (r) => r.put('packages/a/a.test.ts', 'x\n'),
      /a\.test\.ts \(M\)/,
    ],
    ['a new file, not added', (r) => r.put('packages/a/new.ts', 'x\n'), /new\.ts \(A\)/],
    [
      'a changed file git was told to overlook',
      (r) => {
        r.git('update-index', '--assume-unchanged', 'packages/a/a.test.ts');
        r.put('packages/a/a.test.ts', 'x\n');
      },
      /a\.test\.ts \(M\)/,
    ],
    [
      'a repair that was committed',
      (r) => {
        r.put('packages/a/a.test.ts', 'x\n');
        r.git('commit', '-q', '-am', 'repair');
      },
      /a\.test\.ts \(M\)/,
    ],
    ['a deleted report', (r) => rmSync(r.file('autobuild/reports/OLD.md')), /OLD\.md \(D\)/],
    [
      'a renamed report',
      (r) => renameSync(r.file('autobuild/reports/OLD.md'), r.file('autobuild/reports/OLDER.md')),
      /OLD\.md \(D\)/,
    ],
    ['another file of the run', (r) => r.put('autobuild/NOTES.md', 'x\n'), /NOTES\.md \(A\)/],
    [
      'a script among the briefs',
      (r) => r.put('autobuild/steps/helper.mjs', 'x\n'),
      /helper\.mjs \(M\)/,
    ],
    [
      'a file in a folder below the reports',
      (r) => r.put('autobuild/reports/pictures/a.md', 'x\n'),
      /pictures\/a\.md \(A\)/,
    ],
    [
      'a report that is a link to another file',
      (r) => symlinkSync('../../packages/a/a.test.ts', r.file('autobuild/reports/LINK.md')),
      /LINK\.md \(A\)/,
    ],
    [
      'a report that became a program',
      (r) => chmodSync(r.file('autobuild/reports/OLD.md'), 0o755),
      /OLD\.md \(M\)/,
    ],
    [
      'a merge, whatever it brought',
      (r) => {
        const side = r.git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'side');
        r.git('merge', '-q', '--no-ff', '-m', 'merge', side);
      },
      /something was merged since/,
    ],
    [
      'a merge that is not finished',
      (r) => {
        const side = r.git('commit-tree', 'main^{tree}', '-p', 'main', '-m', 'side');
        r.git('merge', '-q', '--no-ff', '--no-commit', side);
      },
      /a merge is not finished/,
    ],
    [
      'a stand-in for the passed commit, known to this checkout only',
      (r) => {
        r.put('packages/a/a.test.ts', 'x\n');
        r.git('add', 'packages');
        const tree = r.git('write-tree');
        r.git('replace', 'HEAD', r.git('commit-tree', tree, '-p', 'HEAD^', '-m', 'stand-in'));
      },
      /a\.test\.ts \(M\)/,
    ],
    [
      'the passed commit is no longer on the remote',
      (r) => r.git('push', '-q', '-f', 'origin', 'main:track'),
      /not on the remote/,
    ],
    [
      'the remote has no such branch, whatever the local name of it says',
      (r) => {
        r.git('push', '-q', 'origin', ':track');
        r.git('update-ref', 'refs/remotes/origin/track', 'HEAD');
      },
      /not on the remote/,
    ],
    [
      'the remote does not answer',
      (r) => renameSync(r.remote, `${r.remote}.gone`),
      /the remote did not say/,
    ],
    [
      'the remote is another one',
      (r) => r.git('remote', 'set-url', 'origin', `${r.remote}/../other.git`),
      /another one than when the review began/,
    ],
    [
      'the passed commit was taken out of the branch',
      (r) => {
        r.git('commit', '-q', '--amend', '--no-edit', '-m', 'amended');
      },
      /is not in this branch/,
    ],
    [
      'the working tree cannot be read',
      (r) => {
        mkdirSync(r.file('packages/inner'));
        r.run('git', ['init', '-q', r.file('packages/inner')]);
      },
      /could not read the working tree/,
    ],
  ])(
    '%s',
    (_what, change, why) => {
      const r = ready();
      r.git('add', '-N', '.'); // whatever the index says, the files decide
      r.git('reset', '-q');
      change(r);
      expectWhole(r, why);
    },
    CASE_MS,
  );

  const READS: [string, string][] = [
    ['names it', "const f = 'autobuild/reports/S1.review.md';"],
    ['names it in a private field', "#f = read('S1.review.md');"],
    ['names it after a comment', "/* x */ read('S1.review.md');"],
    ['lists the folder', "readdirSync(join(ROOT, 'autobuild/reports'));"],
    ['puts the name together', "join(ROOT, 'autobuild', 'steps', id + '.md');"],
    ['does so over several lines', "join(\n  ROOT,\n  'autobuild',\n  'reports',\n);"],
  ];
  it.each(READS)(
    'code that may read a changed file: it %s',
    (_what, text) => {
      const r = ready({ files: { 'packages/b/reads.test.ts': `${text}\n` } });
      expectWhole(r, /code may read a changed file: packages\/b\/reads\.test\.ts:\d/);
    },
    CASE_MS,
  );

  // Being on the list excuses that a file names the folder, never that it names a changed report.
  it(
    'a file on the list of the script that names the changed report; not one that names the folder',
    () => {
      const at = 'tools/checks/frozen.mjs';
      const folder = "const reports = 'autobuild/reports/';\n";
      const names = ready({ files: { [at]: `${folder}read('S1.review.md');\n` } });
      expectWhole(names, /code may read a changed file: tools\/checks\/frozen\.mjs:2/);
      const lists = ready({ files: { [at]: folder } });
      expect(lists.gate()).toMatchObject({ result: 'pass', done: true });
      expect(lists.took()).toEqual(NOT_TESTS);
    },
    CASE_MS,
  );

  it(
    'a link among the code, for it may lead there; not a name in a comment',
    () => {
      const link = ready({
        before: (file) => symlinkSync('../../autobuild/reports/OLD.md', file('packages/a/fix.md')),
      });
      expectWhole(link, /code may read a changed file: packages\/a\/fix\.md \(a link\)/);
      const comment = ready({
        files: {
          'packages/b/says.test.ts':
            '// by autobuild/reports/S1.review.md\n/** autobuild/steps/S1.md */\n',
          'packages/b/says.sql': '-- by autobuild/steps/S1.md\n',
        },
      });
      comment.gate();
      expect(comment.took()).toEqual(NOT_TESTS);
    },
    CASE_MS,
  );

  it(
    'a report that was a program before',
    () => {
      const r = ready({ before: (file) => chmodSync(file('autobuild/reports/OLD.md'), 0o755) });
      chmodSync(r.file('autobuild/reports/OLD.md'), 0o644);
      expectWhole(r, /OLD\.md \(M\)/);
    },
    CASE_MS,
  );

  it.each(['grep', 'ls-tree', 'diff-tree'])(
    'git fails at %s',
    (verb) => {
      const r = ready();
      const real = spawnSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).stdout.trim();
      // Only the listing of whole trees: `--raw` of diff-tree and `-r` of ls-tree.
      const what = { grep: '$2" = "-I', 'ls-tree': '$2" = "-r', 'diff-tree': '$4" = "--raw' }[verb];
      const shim = `#!/bin/sh\nif [ "$1" = ${verb} ] && [ "${what}" ]; then echo broken >&2; exit 128; fi\nexec '${real}' "$@"\n`;
      writeFileSync(join(r.base, 'bin', 'git'), shim);
      chmodSync(join(r.base, 'bin', 'git'), 0o755);
      expectWhole(r, /it could not be told: git .* failed \(128\): broken/);
    },
    CASE_MS,
  );

  it(
    'files changed while the checks ran: nothing is decided, then the whole gate',
    () => {
      const r = ready({ checks: [...CHECKS, 'pnpm last'] });
      const during = join(r.base, 'during');
      writeFileSync(during, `#!/bin/sh\necho x > '${r.file('packages/a/a.test.ts')}'\n`);
      chmodSync(during, 0o755);
      expect(r.gate()).toMatchObject({ result: 'running' });
      expect(r.took()).toEqual([...NOT_TESTS, 'pnpm last']);
      expect(r.state().current).toMatchObject({ phase: 'review' });
      expectWhole(r, /files changed while the checks ran/, [...WHOLE, 'pnpm last']);
    },
    CASE_MS,
  );

  it.each<[string, Setup, string[], RegExp]>([
    [
      'the step runs the whole verify',
      { step: { skip_verify: false } },
      ['pnpm verify', ...WHOLE],
      /whole verify/,
    ],
    ['the step accepts', { step: { kind: 'accept' } }, WHOLE, /closes or accepts/],
    ['the step closes a milestone', { step: { kind: 'integrate' } }, WHOLE, /closes or accepts/],
    ...STILL.map((gone): [string, Setup, string[], RegExp] => [
      `its checks lack ${gone}`,
      { checks: CHECKS.filter((c) => c !== gone) },
      WHOLE.filter((c) => c !== gone),
      new RegExp(`do not run ${gone.split(' ').at(-1)}$`),
    ]),
    [
      'no command is of package tests',
      { checks: [...STILL, 'pnpm test:e2e e2e/a.spec.ts', `${TESTS} | cat`] },
      [...STILL, 'pnpm test:e2e e2e/a.spec.ts', TESTS],
      /no command of package tests/,
    ],
  ])(
    '%s',
    (_what, setup, all, why) => {
      expectWhole(ready(setup), why, all);
    },
    CASE_MS,
  );

  it(
    'a command that failed once in the gate before runs again, the others do not',
    () => {
      const r = reviewed();
      writeFileSync(r.fail, '');
      expect(build(r)).toMatchObject({ result: 'pass', flaky_checks: [TESTS] });
      r.took();
      r.put('autobuild/reports/S1.review.md', 'Nothing.\n');
      expect(r.gate()).toMatchObject({ result: 'pass', done: true });
      expect(r.took()).toEqual([TESTS, ...STILL]);
      expect(r.record().not_repeated).toEqual([CONTRACT]);
    },
    CASE_MS,
  );

  it(
    'a command the gate before had skipped runs',
    () => {
      const late = 'pnpm test packages/late';
      const r = ready({ checks: [...CHECKS, { cmd: late, needs_env: ['LATE_KEY'] }] });
      r.env.LATE_KEY = 'x';
      expect(r.gate()).toMatchObject({ result: 'pass', done: true });
      expect(r.took()).toEqual([...NOT_TESTS, late]);
    },
    CASE_MS,
  );

  it(
    'the commit is not what the tests saw: a file was written while they ran',
    () => {
      const r = reviewed();
      const during = join(r.base, 'during');
      writeFileSync(during, `#!/bin/sh\necho late > '${r.file('packages/a/b.test.ts')}'\n`);
      chmodSync(during, 0o755);
      expect(build(r)).toMatchObject({ result: 'pass', done: false });
      rmSync(during);
      expect(r.state().steps.S1.gate.build.tests_passed_on).toBeNull();
      r.took();
      r.put('autobuild/reports/S1.review.md', 'Nothing.\n');
      expectWhole({ ...r, built: '' }, /not what the checks saw \(packages\/a\/b\.test\.ts\)/);
    },
    CASE_MS,
  );

  it(
    'a run begun under an older version of the script knows no such commit',
    () => {
      const r = ready();
      for (const f of ['autobuild/state.json', 'autobuild/logs/guard.json']) {
        const text = readFileSync(r.file(f), 'utf8');
        const s = JSON.parse(f.endsWith('state.json') ? text : JSON.parse(text).state);
        delete s.current.tested;
        const now = `${JSON.stringify(s, null, 2)}\n`;
        writeFileSync(r.file(f), f.endsWith('state.json') ? now : '{}');
      }
      expectWhole(r, /no commit is known/);
    },
    CASE_MS,
  );
});

describe('ab.mjs: what the state says of a gate that was whole', () => {
  it(
    'no commit when files changed while the checks of the review ran',
    () => {
      const r = ready();
      r.put('packages/a/a.test.ts', 'repaired\n');
      const during = join(r.base, 'during');
      writeFileSync(during, `#!/bin/sh\necho late > '${r.file('packages/a/b.test.ts')}'\n`);
      chmodSync(during, 0o755);
      expect(r.gate()).toMatchObject({ result: 'pass', done: true });
      expect(r.record()).toMatchObject({
        ...{ ran: 'whole', tests_passed_on: null },
        no_commit_because: 'files changed while the checks ran, or could not be read',
      });
    },
    CASE_MS,
  );

  it(
    'no commit when no command ran tests; the verify is one',
    () => {
      const none = reviewed({ checks: STILL, step: { review: null } });
      expect(build(none)).toMatchObject({ result: 'pass', done: true });
      expect(none.state().steps.S1.gate.build).toMatchObject({
        ...{ ran: 'whole', tests_passed_on: null, no_commit_because: 'no command ran tests' },
      });
      const verify = reviewed({ checks: STILL, step: { review: null, skip_verify: false } });
      expect(build(verify)).toMatchObject({ result: 'pass', done: true });
      expect(verify.state().steps.S1.gate.build.tests_passed_on).toMatch(/this line/);
    },
    CASE_MS,
  );

  it(
    'nothing of a gate that passed and whose commit was rejected',
    () => {
      const r = ready();
      const hook = r.file('.git/hooks/pre-commit');
      mkdirSync(dirname(hook), { recursive: true });
      writeFileSync(hook, '#!/bin/sh\nexit 1\n');
      chmodSync(hook, 0o755);
      expect(r.gate()).toMatchObject({ result: 'fail' });
      expect(r.took()).toEqual(NOT_TESTS);
      expect(r.state().steps.S1.gate).toMatchObject({ build: { tests_passed_on: r.built } });
      expect(r.record()).toBeUndefined();
    },
    CASE_MS,
  );
});

describe('ab.mjs: which commands are package tests', () => {
  const plain = [
    'pnpm test packages/a',
    'pnpm test packages/a/test/x.test.ts tools/ --shard 1/2',
    'pg_ctlcluster 16 main start >/dev/null 2>&1; pnpm test packages/a',
    'pg_ctlcluster 16 main start 2>/dev/null; ERP_SLOW_TESTS=1 pnpm test packages/a',
    'pnpm test packages/a && pnpm test:contract packages/a',
    'pnpm test tools/checks/test',
    'pnpm test packages/blocks/test/settings/settings.test.tsx packages/npm/cat.test.ts',
  ];
  const others = [
    'pnpm test',
    'pnpm test packages/a; true',
    'pnpm test packages/a || true',
    'pnpm test packages/a && touch done',
    'pnpm test packages/$(echo a)',
    'pnpm test packages/a > out.txt',
    'pnpm test:pwa packages/a',
    'pnpm test --run',
    'pnpm test packages/a -u',
    'pnpm test autobuild/steps/x.test.ts',
    'echo pnpm test packages/a',
  ];
  it(
    'the plain forms and a marked one are left out, everything else runs',
    () => {
      const marked = 'if pnpm test packages/marked > out.log 2>&1; then exit 0; fi; exit 1';
      const r = ready({
        checks: [...plain, ...others, { cmd: marked, package_tests: true }, ...STILL],
        files: { '.gitignore': 'autobuild/logs/\nout.*\ndone\n' },
      });
      expect(r.gate()).toMatchObject({ result: 'pass', done: true });
      expect(r.record().not_repeated).toEqual([...plain, marked]);
      const ran = r.took();
      expect(ran.filter((c) => c.startsWith('node'))).toEqual(STILL);
      // `echo pnpm …` and nothing else of `others` runs without the stand-in.
      expect(ran.filter((c) => c.startsWith('pnpm'))).toHaveLength(others.length - 1);
    },
    CASE_MS,
  );

  it.each<[string, unknown, string]>([
    ['no tests', true, 'pnpm build packages/a'],
    ['a check', true, 'pnpm test packages/a && node tools/checks/run.mjs'],
    ['a check by another name', true, 'pnpm test packages/a && pnpm run check'],
    ['a walk into the folder', true, 'pnpm test packages/a && cd autobuild && ls reports'],
    ['the verify', true, 'pnpm test packages/a && pnpm verify'],
    ['a report', true, 'pnpm test packages/a && grep -q x autobuild/reports/S1.md'],
    ['the state', true, 'pnpm test packages/a && cat autobuild/state.json'],
    ['another value', 'yes', 'pnpm test packages/a'],
  ])(
    'the plan may not mark %s',
    (_what, mark, cmd) => {
      const r = ready();
      const plan = JSON.parse(readFileSync(r.file('autobuild/plan.json'), 'utf8'));
      plan.steps[0].checks.push({ cmd, package_tests: mark });
      r.put('autobuild/plan.json', JSON.stringify(plan));
      expect(JSON.stringify(r.ab('validate'))).toContain('package_tests may only be true');
    },
    CASE_MS,
  );
});

// The rule rests on this: no test reads a report or a brief of this repository. The list is the one
// of the script, where each file has its reason; anything else found brings the whole gate back.
it('code that names the folder of the reports or briefs is on the list of the script', () => {
  const script = readFileSync(join(ROOT, 'autobuild', 'ab.mjs'), 'utf8');
  const list = /^const KNOWN = \[\n([^\]]*)\];$/m.exec(script)?.[1] ?? '';
  const known = [...list.matchAll(/'([^']+)'/g)].map((m) => m[1] as string);
  expect(known.length).toBeGreaterThan(5);
  const named = spawnSync('git', ['grep', '-lI', 'autobuild', '--', ':!*.md', ':!autobuild'], {
    ...{ cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 },
  });
  expect(named.status, named.stderr).toBe(0);
  const found = named.stdout
    .split('\n')
    .filter((f) => f && existsSync(join(ROOT, f)))
    .filter((f) => {
      const code = readFileSync(join(ROOT, f), 'utf8')
        .replace(/^\s*\/\*[\s\S]*?\*\//gm, '')
        .replace(f.endsWith('.sql') ? /^\s*--.*$/gm : /^\s*(\/\/|\*\s).*$/gm, '');
      return /autobuild['"`]?(,\s*['"`]|\/)(reports|steps)\b/.test(code);
    });
  // The recorded exceptions of e2e-gate name a review each while there are any: the file stays on the
  // list when it is empty, and may be found or not. Every other one has to be found.
  const exceptions = 'tools/e2e-gate-allow.json';
  expect([...new Set([...found, exceptions])].sort()).toEqual(known);
});
