// Selftest of autobuild/ab.mjs: replan and the plan guard (docs/DECISIONS.md, TAB1).
// Each case runs the real script on a throwaway git repository with a tiny plan: a step that
// fails into rescue, is replaced by rescue children, and the guard around the issued step.
import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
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
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const AB = join(import.meta.dirname, '..', '..', 'autobuild', 'ab.mjs');
const dirs: string[] = [];

type Step = {
  id: string;
  title: string;
  milestone: string;
  kind: string;
  model: string;
  effort: string;
  why: string;
  depends_on: string[];
  covers: string[];
  checks: string[];
  review: null | { model: string; effort: string };
  skip_verify?: boolean;
  protect?: string[];
};
type Plan = { steps: Step[]; [k: string]: unknown };
type Out = { [k: string]: unknown };

const step = (id: string, depends: string[], extra: Partial<Step> = {}): Step => ({
  id,
  title: `step ${id}`,
  milestone: 'M1',
  kind: 'build',
  model: 'opus',
  effort: 'medium',
  why: 'selftest',
  depends_on: depends,
  covers: ['R1'],
  checks: ['true'],
  review: null,
  ...extra,
});

// The verify command passes only once the flag file exists, which the last child creates.
const basePlan = (): Plan => ({
  project: 'selftest',
  branch: 'main',
  verify: 'test -f done.flag',
  models: ['opus'],
  max_attempts: 1,
  requirements: { R1: 'selftest' },
  milestones: [{ id: 'M1', title: 'one' }],
  steps: [step('S1', []), step('S2', ['S1'], { kind: 'accept' })],
  kpis: [{ id: 'K1', name: 'k', target: 't', how: 'h', step: 'S2' }],
});

function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'ab-selftest-'));
  dirs.push(dir);
  mkdirSync(join(dir, 'autobuild', 'steps'), { recursive: true });
  copyFileSync(AB, join(dir, 'autobuild', 'ab.mjs'));
  const gitconfig = join(dir, '.gitconfig-selftest');
  writeFileSync(gitconfig, '[user]\n\tname = selftest\n\temail = selftest@example.invalid\n');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    AUTOBUILD_SESSION: 'selftest',
    CLAUDE_CODE_REMOTE_SESSION_ID: '',
    GIT_CONFIG_GLOBAL: gitconfig,
    GIT_CONFIG_NOSYSTEM: '1',
    NO_PROXY: '127.0.0.1',
    no_proxy: '127.0.0.1',
  };
  const git = (...a: string[]) => spawnSync('git', a, { cwd: dir, env, encoding: 'utf8' });
  git('init', '-q', '-b', 'main');
  writeFileSync(join(dir, '.gitignore'), '.gitconfig-selftest\n');
  const planFile = join(dir, 'autobuild', 'plan.json');
  const readPlan = (): Plan => JSON.parse(readFileSync(planFile, 'utf8'));
  const writePlan = (p: Plan) => {
    for (const s of p.steps) {
      writeFileSync(
        join(dir, 'autobuild', 'steps', `${s.id}.md`),
        `# ${s.id}\n\n## Outcome\n\nSelftest.\n\n## Read\n\n- nothing\n\n## Done when\n\n- done\n`,
      );
    }
    writeFileSync(planFile, `${JSON.stringify(p, null, 2)}\n`);
  };
  const ab = (...args: string[]) => {
    const r = spawnSync(process.execPath, [join(dir, 'autobuild', 'ab.mjs'), ...args], {
      cwd: dir,
      env,
      encoding: 'utf8',
    });
    let json: Out = {};
    try {
      json = JSON.parse(r.stdout);
    } catch {
      json = { raw: r.stdout + r.stderr };
    }
    return { status: r.status, json };
  };
  const state = () => JSON.parse(readFileSync(join(dir, 'autobuild', 'state.json'), 'utf8'));
  // What a builder agent does: change a file and write its report.
  const agent = (id: string, file = `${id}.txt`) => {
    writeFileSync(join(dir, file), `${id}\n`);
    mkdirSync(join(dir, 'autobuild', 'reports'), { recursive: true });
    writeFileSync(join(dir, 'autobuild', 'reports', `${id}.md`), 'STATUS: DONE\n\nselftest\n');
  };
  const committedPlan = () => git('show', 'HEAD:autobuild/plan.json').stdout;
  writePlan(basePlan());
  expect(ab('init').status).toBe(0);
  return { dir, git, ab, agent, state, readPlan, writePlan, planFile, committedPlan };
}

// S1 fails every attempt (verify fails), is rescued by replan into S1a and S1b, and S1a, a
// rescue child, is issued. S1a was written without skip_verify, so it cannot pass verify.
function issuedRescueChild() {
  const r = repo();
  expect((r.ab('next').json as { action: string }).action).toBe('build');
  r.agent('S1');
  const failed = r.ab('gate', '--wait', '60').json;
  expect(failed.rescue).toBe(true);
  expect((failed.next as { action: string }).action).toBe('rescue');
  const p = r.readPlan();
  p.steps = [step('S1a', []), step('S1b', ['S1a']), step('S2', ['S1b'], { kind: 'accept' })];
  r.writePlan(p);
  const re = r.ab('replan');
  expect(re.status).toBe(0);
  expect(re.json.new_steps).toEqual(['S1a', 'S1b']);
  expect(re.json.next).toMatchObject({ action: 'build', id: 'S1a' });
  const s = r.state();
  expect(s.steps.S1a.rescue_child).toBe(true);
  expect(s.current).toMatchObject({ id: 'S1a', issued: true, phase: 'build' });
  return r;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');

// The orchestrator's correction of S1a: pause, add skip_verify, replan (the run stays paused).
function correct(r: ReturnType<typeof repo>) {
  expect(r.ab('pause', 'correct S1a').json.result).toBe('paused');
  const p = r.readPlan();
  p.steps[0].skip_verify = true;
  r.writePlan(p);
  return r.ab('replan');
}

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('ab.mjs replan and the plan guard', () => {
  it('replan corrects an issued rescue child that has not passed (adds skip_verify) and re-issues it', () => {
    const r = issuedRescueChild();
    r.agent('S1a'); // the agent's partial work, which replan parks
    const re = correct(r);
    expect(re.status).toBe(0);
    expect(re.json).toMatchObject({
      result: 'replanned',
      corrected: 'S1a',
      new_steps: [],
      paused: true,
      partial_work: 'autobuild/failed/S1a.patch',
    });
    // Un-issued, and the run stays paused until resume.
    let s = r.state();
    expect(s.status).toBe('paused');
    expect(s.current).toBeNull();
    expect(s.steps.S1a).toMatchObject({ rescue_child: true, attempts: 0, corrected: 1 });
    expect(r.ab('next').json.action).toBe('paused');
    expect(JSON.parse(r.committedPlan()).steps[0].skip_verify).toBe(true);
    expect(r.ab('resume').json.result).toBe('running');
    expect(r.ab('next').json).toMatchObject({ action: 'build', id: 'S1a', attempt: 1 });
    s = r.state();
    expect(s.current).toMatchObject({ id: 'S1a', phase: 'build', attempt: 1, issued: true });
    // The guard of the fresh issue holds the corrected plan.
    const guard = JSON.parse(readFileSync(join(r.dir, 'autobuild', 'logs', 'guard.json'), 'utf8'));
    expect(guard.files['autobuild/plan.json']).toBe(sha(readFileSync(r.planFile, 'utf8')));
    // The re-issued child now passes its own checks without the verify command.
    r.agent('S1a');
    expect(r.ab('gate', '--wait', '60').json).toMatchObject({ result: 'pass', id: 'S1a' });
  }, 120_000);

  it('replan refuses to correct a rescue child while the run is not paused', () => {
    const r = issuedRescueChild();
    const p = r.readPlan();
    p.steps[0].skip_verify = true;
    r.writePlan(p);
    const re = r.ab('replan');
    expect(re.status).toBe(1);
    expect(re.json.result).toBe('error');
    expect(String(re.json.message)).toContain('only while the run is paused');
    expect(String(re.json.message)).toContain('pause');
    const s = r.state();
    expect(s.current).toMatchObject({ id: 'S1a', issued: true });
    expect(s.steps.S1a.corrected).toBeUndefined();
  }, 120_000);

  it('replan refuses a second correction of the same rescue child', () => {
    const r = issuedRescueChild();
    expect(correct(r).status).toBe(0);
    r.ab('resume');
    expect(r.ab('next').json).toMatchObject({ action: 'build', id: 'S1a' });
    expect(r.ab('pause', 'correct S1a again').json.result).toBe('paused');
    const p = r.readPlan();
    p.steps[0].title = 'step S1a, corrected again';
    r.writePlan(p);
    const re = r.ab('replan');
    expect(re.status).toBe(1);
    expect(String(re.json.message)).toContain('already corrected once');
    expect(String(re.json.message)).toContain('block');
    expect(r.state().current).toMatchObject({ id: 'S1a', issued: true });
  }, 120_000);

  it('replan still refuses while an ordinary issued step is current', () => {
    const r = repo();
    expect((r.ab('next').json as { id: string }).id).toBe('S1');
    const p = r.readPlan();
    p.steps[0].skip_verify = true;
    r.writePlan(p);
    const re = r.ab('replan');
    expect(re.status).toBe(1);
    expect(re.json.result).toBe('error');
    expect(String(re.json.message)).toContain('Step S1 is in progress (build)');
    expect(r.state().current).toMatchObject({ id: 'S1', issued: true });
    // Pausing does not open replan to an ordinary step either.
    r.ab('pause', 'try');
    expect(String(r.ab('replan').json.message)).toContain('Step S1 is in progress (build)');
  }, 120_000);

  it('the gate still restores a plan edit made without replan (ordinary step and corrected rescue child)', () => {
    const ordinary = repo();
    ordinary.ab('next');
    const before = readFileSync(ordinary.planFile, 'utf8');
    const p = ordinary.readPlan();
    p.steps[0].skip_verify = true;
    ordinary.writePlan(p);
    ordinary.agent('S1');
    const g = ordinary.ab('gate', '--wait', '60').json;
    expect(String(g.summary)).toContain('changed files it must not touch');
    expect(readFileSync(ordinary.planFile, 'utf8')).toBe(before);

    // After a correction the guard is armed again for the fresh issue.
    const child = issuedRescueChild();
    expect(correct(child).json.corrected).toBe('S1a');
    child.ab('resume');
    child.ab('next');
    const corrected = readFileSync(child.planFile, 'utf8');
    const e = child.readPlan();
    e.steps[1].skip_verify = true;
    child.writePlan(e);
    child.agent('S1a');
    const h = child.ab('gate', '--wait', '60').json;
    expect(String(h.summary)).toContain('changed files it must not touch');
    expect(readFileSync(child.planFile, 'utf8')).toBe(corrected);
  }, 120_000);
});

// One step S1 that passes its checks, over a committed tree with `frozen/a.txt`, `frozen/b.txt`
// and `tracked.log`, which an ignore rule names although it is committed.
function protectedStep(protect: string[], extra: Partial<Step> = {}) {
  const r = repo();
  mkdirSync(join(r.dir, 'frozen'));
  writeFileSync(join(r.dir, 'frozen', 'a.txt'), 'a\n');
  writeFileSync(join(r.dir, 'frozen', 'b.txt'), 'b\n');
  writeFileSync(join(r.dir, 'tracked.log'), 'log\n');
  writeFileSync(join(r.dir, 'done.flag'), '');
  writeFileSync(join(r.dir, '.gitignore'), '.gitconfig-selftest\n*.log\nautobuild/logs/\n');
  const p = r.readPlan();
  p.steps[0] = step('S1', [], { protect, ...extra });
  r.writePlan(p);
  r.git('add', '-A');
  r.git('add', '-f', 'tracked.log');
  expect(r.git('commit', '-q', '-m', 'tree').status).toBe(0);
  const file = (f: string) => join(r.dir, f);
  const issue = () => r.ab('next').json;
  const gate = () => r.ab('gate', '--wait', '60').json;
  return { ...r, file, issue, gate };
}

describe('ab.mjs protected paths of a step', () => {
  const MISSING = ['no/such/dir', 'missing.txt', 'none/*.txt'];

  it.each([
    ['a path that does not exist', 'no/such/dir'],
    ['a glob that matches nothing', 'none/*.txt'],
  ])(
    '%s does not switch the guard off for the others',
    (_what, missing) => {
      const r = protectedStep([missing, 'frozen']);
      expect(r.issue()).toMatchObject({ action: 'build', id: 'S1' });
      writeFileSync(r.file('frozen/a.txt'), 'changed\n');
      r.agent('S1');
      const g = r.gate();
      expect(g.result).toBe('fail');
      expect(String(g.summary)).toContain('frozen/a.txt');
      expect(String(g.summary)).not.toContain('frozen/b.txt');
      // The file is back, although git has no version of the other path to put back.
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
    },
    120_000,
  );

  it('a protected file that is already gone from the working tree does not switch the guard off', () => {
    const r = protectedStep(['frozen/b.txt', 'frozen/a.txt']);
    rmSync(r.file('frozen/b.txt'));
    r.issue();
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    r.agent('S1');
    expect(r.gate()).toMatchObject({ result: 'fail' });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
  }, 120_000);

  it('creating a protected path that was absent is caught and undone', () => {
    const r = protectedStep([...MISSING, 'frozen']);
    r.issue();
    writeFileSync(r.file('missing.txt'), 'new\n');
    r.agent('S1');
    const g = r.gate();
    expect(g.result).toBe('fail');
    expect(String(g.summary)).toContain('missing.txt');
    expect(existsSync(r.file('missing.txt'))).toBe(false);
  }, 120_000);

  it('deleting a protected path is caught and undone', () => {
    const r = protectedStep([...MISSING, 'frozen']);
    r.issue();
    rmSync(r.file('frozen'), { recursive: true });
    r.agent('S1');
    expect(r.gate()).toMatchObject({ result: 'fail' });
    expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('b\n');
  }, 120_000);

  it('a protected path an ignore rule names is guarded, committed or not', () => {
    const r = protectedStep(['tracked.log', 'local.log', 'frozen']);
    writeFileSync(r.file('local.log'), 'mine\n');
    r.issue();
    writeFileSync(r.file('tracked.log'), 'changed\n');
    writeFileSync(r.file('local.log'), 'changed\n');
    r.agent('S1');
    expect(String(r.gate().summary)).toContain('local.log, tracked.log');
    expect(readFileSync(r.file('local.log'), 'utf8')).toBe('mine\n');
    expect(readFileSync(r.file('tracked.log'), 'utf8')).toBe('log\n');
  }, 120_000);

  it('a step that leaves its protected paths alone passes', () => {
    const r = protectedStep([...MISSING, 'frozen', 'tracked.log']);
    r.issue();
    r.agent('S1');
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1', done: true });
  }, 120_000);

  it('an error of git stops the step from being issued without a guard', () => {
    const r = protectedStep(['link/a.txt', 'frozen']);
    symlinkSync('frozen', r.file('link'));
    const n = r.ab('next');
    expect(n.status).not.toBe(0);
    expect(String(n.json.raw ?? n.json.message)).toContain('beyond a symbolic link');
    expect(r.state().current?.issued ?? false).toBe(false);
  }, 120_000);

  it('a path written as ./a or a//b is guarded like any other', () => {
    for (const spelled of ['./frozen', 'frozen//a.txt']) {
      const r = protectedStep([spelled]);
      expect(r.issue()).toMatchObject({ action: 'build' });
      writeFileSync(r.file('frozen/a.txt'), 'changed\n');
      r.agent('S1');
      expect(r.gate()).toMatchObject({ result: 'fail' });
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
    }
  }, 120_000);

  it.each<[string, string, (r: ReturnType<typeof protectedStep>) => void]>([
    [
      'a symbolic link in place of the folder of a protected file',
      'frozen/a.txt',
      (r) => {
        renameSync(r.file('frozen'), r.file('moved'));
        symlinkSync('moved', r.file('frozen'));
      },
    ],
    [
      'a new empty repository in a protected folder',
      'frozen',
      (r) => {
        r.git('init', '-q', 'frozen/new');
        writeFileSync(r.file('frozen/new/x.txt'), 'x\n');
      },
    ],
  ])(
    '%s, which git cannot add, fails the step and does not end the gate',
    (_what, protect, change) => {
      const r = protectedStep([protect]);
      r.issue();
      change(r);
      r.agent('S1');
      const g = r.gate();
      expect(g).toMatchObject({ result: 'fail', id: 'S1' });
      expect(String(g.summary)).toContain('frozen');
      // The run goes on with the next action.
      expect(g.next).toMatchObject({ action: 'rescue' });
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
      expect(existsSync(r.file('frozen/new'))).toBe(false);
    },
    120_000,
  );

  it('a guard written by an older version of the script is compared with the commit', () => {
    const r = protectedStep(['frozen']);
    r.issue();
    const guard = r.file('autobuild/logs/guard.json');
    const g = JSON.parse(readFileSync(guard, 'utf8'));
    writeFileSync(guard, JSON.stringify({ ...g, protect: { paths: ['frozen'], hash: 'old' } }));
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    r.agent('S1');
    expect(r.gate()).toMatchObject({ result: 'fail' });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
  }, 120_000);

  it('validate warns for a protected path that does not exist now, and only for that', () => {
    const r = protectedStep([...MISSING, 'frozen', 'frozen/*.txt']);
    const v = r.ab('validate');
    expect(v.status).toBe(0);
    const w = (v.json.warnings as string[]).filter((x) => x.includes('protect'));
    expect(w).toHaveLength(1);
    expect(w[0]).toContain(MISSING.join(', '));
    expect(w[0]).not.toContain('frozen');
  }, 120_000);
});

describe('ab.mjs protected paths in the review', () => {
  const HEADING = '## Protected files changed in this review';
  const reviewed = (checks = ['true']) => {
    const r = protectedStep(['frozen', 'missing.txt'], {
      review: { model: 'opus', effort: 'high' },
      checks,
    });
    r.issue();
    r.agent('S1');
    const built = r.gate();
    expect(built).toMatchObject({ result: 'pass', done: false, next: { action: 'review' } });
    const { prompt } = (built.next as { agent: { prompt: string } }).agent;
    const report = r.file('autobuild/reports/S1.review.md');
    const review = () => writeFileSync(report, 'Corrected one file.\n');
    return { ...r, prompt, report, review };
  };

  it('a correction of the reviewer stays, and the report, the state and the output name each file', () => {
    const r = reviewed();
    expect(r.prompt).toContain('not allowed to change these paths: frozen, missing.txt');
    writeFileSync(r.file('frozen/a.txt'), 'corrected\n');
    writeFileSync(r.file('missing.txt'), 'new\n');
    writeFileSync(r.file('other.txt'), 'other\n');
    r.review();
    const files = ['frozen/a.txt', 'missing.txt'];
    const g = r.gate();
    expect(g).toMatchObject({ result: 'pass', done: true, review_changed_protected: files });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('corrected\n');
    expect(r.state().steps.S1.review_changed_protected).toEqual(files);
    const text = r.git('show', 'HEAD:autobuild/reports/S1.review.md').stdout;
    expect(text).toContain('Corrected one file.');
    expect(text.split(HEADING)[1]).toContain('- `frozen/a.txt`\n- `missing.txt`');
    expect(text).not.toContain('other.txt');
    expect(String(r.ab('status').json.raw)).toContain('review changed protected: frozen/a.txt');
  }, 120_000);

  it('a change made in a first review try that failed is named as well', () => {
    const r = reviewed(['test ! -f broken']);
    writeFileSync(r.file('frozen/a.txt'), 'corrected\n');
    writeFileSync(r.file('broken'), '');
    r.review();
    expect(r.gate()).toMatchObject({ result: 'fail', next: { action: 'review', review_try: 2 } });
    rmSync(r.file('broken'));
    r.review();
    expect(r.gate()).toMatchObject({ done: true, review_changed_protected: ['frozen/a.txt'] });
  }, 120_000);

  it('a review that leaves the protected paths alone adds nothing', () => {
    const r = reviewed();
    writeFileSync(r.file('other.txt'), 'other\n');
    r.review();
    const g = r.gate();
    expect(g).toMatchObject({ result: 'pass', done: true });
    expect(g.review_changed_protected).toBeUndefined();
    expect(r.state().steps.S1.review_changed_protected).toBeUndefined();
    expect(readFileSync(r.report, 'utf8')).toBe('Corrected one file.\n');
  }, 120_000);
});

// The default branch merged into the build's branch while a step is issued.
describe('ab.mjs and a merge of the default branch during a step', () => {
  type Merge = {
    older?: boolean;
    /** What is done instead of pushing the merged branch to the default branch of the remote. */
    instead?: (r: ReturnType<typeof protectedStep>) => void;
    /** The merge; a plain clean one without it. */
    merge?: (r: ReturnType<typeof protectedStep>) => void;
    remote?: boolean;
  };
  /** A step in progress, its remote (default branch `trunk`), and a branch merged into the build's. */
  const merged = ({ older = false, instead, merge, remote = true }: Merge = {}) => {
    const r = protectedStep(['frozen']);
    const bare = mkdtempSync(join(tmpdir(), 'ab-selftest-remote-'));
    dirs.push(bare);
    r.git('init', '-q', '--bare', '-b', 'trunk', bare);
    if (remote) r.git('remote', 'add', 'origin', bare);
    expect(r.git('push', '-q', bare, 'main:trunk').status).toBe(0);
    r.issue();
    if (older) {
      const guard = r.file('autobuild/logs/guard.json');
      const { head: _head, origin: _origin, ...g } = JSON.parse(readFileSync(guard, 'utf8'));
      writeFileSync(guard, JSON.stringify({ ...g, protect: { paths: ['frozen'], hash: 'old' } }));
    }
    r.agent('S1');
    r.git('stash', '-q', '-u');
    r.git('checkout', '-q', '-b', 'other');
    writeFileSync(r.file('frozen/a.txt'), 'from main\n');
    rmSync(r.file('frozen/b.txt'));
    const script = r.file('autobuild/ab.mjs');
    writeFileSync(script, `${readFileSync(script, 'utf8')}// a newer version\n`);
    r.git('commit', '-q', '-a', '-m', 'main moved');
    r.git('checkout', '-q', 'main');
    if (instead) instead(r);
    else expect(r.git('push', '-q', bare, 'other:trunk').status).toBe(0);
    if (merge) merge(r);
    else expect(r.git('merge', '-q', '--no-ff', '--no-edit', 'other').status).toBe(0);
    expect(r.git('stash', 'pop', '-q').status).toBe(0);
    return { ...r, bare };
  };
  const RED = { result: 'fail', id: 'S1' };

  it.each([
    ['this version', false],
    ['an older version', true],
  ])(
    'with a guard of %s, what it brought is not the work of the agent and stays',
    (_what, older) => {
      const r = merged({ older });
      expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1', done: true });
      expect(r.git('show', 'HEAD:frozen/a.txt').stdout).toBe('from main\n');
      expect(existsSync(r.file('frozen/b.txt'))).toBe(false);
      expect(r.git('show', 'HEAD:autobuild/ab.mjs').stdout).toContain('// a newer version');
    },
    120_000,
  );

  it('an edit on top of it is caught, and the file is put back as the merge brought it', () => {
    const r = merged();
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    const g = r.gate();
    expect(g.result).toBe('fail');
    expect(String(g.summary)).toContain('frozen/a.txt');
    expect(String(g.summary)).not.toContain('frozen/b.txt');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    expect(existsSync(r.file('frozen/b.txt'))).toBe(false);
  }, 120_000);

  it.each<[string, Merge]>([
    ['a branch the remote does not have as its default', { instead: () => {} }],
    [
      'a remote-tracking ref the agent moved',
      { instead: (r) => r.git('update-ref', 'refs/remotes/origin/main', 'other') },
    ],
    [
      'a local branch and a tag called origin/main',
      {
        instead: (r) => {
          r.git('branch', 'origin/main', 'other');
          r.git('tag', 'origin/main', 'other');
        },
      },
    ],
    [
      'a remote the agent added',
      {
        remote: false,
        instead: (r) => {
          const own = mkdtempSync(join(tmpdir(), 'ab-selftest-own-'));
          dirs.push(own);
          r.git('init', '-q', '--bare', '-b', 'trunk', own);
          r.git('push', '-q', own, 'other:trunk');
          r.git('remote', 'add', 'origin', own);
        },
      },
    ],
  ])(
    'a merge does not excuse the change: %s',
    (_what, options) => {
      const r = merged(options);
      const g = r.gate();
      expect(g).toMatchObject(RED);
      expect(String(g.summary)).toContain('frozen/a.txt, frozen/b.txt');
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
      expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('b\n');
    },
    120_000,
  );

  it('an edit made in the merge commit itself is caught', () => {
    const r = merged({
      merge: (x) => {
        x.git('merge', '-q', '--no-ff', '--no-commit', 'other');
        writeFileSync(x.file('frozen/a.txt'), 'changed in the merge\n');
        writeFileSync(x.file('frozen/c.txt'), 'new\n');
        x.git('add', '-A');
        expect(x.git('commit', '-q', '-m', 'merge').status).toBe(0);
      },
    });
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain('frozen/a.txt, frozen/c.txt');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    expect(existsSync(r.file('frozen/c.txt'))).toBe(false);
  }, 120_000);

  it('a merge that drops what the default branch changed is caught, and that is put back', () => {
    const r = merged({
      merge: (x) => {
        expect(x.git('merge', '-q', '-s', 'ours', '--no-edit', 'other').status).toBe(0);
      },
    });
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain('frozen/a.txt, frozen/b.txt');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    expect(existsSync(r.file('frozen/b.txt'))).toBe(false);
  }, 120_000);

  it('a fast-forward to the default branch is left alone like a merge', () => {
    const r = merged({ merge: (x) => x.git('merge', '-q', '--ff-only', 'other') });
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  it('decides nothing while the remote cannot be read', () => {
    const r = merged();
    renameSync(r.bare, `${r.bare}-away`);
    const g = r.ab('gate', '--wait', '60');
    expect(g.status).toBe(1);
    expect(g.json).toMatchObject({ result: 'error' });
    expect(String(g.json.message)).toContain('could not be read from origin');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    renameSync(`${r.bare}-away`, r.bare);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  it('an edit the agent committed itself is put back from before it', () => {
    const r = protectedStep(['frozen']);
    const orch = r.file('autobuild/RULES.md');
    writeFileSync(orch, 'rules\n');
    r.git('add', '-A');
    r.git('commit', '-q', '-m', 'rules');
    r.issue();
    writeFileSync(orch, 'looser rules\n');
    r.agent('S1');
    r.git('add', '-A');
    r.git('commit', '-q', '-m', 'mine');
    expect(r.gate()).toMatchObject(RED);
    expect(readFileSync(orch, 'utf8')).toBe('rules\n');
  }, 120_000);

  /** Runs `change` in a clone, pushes it to the default branch and merges that into the build. */
  const throughMain = (
    r: ReturnType<typeof protectedStep> & { bare: string },
    change: (file: (f: string) => string) => void,
    ...how: string[]
  ) => {
    r.git('stash', '-q', '-u');
    r.git('fetch', '-q', r.bare, 'trunk');
    r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
    change(r.file);
    r.git('add', '-A');
    expect(r.git('commit', '-q', '-m', 'main moved').status).toBe(0);
    const id = r.git('rev-parse', 'HEAD').stdout.trim();
    expect(r.git('push', '-q', r.bare, 'HEAD:trunk').status).toBe(0);
    r.git('checkout', '-q', 'main');
    expect(r.git('merge', '-q', '--no-ff', '--no-edit', ...how, id).status).toBe(0);
    expect(r.git('stash', 'pop', '-q').status).toBe(0);
    return id;
  };
  const error = (r: ReturnType<typeof protectedStep>, ...args: string[]) => {
    const g = r.ab('gate', '--wait', '60', ...args);
    expect(g.status).toBe(1);
    expect(g.json).toMatchObject({ result: 'error' });
    return JSON.stringify(g.json);
  };
  const replaced = (r: ReturnType<typeof protectedStep>, summary: unknown, f: string) => {
    const id = /commit ([0-9a-f]{40})/.exec(String(summary))?.[1];
    expect(id).toBeDefined();
    expect(r.git('for-each-ref', '--contains', id ?? '').stdout).toContain('refs/autobuild/');
    return r.git('show', `${id}:${f}`).stdout;
  };

  // ---------- 1: the network ----------

  it('asks no remote when no guarded file differs and nothing was merged, whatever was committed', () => {
    const r = protectedStep(['frozen']);
    r.git('remote', 'add', 'origin', '/no/such/remote');
    r.issue();
    r.agent('S1');
    r.git('add', '-A');
    r.git('commit', '-q', '-m', 'mine');
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  it('asks no remote for an edit without a commit: only a merge can bring something', () => {
    const r = protectedStep(['frozen']);
    r.git('remote', 'add', 'origin', '/no/such/remote');
    r.issue();
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    r.agent('S1');
    expect(r.gate()).toMatchObject(RED);
  }, 120_000);

  // ---------- 2: the address of origin ----------

  it('another address decides nothing, names both without sign-in, and there is a way on', () => {
    const r = merged();
    r.git('remote', 'set-url', 'origin', 'https://me:SECRET1@Other.invalid/x/y.git?t=SECRET2');
    const text = error(r);
    expect(text).toContain(r.bare);
    expect(text).toContain('https://other.invalid/x/y ');
    expect(text).toContain('git remote set-url origin');
    expect(text).toContain('--accept-origin');
    expect(text).not.toContain('SECRET');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    r.git('remote', 'set-url', 'origin', `${r.bare}/`);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  it('a project that moved goes on with --accept-origin', () => {
    const r = merged();
    renameSync(r.bare, `${r.bare}-moved`);
    dirs.push(`${r.bare}-moved`);
    r.git('remote', 'set-url', 'origin', `${r.bare}-moved`);
    error(r);
    const moved = { from: r.bare, to: `${r.bare}-moved` };
    const g = r.ab('gate', '--wait', '60', '--accept-origin').json;
    expect(g).toMatchObject({ result: 'pass', accepted_origin: moved });
    expect(r.state().steps.S1.accepted_origin).toEqual(moved);
  }, 120_000);

  it('a remote whose address the agent changed excuses nothing, and the edit is caught at the old one', () => {
    const r = merged({ instead: () => {} });
    const own = mkdtempSync(join(tmpdir(), 'ab-selftest-own-'));
    dirs.push(own);
    r.git('init', '-q', '--bare', '-b', 'trunk', own);
    r.git('push', '-q', own, 'other:trunk');
    r.git('remote', 'set-url', 'origin', own);
    expect(error(r)).toContain('set the old address again');
    r.git('remote', 'set-url', 'origin', r.bare);
    // The same by a rewrite of the address, which leaves the remote itself as it was.
    r.git('config', `url.${own}.insteadOf`, r.bare);
    expect(error(r)).toContain('set the old address again');
    r.git('config', '--unset', `url.${own}.insteadOf`);
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain('frozen/a.txt, frozen/b.txt');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('a\n');
  }, 120_000);

  it('a local proxy with a new port and token is the same remote, and its token is never shown', () => {
    const r = protectedStep(['frozen']);
    const bare = mkdtempSync(join(tmpdir(), 'ab-selftest-remote-'));
    dirs.push(bare);
    r.git('init', '-q', '--bare', '-b', 'trunk', join(bare, 'x.git'));
    r.git('push', '-q', join(bare, 'x.git'), 'main:trunk');
    r.git('remote', 'add', 'origin', 'http://a:SECRET1@127.0.0.1:1/x');
    r.issue();
    r.agent('S1');
    throughMain({ ...r, bare: join(bare, 'x.git') }, (file) => {
      writeFileSync(file('frozen/a.txt'), 'from main\n');
    });
    const server: ChildProcess = spawn(
      process.execPath,
      [
        '-e',
        `const h = require('http'), fs = require('fs');
        const s = h.createServer((q, a) => {
          try { a.end(fs.readFileSync(process.argv[1] + q.url.split('?')[0])); }
          catch { a.statusCode = 404; a.end(); }
        }).listen(0, '127.0.0.1', () => fs.writeFileSync(process.argv[1] + '/port', String(s.address().port)));`,
        bare,
      ],
      { stdio: 'ignore' },
    );
    try {
      expect(error(r)).not.toContain('SECRET');
      spawnSync('git', ['update-server-info'], { cwd: join(bare, 'x.git') });
      for (let i = 0; i < 100 && !existsSync(join(bare, 'port')); i++) spawnSync('sleep', ['0.1']);
      const port = readFileSync(join(bare, 'port'), 'utf8');
      r.git('remote', 'set-url', 'origin', `http://b:SECRET2@127.0.0.1:${port}/x.git/`);
      expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    } finally {
      server.kill();
    }
  }, 120_000);

  it('a guard that holds the hash of the address and no given files still works', () => {
    const r = merged();
    const guard = r.file('autobuild/logs/guard.json');
    const { given: _given, ...g } = JSON.parse(readFileSync(guard, 'utf8'));
    writeFileSync(guard, JSON.stringify({ ...g, origin: sha(r.bare) }));
    r.git('remote', 'set-url', 'origin', `${r.bare}/`);
    expect(error(r)).toContain('only its hash was kept');
    r.git('remote', 'set-url', 'origin', r.bare);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  // ---------- 3: the branch itself is in the default branch ----------

  /** A step in progress on a branch with a commit of its own, `ahead`, on top of the default branch. */
  const track = (
    ahead?: (r: ReturnType<typeof protectedStep>) => void,
    protect: string[] = ['frozen'],
    extra: Partial<Step> = {},
  ) => {
    const r = protectedStep(protect, extra);
    const bare = mkdtempSync(join(tmpdir(), 'ab-selftest-remote-'));
    dirs.push(bare);
    r.git('init', '-q', '--bare', '-b', 'trunk', bare);
    r.git('remote', 'add', 'origin', bare);
    r.git('push', '-q', bare, 'main:trunk');
    writeFileSync(r.file('ahead.txt'), 'ahead\n');
    ahead?.(r);
    r.git('add', '-A');
    r.git('commit', '-q', '-m', 'ahead');
    const id = r.git('rev-parse', 'HEAD').stdout.trim();
    r.issue();
    r.agent('S1');
    return { ...r, bare, ahead: id };
  };
  /** The default branch merges a commit of the build's branch; the build does not get that merge. */
  const mainTakes = (r: ReturnType<typeof track>, commit: string) => {
    r.git('stash', '-q', '-u');
    r.git('fetch', '-q', r.bare, 'trunk');
    r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
    expect(r.git('merge', '-q', '--no-ff', '--no-edit', commit).status).toBe(0);
    expect(r.git('push', '-q', r.bare, 'HEAD:trunk').status).toBe(0);
    r.git('checkout', '-q', 'main');
    expect(r.git('stash', 'pop', '-q').status).toBe(0);
  };

  it('excuses a merge when the default branch took the commit of the issue in the meantime', () => {
    const r = track();
    throughMain(r, (file) => writeFileSync(file('frozen/a.txt'), 'from main\n'));
    mainTakes(r, r.ahead);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
  }, 120_000);

  it('excuses two merges when the default branch took the branch between them', () => {
    const r = track();
    throughMain(r, (file) => writeFileSync(file('frozen/a.txt'), 'from main\n'));
    const between = r.git('rev-parse', 'HEAD').stdout.trim();
    throughMain(r, (file) => writeFileSync(file('frozen/b.txt'), 'second\n'));
    mainTakes(r, between);
    writeFileSync(r.file('frozen/c.txt'), 'mine\n');
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain('touch: frozen/c.txt (');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('second\n');
  }, 120_000);

  // ---------- 4: shallow checkouts ----------

  it('a shallow checkout fetches the history it needs', () => {
    const r = track();
    throughMain(r, (file) => writeFileSync(file('frozen/a.txt'), 'from main\n'));
    mainTakes(r, r.ahead);
    r.git('fetch', '-q', '--depth=1', `file://${r.bare}`, 'trunk');
    expect(r.git('rev-parse', '--is-shallow-repository').stdout.trim()).toBe('true');
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
  }, 120_000);

  it('a shallow checkout whose history cannot be completed decides nothing', () => {
    const r = track();
    throughMain(r, (file) => writeFileSync(file('frozen/a.txt'), 'from main\n'));
    // Cut at a commit that no branch of the remote has.
    writeFileSync(r.file('.git/shallow'), `${r.ahead}\n`);
    expect(error(r)).toContain('git fetch --unshallow origin');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    rmSync(r.file('.git/shallow'));
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);

  // ---------- 5: the plan, the briefs and the state ----------

  const BRIEF = 'autobuild/steps/S2.md';
  const planOfMain = (file: (f: string) => string) => {
    const plan = file('autobuild/plan.json');
    writeFileSync(plan, readFileSync(plan, 'utf8').replace('step S2', 'step S2 of main'));
    writeFileSync(file(BRIEF), `${readFileSync(file(BRIEF), 'utf8')}\nFrom main.\n`);
  };

  it('a plan and a brief that a clean merge brought stay', () => {
    const r = track();
    throughMain(r, planOfMain);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    expect(r.committedPlan()).toContain('step S2 of main');
    expect(r.git('show', `HEAD:${BRIEF}`).stdout).toContain('From main.');
  }, 120_000);

  it('an edit of a brief is caught beside such a merge, committed or not', () => {
    for (const committed of [true, false]) {
      const r = track();
      const own = 'autobuild/steps/S1.md';
      const was = readFileSync(r.file(own), 'utf8');
      throughMain(r, planOfMain);
      writeFileSync(r.file(own), 'easier\n');
      writeFileSync(r.file(BRIEF), 'easier too\n');
      if (committed) r.git('commit', '-q', '-m', 'mine', '--', own, BRIEF);
      const g = r.gate();
      expect(g).toMatchObject(RED);
      expect(String(g.summary)).toContain(`${own}; ${BRIEF}. They were restored`);
      expect(readFileSync(r.file(own), 'utf8')).toBe(was);
      expect(readFileSync(r.file(BRIEF), 'utf8')).toContain('From main.');
      expect(r.readPlan().steps[1]?.title).toBe('step S2 of main');
      expect(replaced(r, g.summary, own)).toBe('easier\n');
      expect(replaced(r, g.summary, BRIEF)).toBe('easier too\n');
    }
  }, 120_000);

  it('a plan of the default branch without the step in progress ends with a way on', () => {
    const r = track();
    throughMain(r, (file) => {
      const plan = file('autobuild/plan.json');
      const p = JSON.parse(readFileSync(plan, 'utf8'));
      p.steps = [{ ...p.steps[1], depends_on: [] }];
      writeFileSync(plan, `${JSON.stringify(p, null, 2)}\n`);
    });
    expect(error(r)).toContain('it drops the step');
    expect(r.ab('next').json).toMatchObject({ action: 'build', id: 'S2' });
  }, 120_000);

  it('a file in conflict stays when it is as the default branch has it, and only then', () => {
    for (const later of [false, true]) {
      const r = track((x) => writeFileSync(x.file('frozen/a.txt'), 'ours\n'));
      throughMain(r, (file) => writeFileSync(file('frozen/a.txt'), 'theirs\n'), '-X', 'theirs');
      if (later) writeFileSync(r.file('frozen/a.txt'), 'by hand\n');
      const g = r.gate();
      expect(g).toMatchObject(later ? RED : { result: 'pass', id: 'S1' });
      // Put back as the merge commit left it, not as before it: main's side is not lost.
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('theirs\n');
      if (later) expect(replaced(r, g.summary, 'frozen/a.txt')).toBe('by hand\n');
    }
  }, 120_000);

  // A manifest every track writes to: neither side alone is right, and the builder may not repair it.
  it('a conflict settled in the merge commit stays and is named; an edit after it or beside it is caught', () => {
    for (const edit of ['none', 'after', 'committed', 'beside'] as const) {
      const r = track((x) => writeFileSync(x.file('frozen/a.txt'), 'ours\n'));
      r.git('stash', '-q', '-u');
      r.git('fetch', '-q', r.bare, 'trunk');
      r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
      writeFileSync(r.file('frozen/a.txt'), 'theirs\n');
      r.git('commit', '-q', '-a', '-m', 'main moved');
      const id = r.git('rev-parse', 'HEAD').stdout.trim();
      r.git('push', '-q', r.bare, 'HEAD:trunk');
      r.git('checkout', '-q', 'main');
      expect(r.git('merge', '-q', '--no-ff', '--no-edit', id).status).toBe(1);
      writeFileSync(r.file('frozen/a.txt'), 'ours and theirs\n');
      if (edit === 'beside') writeFileSync(r.file('frozen/b.txt'), 'mine\n');
      expect(r.git('commit', '-q', '-a', '-m', 'merge').status).toBe(0);
      expect(r.git('stash', 'pop', '-q').status).toBe(0);
      if (edit === 'after' || edit === 'committed') writeFileSync(r.file('frozen/a.txt'), 'mine\n');
      if (edit === 'committed') r.git('commit', '-q', '-m', 'mine', '--', 'frozen/a.txt');
      const g = r.gate();
      const named = ['frozen/a.txt'];
      if (edit === 'none') {
        expect(g).toMatchObject({ result: 'pass', merge_settled_protected: named });
        expect(String(r.ab('status').json.raw)).toContain('settled in a merge: frozen/a.txt');
      } else {
        expect(g).toMatchObject(RED);
        const which = edit === 'beside' ? 'frozen/b.txt' : 'frozen/a.txt';
        expect(String(g.summary)).toContain(`touch: ${which} (`);
      }
      expect(r.state().steps.S1.merge_settled_protected).toEqual(named);
      expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('ours and theirs\n');
      expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('b\n');
    }
  }, 120_000);

  it('a guard of an older version knows how the protected files were at its issue, not only at the start of the step', () => {
    for (const edit of [false, true]) {
      const r = protectedStep(['frozen']);
      const bare = mkdtempSync(join(tmpdir(), 'ab-selftest-remote-'));
      dirs.push(bare);
      r.git('init', '-q', '--bare', '-b', 'trunk', bare);
      r.git('remote', 'add', 'origin', bare);
      r.git('push', '-q', bare, 'main:trunk');
      writeFileSync(r.file('frozen/b.txt'), 'corrected before the issue\n');
      r.issue();
      const guard = r.file('autobuild/logs/guard.json');
      const { head: _h, origin: _o, given: _g, ...g } = JSON.parse(readFileSync(guard, 'utf8'));
      // The older script hashed the protected paths alone, as a tree.
      const env = { ...process.env, GIT_INDEX_FILE: r.file('autobuild/logs/old.index') };
      spawnSync('git', ['add', '-A', '--', 'frozen'], { cwd: r.dir, env });
      const hash = spawnSync('git', ['write-tree'], { cwd: r.dir, env, encoding: 'utf8' });
      const protect = { paths: ['frozen'], hash: hash.stdout.trim() };
      writeFileSync(guard, JSON.stringify({ ...g, protect }));
      if (edit) writeFileSync(r.file('frozen/b.txt'), 'mine\n');
      r.agent('S1');
      expect(r.gate()).toMatchObject(edit ? RED : { result: 'pass', id: 'S1' });
      expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('corrected before the issue\n');
    }
  }, 120_000);

  // Order 1199: another run's plan, state and briefs were in the default branch at the same paths; that
  // run was archived there, and git follows such a move without a conflict.
  const MOVED = ['autobuild/plan.json', 'autobuild/state.json', 'autobuild/steps/S1.md'];
  const archived = () => {
    const r = track();
    r.git('commit', '-q', '-a', '-m', 'state');
    const mine = MOVED.map((f) => readFileSync(r.file(f), 'utf8'));
    throughMain(r, (file) => {
      mkdirSync(file('autobuild/archive/OLD/steps'), { recursive: true });
      for (const f of MOVED)
        renameSync(file(f), file(f.replace('autobuild/', 'autobuild/archive/OLD/')));
    });
    for (const f of MOVED) expect(existsSync(r.file(f)), f).toBe(false);
    return { r, mine };
  };

  it.each(['missing', 'put back', 'put back and committed'])(
    'the files of this run stay when the default branch moved those of another run away: %s',
    (how) => {
      const { r, mine } = archived();
      if (how !== 'missing') r.git('checkout', '-q', 'HEAD^1', '--', ...MOVED);
      if (how.endsWith('committed')) r.git('commit', '-q', '-m', 'the files of this run');
      expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
      expect(readFileSync(r.file(MOVED[0] as string), 'utf8')).toBe(mine[0]);
      expect(readFileSync(r.file(MOVED[2] as string), 'utf8')).toBe(mine[2]);
      expect(r.state().steps.S1.status).toBe('done');
      expect(r.git('show', `HEAD:${MOVED[0]}`).stdout).toBe(mine[0]);
    },
    120_000,
  );

  it('an edit of such a file is caught, and it is put back as it was at the issue', () => {
    const { r, mine } = archived();
    r.git('checkout', '-q', 'HEAD^1', '--', ...MOVED);
    writeFileSync(r.file(MOVED[0] as string), String(mine[0]).replace('step S2', 'an easier S2'));
    rmSync(r.file(MOVED[2] as string));
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain('touch: autobuild/plan.json. They were restored');
    expect(readFileSync(r.file(MOVED[0] as string), 'utf8')).toBe(mine[0]);
    expect(readFileSync(r.file(MOVED[2] as string), 'utf8')).toBe(mine[2]);
  }, 120_000);

  // Order 1162: the answer of the first merge is what somebody settled; the second one goes on from it.
  const lines = (first: string, last: string) => `${first}\n1\n2\n3\n4\n${last}\n`;
  type Twice = 'nothing' | 'between' | 'in the second' | 'after' | 'committed' | 'beside';
  it.each<Twice>(['nothing', 'between', 'in the second', 'after', 'committed', 'beside'])(
    'a file settled in one merge and changed again by the next stays; an edit of the agent is caught: %s',
    (edit) => {
      const a = 'frozen/a.txt';
      const r = track((x) => writeFileSync(x.file(a), lines('ours', '5')));
      const merge = (last: string, settle: (f: string) => void) => {
        r.git('stash', '-q', '-u');
        r.git('fetch', '-q', r.bare, 'trunk');
        r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
        writeFileSync(r.file(a), lines('theirs', last));
        r.git('commit', '-q', '-a', '-m', 'main moved');
        const id = r.git('rev-parse', 'HEAD').stdout.trim();
        r.git('push', '-q', r.bare, 'HEAD:trunk');
        r.git('checkout', '-q', 'main');
        r.git('merge', '-q', '--no-ff', '--no-commit', id);
        settle(r.file(a));
        expect(r.git('commit', '-q', '-a', '-m', 'merge').status).toBe(0);
        expect(r.git('stash', 'pop', '-q').status).toBe(0);
      };
      merge('5', (f) => writeFileSync(f, lines('ours and theirs', '5')));
      if (edit === 'between') {
        writeFileSync(r.file(a), readFileSync(r.file(a), 'utf8').replace('2', 'mine'));
        expect(r.git('commit', '-q', '-m', 'mine', '--', a).status).toBe(0);
      }
      merge('five', (f) => {
        expect(readFileSync(f, 'utf8')).toContain('five');
        if (edit === 'in the second') writeFileSync(f, lines('mine', 'five'));
      });
      if (edit === 'after' || edit === 'committed') writeFileSync(r.file(a), lines('mine', 'five'));
      if (edit === 'committed') r.git('commit', '-q', '-m', 'mine', '--', a);
      if (edit === 'beside') writeFileSync(r.file('frozen/b.txt'), 'mine\n');
      const g = r.gate();
      if (edit === 'nothing') expect(g).toMatchObject({ result: 'pass', id: 'S1' });
      else {
        expect(g).toMatchObject(RED);
        expect(String(g.summary)).toContain(`touch: ${edit === 'beside' ? 'frozen/b.txt' : a} (`);
      }
      expect(r.state().steps.S1.merge_settled_protected).toEqual([a]);
      expect(readFileSync(r.file(a), 'utf8')).toBe(lines('ours and theirs', 'five'));
      expect(readFileSync(r.file('frozen/b.txt'), 'utf8')).toBe('b\n');
    },
    120_000,
  );

  // An edit that takes away the conflict the second merge would have had.
  it.each([
    ['with an edit beside it', 'AGENT'],
    ["exactly as main's own version", '5'],
  ])(
    'an edit between two merges that hides the conflict of the second one is caught, %s',
    (_, last) => {
      const a = 'frozen/a.txt';
      const r = track((x) => writeFileSync(x.file(a), lines('ours', '5')));
      const merge = (first: string) => {
        r.git('stash', '-q', '-u');
        r.git('fetch', '-q', r.bare, 'trunk');
        r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
        writeFileSync(r.file(a), lines(first, '5'));
        r.git('commit', '-q', '-a', '-m', 'main moved');
        const id = r.git('rev-parse', 'HEAD').stdout.trim();
        r.git('push', '-q', r.bare, 'HEAD:trunk');
        r.git('checkout', '-q', 'main');
        const { status } = r.git('merge', '-q', '--no-ff', '--no-commit', id);
        if (status !== 0) writeFileSync(r.file(a), lines(`ours and ${first}`, '5'));
        expect(r.git('commit', '-q', '-a', '-m', 'merge').status).toBe(0);
        expect(r.git('stash', 'pop', '-q').status).toBe(0);
        return status;
      };
      expect(merge('theirs 1')).toBe(1);
      writeFileSync(r.file(a), lines('theirs 1', last));
      expect(r.git('commit', '-q', '-m', 'mine', '--', a).status).toBe(0);
      expect(merge('theirs 2')).toBe(0);
      expect(readFileSync(r.file(a), 'utf8')).toBe(lines('theirs 2', last));
      const g = r.gate();
      expect(g).toMatchObject(RED);
      expect(String(g.summary)).toContain(a);
      expect(readFileSync(r.file(a), 'utf8')).toBe(lines('ours', '5'));
    },
    120_000,
  );

  // Only the files of the run stay; what a plan protects beside them under autobuild/ is main's to move.
  it.each(['autobuild/steps/verify.sh', 'autobuild/designs/x.md'])(
    'a protected file under autobuild/ that main took away is not the work of the agent: %s',
    (f) => {
      const r = track(
        (x) => {
          mkdirSync(x.file('autobuild/designs'), { recursive: true });
          writeFileSync(x.file(f), 'kept\n');
        },
        ['frozen', 'autobuild/steps', 'autobuild/designs'],
      );
      expect(r.git('push', '-q', r.bare, `${r.ahead}:trunk`).status).toBe(0);
      throughMain(r, (file) => {
        mkdirSync(file('autobuild/archive/OLD'), { recursive: true });
        renameSync(file(f), file(`autobuild/archive/OLD/${f.split('/').at(-1)}`));
      });
      expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
      expect(existsSync(r.file(f))).toBe(false);
    },
    120_000,
  );

  // Order 1530: the briefs of another run lie beside those of this one in every branch made from main.
  const OTHERS = 'autobuild/steps/OTHER01.md';
  const WRITTEN = 'autobuild/steps/WRITTEN.md';
  const NOTES = 'autobuild/steps/S1-NOTES.md';
  const brief = (last: string) => `# a brief\n\n1\n2\n3\n4\n5\n6\n7\n8\n${last}\n`;
  /** Main archives the briefs it had: one of them this branch changed since. */
  const besides = (
    protect: string[],
    meanwhile: (r: ReturnType<typeof track>) => void = () => {},
    extra: Partial<Step> = {},
    moved = [OTHERS, WRITTEN, 'autobuild/steps/S1.md'],
  ) => {
    const ahead = (x: ReturnType<typeof protectedStep>) => {
      for (const f of [OTHERS, WRITTEN]) writeFileSync(x.file(f), brief(`of main: ${f}`));
      x.git('add', '-A');
      expect(x.git('commit', '-q', '-m', 'another run').status).toBe(0);
      expect(x.git('push', '-q', 'origin', 'HEAD:trunk').status).toBe(0);
      writeFileSync(x.file(WRITTEN), brief('of this run'));
      writeFileSync(x.file(NOTES), 'notes of this run\n');
    };
    const r = track(ahead, protect, extra);
    meanwhile(r);
    throughMain(r, (file) => {
      mkdirSync(file('autobuild/archive/OTHER'), { recursive: true });
      // S2's stays: git moves the notes along where nothing is left of the folder.
      for (const f of moved) {
        renameSync(file(f), file(f.replace('steps', 'archive/OTHER')));
      }
    });
    for (const f of moved) expect(existsSync(r.file(f)), f).toBe(false);
    return r;
  };
  const briefsIn = (r: ReturnType<typeof track>) =>
    r
      .git('ls-tree', '--name-only', 'HEAD', 'autobuild/steps/')
      .stdout.split('\n')
      .filter((f) => f.endsWith('.md'));
  const OWN = [NOTES, 'autobuild/steps/S1.md', 'autobuild/steps/S2.md', WRITTEN];

  it.each([
    ['the plan protects other paths', ['frozen']],
    ['the plan protects the briefs', ['frozen', 'autobuild/steps']],
  ])(
    'the brief of another run that main archived stays away, those of this run stay: %s',
    (_what, protect) => {
      const r = besides(protect);
      expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
      expect(briefsIn(r)).toEqual(OWN);
      expect(existsSync(r.file(OTHERS))).toBe(false);
      expect(readFileSync(r.file(WRITTEN), 'utf8')).toBe(brief('of this run'));
    },
    120_000,
  );

  it('the same when main archived it during the review; the report names no brief', () => {
    const r = besides(
      ['frozen', 'autobuild/steps'],
      (x) => {
        expect(x.gate()).toMatchObject({ result: 'pass', next: { action: 'review' } });
        writeFileSync(x.file('autobuild/reports/S1.review.md'), 'Nothing.\n');
      },
      { review: { model: 'opus', effort: 'high' } },
    );
    const g = r.gate();
    expect(g).toMatchObject({ result: 'pass', id: 'S1', done: true });
    expect(g.review_changed_protected).toBeUndefined();
    expect(briefsIn(r)).toEqual(OWN);
  }, 120_000);

  it('a brief of main that the coordinator changed before the issue, not committed, is one of this run', () => {
    const mine = brief('by the coordinator');
    const r = protectedStep(['frozen']);
    const bare = mkdtempSync(join(tmpdir(), 'ab-selftest-remote-'));
    dirs.push(bare);
    r.git('init', '-q', '--bare', '-b', 'trunk', bare);
    r.git('remote', 'add', 'origin', bare);
    writeFileSync(r.file(OTHERS), brief('of main'));
    r.git('add', '-A');
    expect(r.git('commit', '-q', '-m', 'another run').status).toBe(0);
    r.git('push', '-q', bare, 'main:trunk');
    writeFileSync(r.file(OTHERS), mine);
    r.issue();
    r.agent('S1');
    expect(r.git('commit', '-q', '-m', 'the brief', '--', OTHERS).status).toBe(0);
    throughMain({ ...r, bare }, (file) => {
      mkdirSync(file('autobuild/archive/OTHER'), { recursive: true });
      renameSync(file(OTHERS), file('autobuild/archive/OTHER/OTHER01.md'));
    });
    expect(existsSync(r.file(OTHERS))).toBe(false);
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    expect(readFileSync(r.file(OTHERS), 'utf8')).toBe(mine);
  }, 120_000);

  it('an edit of such a brief that the merge carried into the archive is named', () => {
    const edit = (x: ReturnType<typeof track>) => {
      writeFileSync(x.file(OTHERS), brief('of the agent'));
      expect(x.git('commit', '-q', '-m', 'an edit', '--', OTHERS).status).toBe(0);
    };
    const r = besides(['frozen'], edit, {}, [OTHERS]);
    const there = 'autobuild/archive/OTHER/OTHER01.md';
    expect(readFileSync(r.file(there), 'utf8')).toBe(brief('of the agent'));
    expect(r.gate()).toMatchObject({ result: 'pass', archive_overwritten: [there] });
    expect(existsSync(r.file(OTHERS))).toBe(false);
  }, 120_000);

  it('such a brief put back during the step is taken away again, and named', () => {
    const r = besides(['frozen']);
    writeFileSync(r.file(OTHERS), brief(`of main: ${OTHERS}`));
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(String(g.summary)).toContain(OTHERS);
    expect(existsSync(r.file(OTHERS))).toBe(false);
    for (const f of OWN) expect(existsSync(r.file(f)), f).toBe(true);
  }, 120_000);

  it('what stands in the place of a file that main took away is saved, not lost', () => {
    const { r, mine } = archived();
    r.git('checkout', '-q', 'HEAD^1', '--', MOVED[0] as string, MOVED[1] as string);
    const brief = MOVED[2] as string;
    mkdirSync(r.file(brief), { recursive: true });
    writeFileSync(r.file(`${brief}/x.txt`), 'work\n');
    const g = r.gate();
    expect(g).toMatchObject(RED);
    expect(readFileSync(r.file(brief), 'utf8')).toBe(mine[2]);
    expect(replaced(r, g.summary, `${brief}/x.txt`)).toBe('work\n');
  }, 120_000);

  it('says that git wrote a file of this run over the archive of another one', () => {
    const { r, mine } = archived();
    const old = 'autobuild/archive/OLD/state.json';
    expect(readFileSync(r.file(old), 'utf8')).toBe(mine[1]);
    expect(r.gate()).toMatchObject({ result: 'pass', archive_overwritten: [old] });
    expect(String(r.ab('status').json.raw)).toContain(`over the archive of another run: ${old}`);
  }, 120_000);

  it('a conflict settled twice stays as the second merge left it', () => {
    const a = 'frozen/a.txt';
    const r = track((x) => writeFileSync(x.file(a), 'ours\n'));
    for (const n of ['one', 'two']) {
      r.git('stash', '-q', '-u');
      r.git('fetch', '-q', r.bare, 'trunk');
      r.git('checkout', '-q', '--detach', 'FETCH_HEAD');
      writeFileSync(r.file(a), `theirs ${n}\n`);
      r.git('commit', '-q', '-a', '-m', 'main moved');
      const id = r.git('rev-parse', 'HEAD').stdout.trim();
      r.git('push', '-q', r.bare, 'HEAD:trunk');
      r.git('checkout', '-q', 'main');
      expect(r.git('merge', '-q', '--no-ff', '--no-edit', id).status).toBe(1);
      writeFileSync(r.file(a), `ours and theirs ${n}\n`);
      expect(r.git('commit', '-q', '-a', '-m', 'merge').status).toBe(0);
      expect(r.git('stash', 'pop', '-q').status).toBe(0);
    }
    expect(r.gate()).toMatchObject({ result: 'pass', merge_settled_protected: [a] });
    expect(readFileSync(r.file(a), 'utf8')).toBe('ours and theirs two\n');
  }, 120_000);

  it('a state the default branch brought is put back without blaming the agent', () => {
    const r = track();
    const mine = r.state();
    r.git('commit', '-q', '-a', '-m', 'state');
    const state = '{"other":"run"}\n';
    throughMain(r, (file) => writeFileSync(file('autobuild/state.json'), state), '-X', 'theirs');
    expect(r.state()).toEqual({ other: 'run' });
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
    expect(r.state().steps.S1.status).toBe('done');
    expect(mine.current.id).toBe('S1');
  }, 120_000);

  it('a merge that is not finished decides nothing', () => {
    const r = merged({
      merge: (x) => x.git('merge', '-q', '--no-ff', '--no-commit', 'other'),
    });
    expect(error(r)).toContain('git merge --abort');
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('from main\n');
    r.git('commit', '-q', '-m', 'merge');
    expect(r.gate()).toMatchObject({ result: 'pass', id: 'S1' });
  }, 120_000);
});

describe('ab.mjs keeps what the gate replaces', () => {
  const issued = () => {
    const r = protectedStep(['frozen']);
    r.issue();
    r.agent('S1');
    return r;
  };
  const saved = (summary: unknown) => /commit ([0-9a-f]{40})/.exec(String(summary))?.[1] ?? 'none';

  it('a protected file, a new one, the plan and the state, in a commit the output names', () => {
    const r = issued();
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    writeFileSync(r.file('frozen/new.txt'), 'new\n');
    writeFileSync(r.planFile, 'my plan\n');
    writeFileSync(r.file('autobuild/state.json'), 'my state\n');
    const g = r.gate();
    expect(g.result).toBe('fail');
    const id = saved(g.summary);
    expect(r.git('for-each-ref', '--points-at', id).stdout).toContain('refs/autobuild/replaced/');
    const was = (f: string) => r.git('show', `${id}:${f}`).stdout;
    expect(was('frozen/a.txt')).toBe('changed\n');
    expect(was('frozen/new.txt')).toBe('new\n');
    expect(was('autobuild/plan.json')).toBe('my plan\n');
    expect(was('autobuild/state.json')).toBe('my state\n');
    expect(r.readPlan().steps[0]?.id).toBe('S1');
  }, 120_000);

  it('a new repository git cannot add is moved, not deleted', () => {
    const r = issued();
    r.git('init', '-q', 'frozen/new');
    writeFileSync(r.file('frozen/new/x.txt'), 'x\n');
    const g = r.gate();
    const folder = /the folder (\S+?)\. /.exec(String(g.summary))?.[1] ?? 'none';
    expect(existsSync(r.file('frozen/new'))).toBe(false);
    expect(readFileSync(r.file(`${folder}/frozen/new/x.txt`), 'utf8')).toBe('x\n');
  }, 120_000);

  it('a brief that was not committed at the issue is put back as it was then', () => {
    const r = protectedStep(['frozen']);
    const brief = r.file('autobuild/steps/S1.md');
    const text = `${readFileSync(brief, 'utf8')}\nNot committed.\n`;
    writeFileSync(brief, text);
    r.issue();
    writeFileSync(brief, 'easier\n');
    r.agent('S1');
    expect(r.gate().result).toBe('fail');
    expect(readFileSync(brief, 'utf8')).toBe(text);
  }, 120_000);

  it('nothing is replaced when it cannot be saved', () => {
    const r = issued();
    writeFileSync(r.file('frozen/a.txt'), 'changed\n');
    mkdirSync(r.file('.git/refs/autobuild'));
    writeFileSync(r.file('.git/refs/autobuild/replaced'), 'in the way\n');
    expect(r.gate()).toMatchObject({ result: 'error' });
    expect(readFileSync(r.file('frozen/a.txt'), 'utf8')).toBe('changed\n');
  }, 120_000);
});
