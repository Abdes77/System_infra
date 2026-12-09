// Selftest of autobuild/ab.mjs: replan and the plan guard (docs/DECISIONS.md, TAB1).
// Each case runs the real script on a throwaway git repository with a tiny plan: a step that
// fails into rescue, is replaced by rescue children, and the guard around the issued step.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  review: null;
  skip_verify?: boolean;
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
  return { dir, ab, agent, state, readPlan, writePlan, planFile, committedPlan };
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

afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

describe('ab.mjs replan and the plan guard', () => {
  it('replan corrects an issued rescue child that has not passed (adds skip_verify) and re-issues it', () => {
    const r = issuedRescueChild();
    r.agent('S1a'); // the agent's partial work, which replan parks
    const p = r.readPlan();
    p.steps[0].skip_verify = true;
    r.writePlan(p);
    const re = r.ab('replan');
    expect(re.status).toBe(0);
    expect(re.json).toMatchObject({ result: 'replanned', corrected: 'S1a', new_steps: [] });
    expect(re.json.partial_work).toBe('autobuild/failed/S1a.patch');
    expect(re.json.next).toMatchObject({ action: 'build', id: 'S1a', attempt: 1 });
    const s = r.state();
    expect(s.current).toMatchObject({ id: 'S1a', phase: 'build', attempt: 1, issued: true });
    expect(s.steps.S1a).toMatchObject({ rescue_child: true, attempts: 1, corrected: 1 });
    // The correction is committed, and the guard of the fresh issue holds the corrected plan.
    expect(JSON.parse(r.committedPlan()).steps[0].skip_verify).toBe(true);
    const guard = JSON.parse(readFileSync(join(r.dir, 'autobuild', 'logs', 'guard.json'), 'utf8'));
    expect(guard.files['autobuild/plan.json']).toBe(sha(readFileSync(r.planFile, 'utf8')));
    // The re-issued child now passes its own checks without the verify command.
    r.agent('S1a');
    expect(r.ab('gate', '--wait', '60').json).toMatchObject({ result: 'pass', id: 'S1a' });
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
    const q = child.readPlan();
    q.steps[0].skip_verify = true;
    child.writePlan(q);
    expect(child.ab('replan').json.corrected).toBe('S1a');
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
