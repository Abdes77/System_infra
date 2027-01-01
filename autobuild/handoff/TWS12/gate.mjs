#!/usr/bin/env node
// Evidence for the gates of track TWS12 (autobuild/plan.json), tied to the code it was made on. How it
// is used stands in HANDOVER.md beside this file. No builder or reviewer edits it.
//   evidence <step> [verify]   build gate of a step that gets a review: passes, the run comes after the
//                              review. Review gate (and the only gate of a step without review): a run
//                              saved in runs/ ended with exit 0 on exactly the present code. With
//                              `verify` it has to be a whole verify; else one of those, or the tests
//                              of at least the packages this step's changes ask for
//                              **A stack** (order 1214): steps with the same `stack` in the plan, at most
//                              three, one after another. The review gate of all but the last passes with
//                              "owed" and notes it; the gate of the last asks for a run on the present code
//                              that covers the changes of all of them, and writes it into all their reports.
//                              No step outside the stack passes its gate while that run is owed
//   owed                       the steps whose run is owed: built and reviewed, not done
//   stacks                     the stacks of the plan, or what is wrong with them
//   settle <step>              pays for a stack whose last step was blocked or kept without its review gate
//   owe <step> <commit>        notes a step by hand whose review gate did not pass but whose review exists
//   packages [<commit>|<step>] what `pnpm test` gets: the packages changed since <commit> (default: the
//                              commit the current step, or the first of its stack, was issued on) and those
//                              that use them, by package.json or by a path in a string
//   hash [<commit>]            the hash of the code here, or in a commit
//   save <step> <packages|verify> <file>   used by package-tests.sh: keeps a run
//   github <step> <run id>     keeps GitHub's run as a whole verify: only after the merge of main, green,
//                              `verify` and `e2e` among its jobs, on a commit with exactly this code
//   merged <step>              the line "Merge: <commit>" of the report is a real merge of main with TWS1
//   secondpass <step>          the code a merge changed in guards of this track was read on Fable, or is owed
//   selftest                   all of it on made-up repositories
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);
const root = resolve(process.env.TWS12_GATE_ROOT || join(self, '../../../..'));
const RUNS = 'autobuild/handoff/TWS12/runs';
const [cmd, ...args] = process.argv.slice(2);

/** What a run is about: what the tests and checks of a whole verify read. Every file of the root is in it. */
const CODE = ['packages', 'apps', 'tools', 'e2e', 'templates', 'contracts', 'patches', 'docs', '.github', 'autobuild/specs'];
const MORE = /^([^/]+|autobuild\/[^/]+\.mjs)$/;
/** Records: written by the gates' own commands or at the end of a step, and read by no test for what a step wrote. */
const RECORD = /^docs\/(KPI_LOG\.md|BUILD_REPORT\.md|DECISIONS\.md|acceptance\/)/;
/** A change here is a change for everybody: tests of many packages read it, or its readers are not derived. */
const FOR_ALL = /^(packages\/db\/|templates\/|patches\/|contracts\/|docs\/|e2e\/|\.github\/|autobuild\/|[^/]+$)/;
const WHOLE = 'pnpm verify';

const fail = (message) => {
  console.error(`gate ${cmd ?? ''}: ${message}`);
  process.exit(1);
};
const run = (command, a, more = {}) =>
  spawnSync(command, a, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, ...more });
const git = (...a) => {
  const r = run('git', ['-c', 'core.quotePath=false', ...a]);
  if (r.status !== 0) fail(`git ${a[0]} failed: ${(r.stderr || '').trim()}`);
  return r.stdout;
};
const says = (...a) => run('git', a).status === 0;
const text = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : '');
const json = (rel) => {
  const t = text(rel);
  return t === '' ? null : JSON.parse(t);
};
const isCode = (f) => !RECORD.test(f) && (CODE.some((d) => f.startsWith(`${d}/`)) || MORE.test(f));
const there = (f) => lstatSync(join(root, f), { throwIfNoEntry: false }) !== undefined;
const digest = (lines) => createHash('sha256').update([...lines].sort().join('\n')).digest('hex').slice(0, 24);

/** Mode, blob and path of each file of the code, as git would store it: alike before and after a commit. */
function hashHere() {
  const files = [...new Set(git('ls-files', '-co', '--exclude-standard', '-z').split('\0'))]
    .filter((f) => f && isCode(f) && there(f));
  const links = new Set(files.filter((f) => lstatSync(join(root, f)).isSymbolicLink()));
  const plain = files.filter((f) => !links.has(f));
  const r = run('git', ['hash-object', '--stdin-paths'], { input: plain.join('\n') });
  if (r.status !== 0) fail(`git hash-object failed: ${r.stderr.trim()}`);
  const ids = r.stdout.trim().split('\n');
  const lines = plain.map((f, i) => {
    const mode = lstatSync(join(root, f)).mode & 0o100 ? '100755' : '100644';
    return `${mode} ${ids[i]} ${f}`;
  });
  for (const f of links) {
    const target = run('readlink', ['-n', f]).stdout;
    lines.push(`120000 ${run('git', ['hash-object', '--stdin'], { input: target }).stdout.trim()} ${f}`);
  }
  return digest(lines);
}
const hashOf = (commit) =>
  digest(
    git('ls-tree', '-r', '-z', commit).split('\0').filter(Boolean).flatMap((line) => {
      const [, mode, id, f] = /^(\d+) \w+ ([0-9a-f]+)\t([\s\S]*)$/.exec(line) ?? [];
      return f && isCode(f) ? [`${mode} ${id} ${f}`] : [];
    }),
  );

const planned = (step) => {
  const found = json('autobuild/plan.json')?.steps.find((s) => s.id === step);
  return found ?? fail(`the plan has no step ${step}`);
};
const current = () => json('autobuild/state.json')?.current ?? null;
const stateOf = (step) => json('autobuild/state.json')?.steps?.[step] ?? {};

// ---------- stacks: steps that stand on each other and share one run ----------

const asksWhole = (s) => (s.checks ?? []).some((c) => new RegExp(`gate\\.mjs evidence ${s.id} verify\\b`).test(c.cmd ?? c));
const asksMerge = (s) => (s.checks ?? []).some((c) => /gate\.mjs merged /.test(c.cmd ?? c));

/** The stack a step is in: its steps in the order of the plan. Null for a step that stands alone. */
function stackOf(step) {
  const name = planned(step).stack;
  if (!name) return null;
  const all = json('autobuild/plan.json').steps;
  const at = all.flatMap((s, i) => (s.stack === name ? [i] : []));
  const of = at.map((i) => all[i]);
  const last = of.at(-1).id;
  const wrong = (why) => fail(`stack ${name} of the plan is wrong: ${why}`);
  if (of.length < 2 || of.length > 3) wrong(`it has ${of.length} steps, and two or three may share a run`);
  if (at.at(-1) - at[0] !== at.length - 1) wrong('another step stands between its steps');
  if (of.some((s) => s.stack_last !== last)) wrong(`\`stack_last\` of each of its steps has to be ${last}`);
  if (of.some((s) => !s.review)) wrong('each of its steps needs an independent review of its own');
  if (of.some(asksMerge)) wrong('a step after the merge of main shares no run with a step before it');
  if (of.slice(0, -1).some(asksWhole)) wrong('a whole run that is due inside it would be held back');
  return { name, steps: of.map((s) => s.id), first: of[0].id, last, whole: asksWhole(of.at(-1)) };
}

/** Every stack, and that a whole run comes at the latest with every third step (order 1263). */
function stacks() {
  const out = [];
  let since = 0;
  for (const s of json('autobuild/plan.json').steps) {
    const stack = stackOf(s.id);
    since += 1;
    if (since > 3) fail(`${s.id} is step ${since} since the last whole run: one is due after every third step`);
    if (asksWhole(s)) since = 0;
    if (!stack) out.push(`${s.id}: alone${asksWhole(s) ? ', whole verify' : ''}`);
    else if (stack.first === s.id) out.push(`${stack.name}: ${stack.steps.join(', ')}; ${stack.whole ? 'whole verify' : 'package run'} with ${stack.last}`);
  }
  return out.join('\n');
}

// ---------- which packages ----------

const unitOf = (f) => /^((?:packages|apps)\/[^/]+|tools)\//.exec(f)?.[1] ?? null;

function packagesSince(commit) {
  const changed = [
    ...git('diff', '--name-only', '-z', commit, '--').split('\0'),
    ...git('ls-files', '-o', '--exclude-standard', '-z').split('\0'),
  ].filter((f) => f && isCode(f));
  if (changed.some((f) => FOR_ALL.test(f))) return ['packages', 'apps', 'tools'];
  const units = new Set(changed.map(unitOf).filter(Boolean));
  if (units.size === 0) return [];
  const all = [...new Set(git('ls-files', '-co', '--exclude-standard').split('\n').map(unitOf).filter(Boolean))];
  const names = new Map(all.flatMap((u) => {
    const p = json(`${u}/package.json`);
    return p ? [[u, p]] : [];
  }));
  const out = new Set(units);
  for (const unit of units) {
    const name = names.get(unit)?.name;
    for (const [user, p] of names) {
      if (name && { ...p.dependencies, ...p.devDependencies, ...p.peerDependencies }[name]) out.add(user);
    }
    const [kind, short] = unit.split('/');
    if (!short) continue;
    // A path in a string: '../../server/src/x.ts', 'packages/server/test/y'. Words in a comment are none.
    const path = `['"\`]([^'"\` ]*/)?(${kind}/|\\.\\./)${short}/(src|test|locales|migrations|server|package\\.json)`;
    const found = run('git', ['grep', '--untracked', '-lE', path, '--', 'packages', 'apps', 'tools']);
    if (found.status > 1) fail(`git grep failed: ${found.stderr.trim()}`);
    for (const f of found.stdout.split('\n')) if (unitOf(f)) out.add(unitOf(f));
  }
  return [...out].sort();
}
const covers = (ran, wanted) =>
  wanted.every((w) => ran.some((r) => w === r || w.startsWith(`${r}/`)));

// ---------- runs ----------

const runs = () =>
  existsSync(join(root, RUNS))
    ? readdirSync(join(root, RUNS)).filter((f) => f.endsWith('.json') && !f.endsWith('.owed.json')).map((f) => ({ file: f, ...json(`${RUNS}/${f}`) }))
    : [];
/** A whole run is the command `pnpm verify` itself, or GitHub's: no other command may be called one. */
const isWhole = (r) => r.commands?.some((c) => c.command === WHOLE || (/^\d+$/.test(r.github ?? '') && c.command === `GitHub run ${r.github}`));
const good = (r, hash) => r.exit === 0 && r.commands?.length > 0 && r.commands.every((c) => c.exit === 0) && r.hash === hash && r.hashAfter === hash && (r.kind !== 'verify' || isWhole(r));

function keep(step, kind, found) {
  mkdirSync(join(root, RUNS), { recursive: true });
  const file = `${RUNS}/${step}.${kind}.json`;
  writeFileSync(join(root, file), `${JSON.stringify({ step, kind, ...found }, null, 1)}\n`);
  if (found.exit === 0 && found.hash === found.hashAfter) tell(step, { kind, file, ...found });
  return file;
}

/** The lines for the reader, below the report's first line. What the gate asks is the file, not the line. */
function lines(step, wanted) {
  const report = `autobuild/reports/${step}.md`;
  if (text(report) === '') return;
  const rest = text(report).split('\n').filter((l) => !/^(Package tests|Verify): /.test(l));
  while (rest[1] === '') rest.splice(1, 1);
  rest.splice(1, 0, '', ...wanted, '');
  const now = rest.join('\n');
  if (now !== text(report)) writeFileSync(join(root, report), now);
}
function tell(step, run_, more = '') {
  const from = run_.github ? `GitHub run ${run_.github}, commit ${run_.commit}` : `${run_.seconds} s here`;
  const labels = run_.kind === 'verify' ? ['Package tests', 'Verify'] : ['Package tests'];
  lines(step, labels.map((label) => `${label}: exit 0 (${more}${from}; code ${run_.hash}; ${run_.file})`));
}

// ---------- what is owed ----------

const noteFile = (step) => `${RUNS}/${step}.owed.json`;
const noteOf = (step) => json(noteFile(step));
const notes = () =>
  existsSync(join(root, RUNS))
    ? readdirSync(join(root, RUNS)).filter((f) => f.endsWith('.owed.json')).map((f) => json(`${RUNS}/${f}`))
    : [];
const write = (note) => {
  mkdirSync(join(root, RUNS), { recursive: true });
  writeFileSync(join(root, noteFile(note.step)), `${JSON.stringify(note, null, 1)}\n`);
};
/** Every step whose run is owed: by its note, or because it is closed and no note says that it was paid. */
function unpaid() {
  const open = notes().filter((n) => !n.paid);
  const names = new Set(json('autobuild/plan.json').steps.map((s) => s.stack).filter(Boolean));
  for (const name of names) {
    const stack = stackOf(json('autobuild/plan.json').steps.find((s) => s.stack === name).id);
    for (const step of stack.steps) {
      const { status, review } = stateOf(step);
      // The gate of the last step has asked for the run, unless it was closed without it.
      if (status !== 'done' || noteOf(step) || (step === stack.last && review !== 'dropped')) continue;
      open.push({ step, stack: name, last: stack.last, lost: true });
    }
  }
  return open;
}

/** The commit the first step of the stack was issued on: what the shared run has to cover begins there. */
function stackBase(stack) {
  const now = current();
  // A step that was blocked or skipped left no code: the stack begins with the one after it.
  const first = stack.steps.find((step) => !['blocked', 'skipped'].includes(stateOf(step).status)) ?? stack.first;
  const base = now?.id === first ? now.base : noteOf(first)?.base;
  if (!base) fail(`nobody knows on which commit ${first}, the first step of stack ${stack.name}, was issued: its review gate left no note. HANDOVER.md, "A stack"`);
  if (!says('merge-base', '--is-ancestor', base, 'HEAD')) fail(`${base}, on which ${first} was issued, is not in this branch`);
  const merge = says('rev-parse', '-q', '--verify', 'MERGE_HEAD') ? 'the one in progress' : git('rev-list', '--merges', '--first-parent', '-1', `${base}..HEAD`).trim();
  if (merge) fail(`a merge (${merge}) stands inside stack ${stack.name}: its run cannot be made on joined code. HANDOVER.md, "A stack"`);
  return base;
}

function note(step, stack, base, more = {}) {
  if (!text(`autobuild/reports/${step}.review.md`).trim()) fail(`${step} has no independent review: autobuild/reports/${step}.review.md is missing`);
  write({ step, kind: 'owed', stack: stack.name, last: stack.last, base, code: hashHere(), paid: null, ...more });
  lines(step, [`Package tests: owed, with ${stack.last}`]);
  return `owed: built and reviewed; the run comes with ${stack.last} and covers ${stack.steps.join(', ')}`;
}

/** What keeps the last step from asking for the shared run: a step before it that is not closed. */
function unready(stack, but) {
  for (const step of stack.steps) {
    if (step === but) continue;
    const { status, review } = stateOf(step);
    if (['blocked', 'skipped'].includes(status)) continue;
    if (status !== 'done') return `${step} of stack ${stack.name} is not closed`;
    if (step === stack.last && !noteOf(step) && review !== 'dropped') continue;
    if (!noteOf(step) || (review === 'dropped' && !noteOf(step).byHand)) return `${step} of stack ${stack.name} was closed without its review gate: have it reviewed, then \`gate.mjs owe ${step} <commit it was issued on>\``;
  }
  return null;
}
function pay(stack, found) {
  for (const step of stack.steps) {
    const n = noteOf(step);
    if (!n && step !== stack.last) continue;
    if (n) write({ ...n, paid: { file: found.file, code: found.hash } });
    tell(step, found, stack.steps.length > 1 ? `one run for ${stack.steps.join(', ')}; ` : '');
  }
}
function unpay(stack) {
  for (const step of stack.steps) {
    const n = noteOf(step);
    if (!n) continue;
    // The line too when the note is open already: a dropped review takes the note back, not the report.
    if (n.paid) write({ ...n, paid: null });
    lines(step, [`Package tests: owed, with ${stack.last}`]);
  }
}
function owed() {
  const open = unpaid();
  return open.length ? open.map((n) => (n.lost ? `${n.step}: closed without a note of its review gate, run owed with ${n.last} (stack ${n.stack})` : `${n.step}: built and reviewed, run owed with ${n.last} (stack ${n.stack})`)).join('\n') : 'nothing is owed';
}
function owe() {
  const [step, commit] = args;
  const stack = step && commit ? stackOf(step) : fail('usage: owe <step> <commit it was issued on>');
  if (!stack) fail(`${step} is in no stack: it needs a run of its own`);
  if (current()?.id === step) fail(`${step} is in progress: its own gate notes it`);
  if (!says('merge-base', '--is-ancestor', commit, 'HEAD')) fail(`${commit} is not in this branch`);
  return note(step, stack, git('rev-parse', commit).trim(), { byHand: true });
}
function settle() {
  const stack = stackOf(args[0] ?? fail('usage: settle <step>')) ?? fail(`${args[0]} is in no stack`);
  if (stack.steps.includes(current()?.id)) fail(`${current().id} is in progress: the gate of ${stack.last} asks for the run`);
  const why = unready(stack, null);
  if (why) fail(why);
  const base = stackBase(stack);
  const found = look(stack.last, stack.whole, packagesSince(base));
  pay(stack, found);
  return `${found.kind} of ${found.step}, exit 0 on code ${found.hash}, for ${stack.steps.join(', ')}`;
}

/** The run that counts here: exit 0 on the present code, whole or of all packages that are wanted. */
function look(step, whole, wanted, lost = () => {}) {
  const hash = hashHere();
  const all = runs();
  const found = all.find((r) => good(r, hash) && (r.kind === 'verify' || (!whole && (wanted ? covers(r.packages ?? [], wanted) : r.step === step))));
  if (found) return { ...found, file: `${RUNS}/${found.file}` };
  lost();
  const near = all.filter((r) => r.step === step).map((r) => `${r.file}: exit ${r.exit}, code ${r.hash}${r.packages ? `, ${r.packages.join(' ')}` : ''}`);
  return fail(`no ${whole ? 'whole verify' : `run of ${wanted?.join(' ') ?? 'its packages'}`} with exit 0 on the present code ${hash}. There is: ${near.join('; ') || 'nothing'}. Run: bash autobuild/handoff/TWS12/package-tests.sh ${step}${whole ? ' verify' : ''}`);
}

function evidence() {
  const [step, whole] = args;
  if (!step || (whole && whole !== 'verify')) fail('usage: evidence <step> [verify]');
  const now = current();
  // Asked for a step that is not in progress, the answer is never "the run comes later".
  const phase = now?.id === step ? now.phase : 'review';
  const p = planned(step);
  const stack = stackOf(step);
  const others = unpaid().filter((n) => n.stack !== stack?.name);
  if (others.length) fail(`a run is still owed for ${others.map((n) => n.step).join(', ')}, with ${others[0].last}: nothing is built upon it before it is there (HANDOVER.md, "A stack")`);
  if (p.review && phase === 'build') return `build gate: the run is made on the reviewed code${stack ? `, with ${stack.last}` : ''}`;
  if (stack && step !== stack.last) {
    if (now?.id !== step) fail(`${step} is not in progress: its own review gate notes what is owed`);
    return note(step, stack, stackBase(stack));
  }
  if (stack) {
    const why = unready(stack, step);
    if (why) fail(why);
  }
  const base = stack ? stackBase(stack) : now?.id === step ? now.base : null;
  const wanted = base ? packagesSince(base) : null;
  if (wanted?.length === 0 && !whole) {
    if (stack) pay(stack, { kind: 'packages', seconds: 0, hash: hashHere(), file: 'no code was changed' });
    return 'no code was changed';
  }
  const found = look(step, whole, whole ? null : wanted, () => stack && unpay(stack));
  if (stack) pay(stack, found);
  return `${found.kind} of ${found.step}, exit 0 on code ${found.hash}${stack ? `, for ${stack.steps.join(', ')}` : ''}`;
}

/** Where the run of a step begins. A step that is not the last of its stack gets none. */
function baseOf(step) {
  const stack = stackOf(step);
  const now = current();
  if (!stack) return now?.id === step ? now.base : fail(`${step} is not in progress: give the commit it began on`);
  if (now?.id === step && step !== stack.last) fail(`${step} gets no run of its own: it is owed with ${stack.last}`);
  return stackBase(stack);
}

function save() {
  const [step, kind, file] = args;
  if (!planned(step) || !['packages', 'verify'].includes(kind)) fail('usage: save <step> <packages|verify> <file>');
  const found = JSON.parse(readFileSync(resolve(file), 'utf8'));
  if (kind === 'verify' && !isWhole(found)) fail(`${file} is no run of ${WHOLE}`);
  return keep(step, kind, found);
}

// ---------- main ----------

/** The merge commit when it brought main with TWS1 into this branch, else why not. */
function mergeProblem(commit) {
  if (!says('cat-file', '-e', `${commit}^{commit}`)) return `${commit} is no commit here`;
  const parents = git('rev-list', '--parents', '-1', commit).trim().split(' ').slice(1);
  if (parents.length < 2) return `${commit} is no merge`;
  if (!says('merge-base', '--is-ancestor', commit, 'HEAD')) return `${commit} is not in this branch`;
  if (!says('merge-base', '--is-ancestor', parents[1], 'refs/remotes/origin/main')) return `what ${commit} merged is not in origin/main`;
  if (!says('cat-file', '-e', `${parents[1]}:autobuild/archive/TWS1`)) return `main had no autobuild/archive/TWS1 at ${parents[1]}: TWS1 was not in it`;
  if (!says('cat-file', '-e', 'HEAD:autobuild/archive/TWS1/plan.json')) return 'autobuild/archive/TWS1/plan.json is missing here';
  if (json('autobuild/plan.json')?.project !== 'erp-final-TWS12') return 'autobuild/plan.json is not the plan of TWS12';
  if (json('autobuild/archive/TWS1/plan.json')?.project !== 'erp-final-TWS1') return "the archive of TWS1 does not hold TWS1's plan";
  return null;
}
const mergeLine = (step) => /^Merge: ([0-9a-f]{40})\b/m.exec(text(`autobuild/reports/${step}.md`))?.[1] ?? null;

function merged() {
  const [step] = args;
  const commit = mergeLine(step) ?? fail(`autobuild/reports/${step}.md lacks the line "Merge: <40 characters>"`);
  const problem = mergeProblem(commit);
  return problem ? fail(problem) : `main with TWS1 came in by ${commit}`;
}

function github() {
  const [step, id] = args;
  if (!planned(step) || !/^\d+$/.test(id ?? '')) fail('usage: github <step> <run id>');
  const merges = git('rev-list', '--merges', '--first-parent', says('cat-file', '-e', '213ab6694f^{commit}') ? '213ab6694f..HEAD' : 'HEAD').split('\n').filter(Boolean);
  if (!merges.some((m) => mergeProblem(m) === null)) fail('main with TWS1 is not merged yet: until then GitHub starts no run for this branch, and none counts');
  const api = (path) => {
    const r = run('gh', ['api', `repos/Abdes77/System_infra/${path}`]);
    if (r.status !== 0) fail(`GitHub does not answer about ${path}: ${r.stderr.trim()}`);
    return JSON.parse(r.stdout);
  };
  const ask = (path) => api(`actions/runs/${id}${path}`);
  const seen = ask('');
  if (seen.status !== 'completed' || seen.conclusion !== 'success' || seen.event !== 'pull_request') fail(`run ${id} is ${seen.event}, ${seen.status}, ${seen.conclusion}`);
  const { jobs, total_count: total } = ask('/jobs?per_page=100');
  const red = jobs.filter((j) => !['success', 'skipped'].includes(j.conclusion)).map((j) => j.name);
  const ran = (name) => jobs.some((j) => j.name === name && j.conclusion === 'success');
  if (jobs.length !== total || red.length || !ran('verify') || !ran('e2e')) fail(`run ${id}: not green, or without the jobs verify and e2e: ${red.join(', ')}`);
  const hash = hashHere();
  if (!says('cat-file', '-e', `${seen.head_sha}^{commit}`)) fail(`${seen.head_sha} is no commit here`);
  if (hashOf(seen.head_sha) !== hash) fail(`run ${id} was on ${seen.head_sha}, whose code is not the present one`);
  // A run of a pull request tests its commit joined with main as main was then: with more of main than
  // this branch holds, it was another code.
  if ((seen.pull_requests ?? []).some((p) => p.base?.ref !== 'main')) fail(`run ${id} was for a pull request that does not go to main`);
  const main = api('commits/main').sha;
  if (!/^[0-9a-f]{40}$/.test(main ?? '') || !says('cat-file', '-e', `${main}^{commit}`)) fail('main has moved: git fetch origin main, then again');
  if (!/^\d{4}-\d\d-\d\dT/.test(seen.created_at ?? '')) fail(`GitHub does not say when run ${id} began`);
  const joined = git('log', '-m', '-z', '--format=', '--name-only', `--before=${seen.created_at}`, `${seen.head_sha}..${main}`).split(/[\0\n]/).filter((f) => f && isCode(f));
  if (joined.length) fail(`run ${id} tested this branch joined with a newer main (${joined.slice(0, 3).join(', ')}), not this code: merge main, or make the run here`);
  return keep(step, 'verify', { github: id, commit: seen.head_sha, exit: 0, hash, hashAfter: hash, commands: [{ command: `GitHub run ${id}`, exit: 0 }] });
}

function secondpass() {
  const [step] = args;
  const line = /^Guard code changed after S14: (.+)$/m.exec(text(`autobuild/reports/${step}.md`))?.[1];
  if (!line) fail(`autobuild/reports/${step}.md lacks the line "Guard code changed after S14: none" or with the files`);
  if (/^none\b/.test(line)) return 'no second pass is due';
  if (text(`autobuild/reports/${step}.fable.review.md`) !== '') return 'the second pass is there';
  if (text('autobuild/FABLE_OWED.md').split('\n').some((l) => l.startsWith(`| TWS12 | ${step} `))) return 'the second pass is owed, by its row in FABLE_OWED.md';
  return fail(`guard code changed (${line}) and there is neither autobuild/reports/${step}.fable.review.md nor a row "| TWS12 | ${step} (review) |" in autobuild/FABLE_OWED.md`);
}

// ---------- the test of this file ----------

function selftest() {
  const dir = mkdtempSync(join(tmpdir(), 'tws12-gate-'));
  let failed = 0;
  try {
    const at = (f) => join(dir, f);
    const write = (f, t) => {
      mkdirSync(join(at(f), '..'), { recursive: true });
      writeFileSync(at(f), typeof t === 'string' ? t : JSON.stringify(t));
    };
    const sh = (command, a) => {
      const r = spawnSync(command, a, { cwd: dir, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${command} ${a.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    const commit = (message) => {
      sh('git', ['add', '-A']);
      sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'commit', '-q', '--allow-empty', '-m', message]);
      return sh('git', ['rev-parse', 'HEAD']);
    };
    const ask = (...a) => spawnSync(process.execPath, [self, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir } });
    const expect = (name, ok) => {
      console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`);
      if (!ok) failed += 1;
    };
    const passes = (name, ...a) => expect(name, ask(...a).status === 0);
    const refused = (name, word, ...a) => {
      const r = ask(...a);
      expect(name, r.status === 1 && r.stderr.includes(word));
    };
    let closed = {};
    const phase = (id, p, base) => write('autobuild/state.json', { current: id ? { id, phase: p, base } : null, steps: closed });
    const saved = (step, kind, more) => {
      const hash = ask('hash').stdout.trim();
      write('run.tmp.json', { exit: 0, seconds: 1, hash, hashAfter: hash, commands: [{ command: kind === 'verify' ? 'pnpm verify' : 'pnpm test', exit: 0 }], ...more });
      const r = ask('save', step, kind, at('run.tmp.json'));
      rmSync(at('run.tmp.json'));
      if (r.status !== 0) throw new Error(r.stderr);
    };

    sh('git', ['init', '-q', '-b', 'main']);
    write('autobuild/plan.json', { project: 'erp-final-TWS12', steps: [{ id: 'A', review: { model: 'opus' } }, { id: 'B', review: null }] });
    for (const [p, deps] of [['server', {}], ['server-admin', { '@erp/server': 'workspace:*' }], ['permissions', {}], ['money', {}], ['db', {}]]) {
      write(`packages/${p}/package.json`, { name: `@erp/${p}`, dependencies: deps });
      write(`packages/${p}/src/index.ts`, 'export {};\n');
    }
    write('packages/permissions/test/a.test.ts', "import '../../server/src/index.ts';\n");
    write('packages/money/src/b.ts', '// see packages/server/src/index.ts\n');
    write('apps/admin/package.json', { name: '@erp/admin', dependencies: { '@erp/server-admin': 'workspace:*' } });
    write('tools/x.mjs', "read('packages/server/src/index.ts');\n");
    write('docs/a.md', 'a\n');
    write('autobuild/reports/A.md', 'STATUS: DONE\n\nwords\n');
    const base = commit('base');

    phase('A', 'review', base);
    passes('a step that changed no code needs no run', 'evidence', 'A');
    write('packages/server/src/index.ts', 'export const a = 1;\n');
    phase('A', 'build', base);
    passes('build gate: no run is asked for', 'evidence', 'A');
    phase('A', 'review', base);
    refused('review gate: without a run it is refused', 'nothing', 'evidence', 'A');
    const list = ask('packages').stdout.trim();
    expect(`the packages: ${list}`, list === 'packages/permissions packages/server packages/server-admin tools');
    saved('A', 'packages', { packages: ['packages/server'] });
    refused('a run of too few packages is refused', 'packages/permissions', 'evidence', 'A');
    saved('A', 'packages', { packages: list.split(' ') });
    passes('the run on this code passes', 'evidence', 'A');
    expect('the line stands in the report', /^Package tests: exit 0 \(/m.test(readFileSync(at('autobuild/reports/A.md'), 'utf8')) && readFileSync(at('autobuild/reports/A.md'), 'utf8').startsWith('STATUS: DONE\n'));
    refused('it is no whole verify', 'whole verify', 'evidence', 'A', 'verify');
    const before = ask('hash').stdout;
    for (const f of ['docs/DECISIONS.md', 'docs/KPI_LOG.md', 'docs/acceptance/suites.json', 'autobuild/kpi.json', 'autobuild/reports/A.md']) write(f, 'b\n');
    expect('a record, a reading or a report does not change the hash', ask('hash').stdout === before);
    for (const f of ['docs/a.md', '.env.example', 'biome.json', '.github/workflows/ci.yml', 'autobuild/specs/w.txt', 'autobuild/coord.mjs', 'e2e/a.spec.ts']) {
      const was = existsSync(at(f)) ? readFileSync(at(f), 'utf8') : null;
      write(f, 'other\n');
      const counts = ask('hash').stdout !== before;
      const all = ask('packages').stdout.trim() === 'packages apps tools';
      if (was === null) rmSync(at(f));
      else write(f, was);
      expect(`what tests read beside the code counts, and for everybody: ${f}`, counts && all && ask('hash').stdout === before);
    }
    symlinkSync('nowhere', at('packages/server/src/gone'));
    expect('a link to nothing counts', ask('hash').stdout !== before);
    rmSync(at('packages/server/src/gone'));
    write('autobuild/reports/A.md', 'STATUS: DONE\n\nwords\n');
    const next = commit('A');
    expect('a commit does not change the hash, and the hash of the commit is the same', ask('hash').stdout === before && ask('hash', next).stdout === before);
    chmodSync(at('packages/server/src/index.ts'), 0o755);
    expect('the mode of a file counts', ask('hash').stdout !== before);
    chmodSync(at('packages/server/src/index.ts'), 0o644);
    write('packages/server/test/new.test.ts', 'x\n');
    refused('one new file afterwards: a new run is due', 'no run', 'evidence', 'A');
    saved('A', 'packages', { exit: 1, commands: [{ command: 'x', exit: 1 }], packages: list.split(' ') });
    refused('a red run is none', 'exit 1', 'evidence', 'A');
    saved('A', 'packages', { hashAfter: 'other', packages: list.split(' ') });
    refused('a run during which the code changed is none', 'no run', 'evidence', 'A');
    write('run.tmp.json', { exit: 0, hash: ask('hash').stdout.trim(), hashAfter: ask('hash').stdout.trim(), commands: [{ command: 'pnpm test packages/server', exit: 0 }] });
    refused('another command is not kept as a whole verify', 'no run of pnpm verify', 'save', 'A', 'verify', at('run.tmp.json'));
    write('autobuild/handoff/TWS12/runs/A.verify.json', { step: 'A', kind: 'verify', ...JSON.parse(readFileSync(at('run.tmp.json'), 'utf8')) });
    rmSync(at('run.tmp.json'));
    refused('nor taken for one when it lies there', 'whole verify', 'evidence', 'A', 'verify');
    saved('A', 'verify', {});
    passes('a whole verify is the package run too', 'evidence', 'A');
    passes('and the whole verify', 'evidence', 'A', 'verify');
    phase('B', 'build', next);
    passes('a step without review is asked at its only gate, and takes a run of another step on equal code', 'evidence', 'B', 'verify');
    write('packages/server/test/new.test.ts', 'y\n');
    refused('not on other code', 'whole verify', 'evidence', 'B', 'verify');
    write('packages/db/src/index.ts', 'export const d = 1;\n');
    expect('packages/db is for everybody', ask('packages').stdout.trim() === 'packages apps tools');

    // A stack of three, then the next one.
    const report = (id) => readFileSync(at(`autobuild/reports/${id}.md`), 'utf8');
    const before3 = commit('before the stack');
    const plan = (change = (x) => x) => write('autobuild/plan.json', { project: 'erp-final-TWS12', steps: change([
      { id: 'A', review: { model: 'opus' } }, { id: 'B', review: null },
      ...['C', 'D', 'E'].map((id) => ({ id, review: { model: 'opus' }, stack: 'x', stack_last: 'E', checks: [{ cmd: `node gate.mjs evidence ${id}` }] })),
      ...['F', 'G'].map((id) => ({ id, review: { model: 'opus' }, stack: 'y', stack_last: 'G', checks: [{ cmd: `node gate.mjs evidence ${id}${id === 'G' ? ' verify' : ''}` }] })),
      { id: 'H', review: { model: 'opus' }, checks: [{ cmd: 'node gate.mjs merged H' }, { cmd: 'node gate.mjs evidence H verify' }] },
    ]) });
    plan();
    for (const id of ['C', 'D', 'E', 'F', 'G']) write(`autobuild/reports/${id}.md`, 'STATUS: DONE\n\nwords\n');
    passes('nothing is owed at first', 'owed');
    write('packages/server/src/index.ts', 'export const c = 1;\n');
    phase('C', 'build', before3);
    passes('the build gate of the first step of a stack', 'evidence', 'C');
    phase('C', 'review', before3);
    refused('a step without its review is not noted', 'no independent review', 'evidence', 'C');
    write('autobuild/reports/C.review.md', 'fine\n');
    expect('the first step passes as owed', ask('evidence', 'C').stdout.startsWith('owed: '));
    expect('its report says so', report('C') === 'STATUS: DONE\n\nPackage tests: owed, with E\n\nwords\n');
    ask('evidence', 'C');
    expect('asked twice, the report has the line once', report('C') === 'STATUS: DONE\n\nPackage tests: owed, with E\n\nwords\n');
    expect('`owed` names it', ask('owed').stdout.trim() === 'C: built and reviewed, run owed with E (stack x)');
    refused('it gets no run of its own', 'no run of its own', 'packages', 'C');
    const afterC = commit('C');
    closed = { C: { status: 'done', review: 'applied' } };
    write('packages/permissions/src/index.ts', 'export const d = 1;\n');
    phase('A', 'build', afterC);
    refused('a step outside the stack does not pass while the run is owed', 'still owed', 'evidence', 'A');
    phase('F', 'build', afterC);
    refused('nor does the first step of another stack', 'still owed', 'evidence', 'F');
    phase('E', 'review', afterC);
    refused('the last step not before the one in the middle is closed', 'D of stack x is not closed', 'evidence', 'E');
    phase('D', 'review', afterC);
    write('autobuild/reports/D.review.md', 'fine\n');
    passes('the second step is owed too', 'evidence', 'D');
    const afterD = commit('D');
    closed = { ...closed, D: { status: 'done', review: 'applied' } };
    write('packages/money/src/b.ts', 'export const e = 1;\n');
    phase('E', 'build', afterD);
    passes('the build gate of the last step asks for nothing', 'evidence', 'E');
    phase('E', 'review', afterD);
    write('autobuild/reports/E.review.md', 'fine\n');
    refused('its review gate asks for the run', 'no run of', 'evidence', 'E');
    const shared = ask('packages', 'E').stdout.trim();
    expect(`the run covers all three steps: ${shared}`, shared === 'packages/money packages/permissions packages/server packages/server-admin tools' && ask('packages').stdout.trim() === shared);
    saved('E', 'packages', { packages: ['packages/money'] });
    refused("a run of the last step's packages alone is refused", 'packages/permissions', 'evidence', 'E');
    saved('E', 'packages', { exit: 1, commands: [{ command: 'x', exit: 1 }], packages: shared.split(' ') });
    refused('a red run is refused', 'exit 1', 'evidence', 'E');
    expect('and all stay owed', ask('owed').stdout.trim().split('\n').length === 2 && report('C').includes('owed, with E'));
    saved('E', 'packages', { packages: shared.split(' ') });
    passes('the green run of all packages passes', 'evidence', 'E');
    expect('it stands in the reports of all three', ['C', 'D', 'E'].every((id) => /^STATUS: DONE\n\nPackage tests: exit 0 \(one run for C, D, E; 1 s here; code /.test(report(id)) && !report(id).includes('owed')));
    expect('nothing is owed any more', ask('owed').stdout.trim() === 'nothing is owed');
    write('packages/money/src/b.ts', 'export const e = 2;\n');
    refused('a repair after the run asks for a new one', 'no run of', 'evidence', 'E');
    expect('and the earlier steps are owed again', ask('owed').stdout.trim().split('\n').length === 2 && report('D').includes('Package tests: owed, with E') && !report('D').includes('exit 0'));
    write('autobuild/reports/C.md', report('C').replace('owed, with E', 'exit 0 (left by a review that was taken out)'));
    refused('a line that is left of a dropped review', 'no run of', 'evidence', 'E');
    expect('is put right', report('C').includes('Package tests: owed, with E') && !report('C').includes('exit 0'));
    saved('E', 'verify', {});
    passes('a whole verify pays for the stack too', 'evidence', 'E');
    expect('with both lines', /^Verify: exit 0 \(one run for C, D, E; /m.test(report('C')));
    const afterE = commit('E');
    closed = { ...closed, E: { status: 'done', review: 'applied' } };
    phase('F', 'build', afterE);
    passes('now the next stack may begin', 'evidence', 'F');

    // A note that is gone, or steps that were all closed without their review gates, open no door.
    const noteC = readFileSync(at('autobuild/handoff/TWS12/runs/C.owed.json'), 'utf8');
    rmSync(at('autobuild/handoff/TWS12/runs/C.owed.json'));
    refused('a closed step whose note is gone is owed', 'still owed for C', 'evidence', 'F');
    expect('and `owed` names it', ask('owed').stdout.startsWith('C: closed without a note'));
    write('autobuild/handoff/TWS12/runs/C.owed.json', noteC);
    const was = closed;
    closed = { ...was, C: { status: 'blocked' }, D: { status: 'skipped' }, E: { status: 'done', review: 'dropped' } };
    phase('F', 'build', afterE);
    refused('a last step whose review was dropped, with nobody before it, is owed', 'still owed for E', 'evidence', 'F');
    closed = was;

    // The first step was blocked: the stack begins with the one after it.
    for (const id of ['C', 'D']) write(`${id}.keep`, readFileSync(at(`autobuild/handoff/TWS12/runs/${id}.owed.json`), 'utf8'));
    rmSync(at('autobuild/handoff/TWS12/runs/C.owed.json'));
    rmSync(at('autobuild/handoff/TWS12/runs/D.owed.json'));
    closed = { ...was, C: { status: 'blocked' }, D: { status: 'todo' }, E: { status: 'todo' } };
    phase('D', 'review', afterC);
    expect('after a blocked first step the second is owed, from its own commit', ask('evidence', 'D').stdout.startsWith('owed: ') && JSON.parse(readFileSync(at('autobuild/handoff/TWS12/runs/D.owed.json'), 'utf8')).base === afterC);
    closed = { ...was, C: { status: 'blocked' }, D: { status: 'skipped' }, E: { status: 'todo' } };
    rmSync(at('autobuild/handoff/TWS12/runs/D.owed.json'));
    phase('E', 'review', afterD);
    saved('E', 'verify', {});
    passes('and a last step that stands alone then closes with its run', 'evidence', 'E');

    // A merge inside a stack.
    closed = was;
    for (const id of ['C', 'D']) {
      write(`autobuild/handoff/TWS12/runs/${id}.owed.json`, { ...JSON.parse(readFileSync(at(`${id}.keep`), 'utf8')), paid: null });
      rmSync(at(`${id}.keep`));
    }
    sh('git', ['add', '-A']);
    const beforeMerge = commit('owed');
    sh('git', ['checkout', '-q', '-b', 'side', afterC]);
    write('packages/other/src/a.ts', 'x\n');
    commit('side');
    sh('git', ['checkout', '-q', 'main']);
    sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', '-q', '--no-commit', '--no-ff', 'side']);
    phase(null);
    saved('E', 'verify', {});
    refused('owed is not paid while a merge is in progress', 'stands inside stack x', 'settle', 'C');
    commit('joined');
    saved('E', 'verify', {});
    refused('nor by a run on joined code', 'stands inside stack x', 'settle', 'C');
    refused('and such a run is not begun', 'stands inside stack x', 'packages', 'E', 'verify');
    sh('git', ['reset', '-q', '--hard', beforeMerge]);
    phase(null);
    saved('E', 'verify', {});
    passes('before the merge it is', 'settle', 'C');
    commit('paid');

    // The last step does not come, or a step was closed without its review gate.
    write('packages/server/src/index.ts', 'export const f = 1;\n');
    phase('F', 'review', afterE);
    write('autobuild/reports/F.review.md', 'fine\n');
    passes('F is owed', 'evidence', 'F');
    const afterF = commit('F');
    closed = { ...closed, F: { status: 'done', review: 'applied' }, G: { status: 'blocked' } };
    phase('G', 'review', afterF);
    saved('G', 'packages', { packages: ['packages', 'apps', 'tools'] });
    refused('settle not while the gate can do it', 'is in progress', 'settle', 'F');
    phase(null);
    refused('the last step was blocked: settle asks for the whole run the stack owes', 'whole verify', 'settle', 'F');
    saved('G', 'verify', {});
    passes('and pays with it', 'settle', 'F');
    expect('F has its line', /^Verify: exit 0 /m.test(report('F')) && ask('owed').stdout.trim() === 'nothing is owed');
    closed = { ...closed, F: { status: 'done', review: 'dropped' }, G: { status: 'todo' } };
    phase('G', 'review', afterF);
    write('autobuild/reports/G.review.md', 'fine\n');
    refused('a step whose review was dropped holds the stack', 'without its review gate', 'evidence', 'G', 'verify');
    passes('until its review exists and it is noted by hand', 'owe', 'F', afterE);
    passes('then the last step passes', 'evidence', 'G', 'verify');
    refused('a step in no stack is never owed', 'in no stack', 'owe', 'A', afterE);

    // What the plan may not say. A and B count as the steps before the first whole run.
    passes('a whole run can be made for a closed step that stands alone', 'packages', 'A', 'verify');
    refused('a package run cannot', 'not in progress', 'packages', 'A');
    write('packages/server/src/index.ts', 'export const late = 1;\n');
    refused('asked about a closed step, the gate wants the run', 'whole verify', 'evidence', 'A', 'verify');
    write('packages/server/src/index.ts', 'export const f = 1;\n');
    refused('five steps without a whole run', 'after every third step', 'stacks');
    plan((x) => { x[1].checks = [{ cmd: 'node gate.mjs evidence B verify' }]; x[4].checks = [{ cmd: 'node gate.mjs evidence E verify' }]; return x; });
    expect('the plan with its stacks', ask('stacks').stdout.trim() === 'A: alone\nB: alone, whole verify\nx: C, D, E; whole verify with E\ny: F, G; whole verify with G\nH: alone, whole verify');
    const bad = (name, word, change) => { plan(change); refused(name, word, 'evidence', 'G', 'verify'); };
    bad('four steps in a stack', 'two or three', (x) => x.map((s) => (['D', 'E', 'F', 'G'].includes(s.id) ? { ...s, stack: 'y', stack_last: 'G' } : s)));
    bad('a stack over the merge of main', 'after the merge', (x) => x.map((s) => (['G', 'H'].includes(s.id) ? { ...s, stack: 'y', stack_last: 'H', checks: s.id === 'G' ? [] : s.checks } : s.id === 'F' ? { id: 'F', review: s.review } : s)));
    bad('a stack that holds back a whole run', 'held back', (x) => x.map((s) => (s.id === 'F' ? { ...s, checks: [{ cmd: 'node gate.mjs evidence F verify' }] } : s)));
    bad('a stack with a step between', 'between', (x) => [...x.filter((s) => s.id !== 'B' && s.id !== 'G'), x[1], x[6]]);
    bad('a stack with a step that has no review', 'review of its own', (x) => x.map((s) => (s.id === 'F' ? { ...s, review: null } : s)));
    bad('a stack whose steps name another last step', 'stack_last', (x) => x.map((s) => (s.id === 'F' ? { ...s, stack_last: 'F' } : s)));
    plan();
    phase(null);

    refused('no merge line', 'lacks', 'merged', 'A');
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${next}\n`);
    refused('a commit that is no merge', 'no merge', 'merged', 'A');
    commit('before');
    sh('git', ['checkout', '-q', '-b', 'other', base]);
    write('autobuild/archive/TWS1/plan.json', { project: 'erp-final-TWS1', steps: [] });
    const other = commit('TWS1 in main');
    sh('git', ['update-ref', 'refs/remotes/origin/main', other]);
    sh('git', ['checkout', '-q', 'main']);
    sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', '-q', '--no-ff', '-m', 'merge', 'other']);
    const mergeCommit = sh('git', ['rev-parse', 'HEAD']);
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${mergeCommit}\n`);
    passes('the real merge', 'merged', 'A');
    // GitHub, by a stand-in of `gh` that answers from files.
    const head = commit('reports');
    const later = new Date(Date.now() + 60_000).toISOString();
    mkdirSync(at('.git/bin'), { recursive: true });
    write('.git/bin/gh', '#!/bin/sh\ncase "$2" in */jobs*) cat .git/jobs;; */commits/main) cat .git/main;; *) cat .git/run;; esac\n');
    chmodSync(at('.git/bin/gh'), 0o755);
    const hub = (run_ = {}, jobs = ['verify', 'e2e'], tip = other) => {
      write('.git/run', { status: 'completed', conclusion: 'success', event: 'pull_request', head_sha: head, created_at: later, pull_requests: [{ base: { ref: 'main' } }], ...run_ });
      write('.git/jobs', { total_count: jobs.length, jobs: jobs.map((name) => ({ name, conclusion: 'success' })) });
      write('.git/main', { sha: tip });
      return spawnSync(process.execPath, [self, 'github', 'A', '7'], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir, PATH: `${at('.git/bin')}:${process.env.PATH}` } });
    };
    const not = (name, word, ...a) => { const r = hub(...a); expect(name, r.status === 1 && r.stderr.includes(word)); };
    not('a red run of GitHub', 'failure', { conclusion: 'failure' });
    not('one that still goes on', 'in_progress', { status: 'in_progress' });
    not('one without the browser jobs', 'without the jobs', {}, ['verify']);
    not('one on other code', 'not the present one', { head_sha: base });
    not('one for a pull request to another branch', 'does not go to main', { pull_requests: [{ base: { ref: 'x' } }] });
    not('main is newer than what is known here', 'git fetch', {}, undefined, 'f'.repeat(40));
    sh('git', ['checkout', '-q', 'other']);
    write('packages/money/src/c.ts', 'export {};\n');
    const newer = commit('newer main');
    sh('git', ['checkout', '-q', 'main']);
    not('one that tested this branch joined with a newer main', 'joined with a newer main', {}, undefined, newer);
    expect('one from before that main counts', hub({ created_at: '2001-01-01T00:00:00Z' }, undefined, newer).status === 0);
    expect('the green run on this code counts', hub().status === 0);
    phase('H', 'review', head);
    passes('as a whole verify', 'evidence', 'H', 'verify');
    write('autobuild/archive/TWS1/plan.json', { project: 'erp-final-TWS12', steps: [] });
    refused("the trap: our plan in TWS1's archive", "TWS1's plan", 'merged', 'A');

    refused('no word on guard code', 'lacks', 'secondpass', 'A');
    write('autobuild/reports/A.md', 'STATUS: DONE\nGuard code changed after S14: none\n');
    passes('none changed', 'secondpass', 'A');
    write('autobuild/reports/A.md', 'STATUS: DONE\nGuard code changed after S14: packages/x\n');
    refused('changed and not read', 'neither', 'secondpass', 'A');
    write('autobuild/FABLE_OWED.md', '| TWS12 | A (review) | why |\n');
    passes('changed and owed', 'secondpass', 'A');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  if (failed) fail(`${failed} cases failed`);
  return 'every case as it should be';
}

const commands = {
  evidence,
  owed,
  stacks,
  settle,
  owe,
  packages: () => {
    const asked = args[0] ?? current()?.id ?? fail('no step is in progress: give the commit it began on');
    // A whole run needs no list, so it can be made for a step that is closed, after main moved.
    if (args[1] === 'verify' && asked !== current()?.id && !stackOf(asked)) return '';
    return packagesSince(json('autobuild/plan.json').steps.some((s) => s.id === asked) ? baseOf(asked) : asked).join(' ');
  },
  hash: () => (args[0] ? hashOf(args[0]) : hashHere()),
  save,
  github,
  merged,
  secondpass,
  selftest,
};
if (!Object.hasOwn(commands, cmd ?? '')) fail(`usage: gate.mjs ${Object.keys(commands).join(' | ')}`);
console.log(commands[cmd]());
