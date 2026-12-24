// Selftest of autobuild/ab.mjs: replan and the plan guard (docs/DECISIONS.md, TAB1).
// Each case runs the real script on a throwaway git repository with a tiny plan: a step that
// fails into rescue, is replaced by rescue children, and the guard around the issued step.
import { spawnSync } from 'node:child_process';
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
      'a remote whose address the agent changed',
      {
        instead: (r) => {
          const own = mkdtempSync(join(tmpdir(), 'ab-selftest-own-'));
          dirs.push(own);
          r.git('init', '-q', '--bare', '-b', 'trunk', own);
          r.git('push', '-q', own, 'other:trunk');
          r.git('remote', 'set-url', 'origin', own);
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
});
