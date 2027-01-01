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
//   github <step> <run id>     keeps GitHub's run as a whole verify: green, `verify` and `e2e` among its
//                              jobs, on a commit with exactly this code. Before the merge of main only for
//                              the draft pull request whose base is the landed branch LANDED. The two checks
//                              that ci.yml skips for a base other than main are run here for every run
//   pending <step> <run id>    the last step of a stack, whose run goes on at GitHub on exactly this code:
//                              its review gate then passes as owed. One step ahead may be built meanwhile;
//                              that step's review gate waits until `github` has found the run green
//   base                       where this track's pull request has to go now, and the commit when it is fixed
//   merged <step>|<commit>|all the line "Merge: <commit>" of the report, this commit, or each merge of this
//                              branch is a real merge of main with TWS1, and took nothing of main away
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
/** The base of this track's draft pull request until main is merged: a branch that landed, all of it in ours. */
const LANDED = { ref: 'claude/final-build-bundle-18-a', sha: process.env.TWS12_GATE_LANDED || '5a5a9a975084fc956b2e351d32a58b780a8891a5' };
/**
 * The commit that brought TWS1's code into main (pull request 359), and files that are its code. Its archive
 * came later, with its closing documents: it says "closed", not "in main".
 */
const TWS1 = process.env.TWS12_GATE_TWS1 || '5a021f0f7d585dbf124af3fa33922f9ba940a6b2';
const TWS1_CODE = ['packages/server/src/sites', 'tools/kpi/sites/kws4.mjs', 'tools/kpi/sites/kws6.mjs', 'tools/kpi/sites/cache.mjs'];
/** Where other tracks' run files lie: a plain merge takes away in silence what this branch had deleted at its start. */
const OTHERS = ['autobuild/steps', 'autobuild/reports', 'autobuild/failed', 'autobuild/handoff', 'autobuild/specs', 'autobuild/archive'];
/** What ci.yml asks only of a pull request to main. */
const REVIEWED = [['tools/checks/frozen.mjs', '--reviewed'], ['tools/checks/e2e-gate.mjs', '--reviewed']];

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
    ? readdirSync(join(root, RUNS)).filter((f) => f.endsWith('.json') && !/\.(owed|pending)\.json$/.test(f)).map((f) => ({ file: f, ...json(`${RUNS}/${f}`) }))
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
  const from = run_.github ? `GitHub run ${run_.github}${run_.attempt > 1 ? `, its second attempt, red in the first: ${run_.redBefore.join(', ') || 'none'}` : ''}, commit ${run_.commit}` : `${run_.seconds} s here`;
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
    if (n.paid || n.run) write({ ...n, paid: null, run: undefined, commit: undefined, checks: undefined });
    lines(step, [`Package tests: owed, with ${stack.last}`]);
  }
}
function owed() {
  const open = unpaid();
  return open.length ? open.map((n) => (n.run ? `${n.step}: built and reviewed, GitHub run ${n.run} on ${n.commit} goes on (stack ${n.stack})` : n.lost ? `${n.step}: closed without a note of its review gate, run owed with ${n.last} (stack ${n.stack})` : `${n.step}: built and reviewed, run owed with ${n.last} (stack ${n.stack})`)).join('\n') : 'nothing is owed';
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
  if (others.length && ahead(p, phase, others)) return `build gate: one step ahead of GitHub run ${others[0].run}. Its review gate waits for that run: gate.mjs github ${others[0].last} ${others[0].run}`;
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
  const on = stack && whole ? going(step, stack, base) : null;
  if (on) return on;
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
  if (!says('cat-file', '-e', `${TWS1}^{commit}`) || !says('merge-base', '--is-ancestor', TWS1, parents[1])) return `main at ${parents[1]} does not hold ${TWS1}: TWS1 was not in it`;
  for (const at of [parents[1], commit, 'HEAD']) {
    const gone = TWS1_CODE.filter((f) => !says('cat-file', '-e', `${at}:${f}`));
    if (gone.length) return `TWS1's code is not whole at ${at}: ${gone.join(', ')}`;
  }
  const since = (filter, ...at) => git('diff', '--name-only', '--no-renames', `--diff-filter=${filter}`, '-z', parents[1], commit, '--', ...at).split('\0').filter(Boolean);
  const lost = since('D', ...OTHERS);
  if (lost.length) return `${commit} took ${lost.length} run files of other tracks out of main, as ${lost[0]}`;
  const code = since('D', 'packages/server/src/sites', 'tools/kpi/sites');
  if (code.length) return `${commit} took ${code.length} files of TWS1's code out of main, as ${code[0]}`;
  // Git's renaming writes our plan, state and spec over those of another run, without a conflict: files
  // that main brought new, and that are not as main has them.
  const over = since('MT', ...OTHERS).filter((f) => !says('cat-file', '-e', `${parents[0]}:${f}`));
  if (over.length) return `${commit} wrote over ${over.length} run files of other tracks, as ${over[0]}: git checkout ${parents[1]} -- <file>`;
  // At the very end our plan is archived too.
  if ((json('autobuild/plan.json') ?? json('autobuild/archive/TWS12/plan.json'))?.project !== 'erp-final-TWS12') return 'autobuild/plan.json is not the plan of TWS12';
  // The trap of the archive, once it is there: Git puts our files into it.
  if (there('autobuild/archive/TWS1') && json('autobuild/archive/TWS1/plan.json')?.project !== 'erp-final-TWS1') return "the archive of TWS1 does not hold TWS1's plan";
  return null;
}
const mergeLine = (step) => /^Merge: ([0-9a-f]{40})\b/m.exec(text(`autobuild/reports/${step}.md`))?.[1] ?? null;

function merged() {
  const [step] = args;
  if (step === 'all') {
    const all = mergesTo();
    for (const m of all) { const problem = mergeProblem(m); if (problem) fail(problem); }
    return all.length ? `${all.length} merges, each of them sound` : fail('main is not merged yet');
  }
  const commit = /^[0-9a-f]{40}$/.test(step ?? '') ? step : mergeLine(step) ?? fail(`autobuild/reports/${step}.md lacks the line "Merge: <40 characters>"`);
  const problem = mergeProblem(commit);
  return problem ? fail(problem) : `main with TWS1 came in by ${commit}`;
}

const pendingFile = (step) => `${RUNS}/${step}.pending.json`;
const api = (path, raw = false) => {
  const r = run('gh', ['api', `repos/Abdes77/System_infra/${path}`]);
  if (r.status !== 0) fail(`GitHub does not answer about ${path}: ${r.stderr.trim()}`);
  return raw ? r.stdout : JSON.parse(r.stdout);
};
/** The merges of this branch since it left TWS1's, newest first. */
const mergesTo = (commit = 'HEAD') =>
  git('rev-list', '--merges', '--first-parent', says('cat-file', '-e', '213ab6694f^{commit}') ? `213ab6694f..${commit}` : commit).split('\n').filter(Boolean);
const mainIsIn = (commit = 'HEAD') => mergesTo(commit).some((m) => mergeProblem(m) === null);

/** What GitHub says about a run, as far as it is true while the run goes on: whose it is, its commit, its base. */
function askRun(id) {
  const seen = api(`actions/runs/${id}`);
  if (seen.event !== 'pull_request' || (seen.path ?? '').split('@')[0] !== '.github/workflows/ci.yml') fail(`run ${id} is no run of ci.yml for a pull request`);
  if (seen.head_repository?.full_name !== 'Abdes77/System_infra') fail(`run ${id} is of another repository`);
  const { jobs, total_count: total } = api(`actions/runs/${id}/jobs?per_page=100`);
  if (jobs.length !== total) fail(`run ${id} has more jobs than were read`);
  if (!/^[0-9a-f]{40}$/.test(seen.head_sha ?? '') || !says('cat-file', '-e', `${seen.head_sha}^{commit}`)) fail(`${seen.head_sha} is no commit here`);
  if (!says('merge-base', '--is-ancestor', seen.head_sha, 'HEAD')) fail(`${seen.head_sha}, which run ${id} tested, is not in this branch`);
  const bases = (seen.pull_requests ?? []).map((p) => p.base);
  const joined = mainIsIn(seen.head_sha);
  if (joined ? bases.some((b) => b?.ref !== 'main') : bases.length !== 1 || bases[0]?.ref !== LANDED.ref || bases[0]?.sha !== LANDED.sha)
    fail(joined ? `run ${id} was for a pull request that does not go to main` : `run ${id} was not for the one pull request whose base is ${LANDED.ref} at ${LANDED.sha}: before main is merged no other counts`);
  // Skipped is green only for the two jobs that run on main alone.
  const red = jobs.filter((j) => j.status === 'completed' && j.conclusion !== 'success' && !(j.conclusion === 'skipped' && ['migrate', 'deploy'].includes(j.name))).map((j) => j.name);
  // One attempt more is what the board allows for a red that is not ours (COORDINATION section 3, point 4);
  // what was red in the first stands in the record and in the reports.
  const attempt = seen.run_attempt ?? 1;
  if (attempt > 2) fail(`run ${id} is in its attempt ${attempt}: a red that comes back is no chance`);
  const redBefore = attempt === 1 ? [] : api(`actions/runs/${id}/attempts/1/jobs?per_page=100`).jobs.filter((j) => !['success', 'skipped'].includes(j.conclusion)).map((j) => j.name);
  return { seen, jobs, red, joined, commit: seen.head_sha, attempt, redBefore };
}

/**
 * GitHub tests a pull request joined with its base, as its log says. What it tested has to be our commit, to
 * the last file. Only a main that is ahead by nothing that tests read may be joined in beside it.
 */
function sameAsOurs(id, { jobs, commit, joined }) {
  const job = jobs.find((j) => j.name === 'static') ?? fail(`run ${id} has no job static`);
  const log = api(`actions/jobs/${job.id}/logs`, true);
  const [, tested] = /\+([0-9a-f]{40}):refs\/remotes\/pull\/\d+\/merge\b/.exec(log) ?? [];
  const [, head, base] = /HEAD is now at [0-9a-f]+ Merge ([0-9a-f]{40}) into ([0-9a-f]{40})\b/.exec(log) ?? [];
  if (!tested || head !== commit || (!joined && base !== LANDED.sha)) fail(`the log of run ${id} does not say that it tested ${commit} joined with ${joined ? 'main' : LANDED.sha}`);
  if (joined && !says('cat-file', '-e', `${base}^{commit}`)) fail(`run ${id} was joined with ${base}, which is no commit here: git fetch origin main, then again`);
  if (joined && !says('merge-base', '--is-ancestor', base, commit)) {
    const more = git('log', '-m', '-z', '--format=', '--name-only', `${commit}..${base}`).split(/[\0\n]/).filter((f) => f && isCode(f));
    if (more.length) fail(`run ${id} tested this branch joined with a newer main (${more.slice(0, 3).join(', ')}), not this code: merge main, or make the run here`);
    return;
  }
  if (!says('merge-base', '--is-ancestor', base, commit)) fail(`${base}, the base of run ${id}, is not in ${commit}: it tested more than our code`);
  const made = api(`git/commits/${tested}`);
  const tree = git('rev-parse', `${commit}^{tree}`).trim();
  if (made.tree?.sha !== tree || made.parents?.map((p) => p.sha).join(' ') !== `${base} ${commit}`) fail(`what run ${id} tested (${tested}) is not the tree of ${commit}`);
}

/** The two checks ci.yml leaves out when the base is not main, on the tree as it stands here. */
function reviewedHere() {
  return REVIEWED.map((a) => {
    const r = run(process.execPath, a);
    if (r.status !== 0) fail(`node ${a.join(' ')} is red here, and GitHub does not run it for this base: ${(r.stderr || r.stdout).trim().split('\n').slice(0, 5).join(' ')}`);
    return { command: `node ${a.join(' ')}`, exit: 0 };
  });
}

function pending() {
  const [step, id] = args;
  if (!planned(step) || !/^\d+$/.test(id ?? '')) fail('usage: pending <step> <run id>');
  const stack = stackOf(step) ?? fail(`${step} stands alone: nothing is built ahead of its run`);
  const now = current();
  if (step !== stack.last || !stack.whole) fail(`${step} is not the last step of its stack: the run comes with ${stack.last}`);
  if (now?.id !== step || now.phase !== 'review' || !text(`autobuild/reports/${step}.review.md`).trim()) fail(`${step} is not reviewed yet`);
  const why = unready(stack, step);
  if (why) fail(why);
  const { seen, red, commit } = askRun(id);
  if (seen.status !== 'in_progress') fail(`run ${id} is ${seen.status}: only a run that has its machines and goes on is waited for`);
  if (red.length) fail(`run ${id} is red already: ${red.join(', ')}`);
  const code = hashHere();
  if (hashOf(commit) !== code) fail(`run ${id} is on ${commit}, whose code is not the present one`);
  const checks = reviewedHere();
  writeFileSync(join(root, pendingFile(step)), `${JSON.stringify({ step, kind: 'pending', run: id, commit, code, checks }, null, 1)}\n`);
  return `GitHub run ${id} on ${commit} is waited for; now the review gate of ${step}`;
}

/** At the review gate of a stack's last step: the run that goes on at GitHub on exactly this code, if there is one. */
function going(step, stack, base) {
  const p = json(pendingFile(step));
  const code = hashHere();
  if (!p || p.code !== code || runs().some((r) => good(r, code) && r.kind === 'verify')) return null;
  const { seen, red, commit } = askRun(p.run);
  // It ended between `pending` and this gate: judged now, as `github` does, so that no try is lost.
  if (seen.status === 'completed' && !red.length && seen.conclusion === 'success') { accept(step, p.run); return null; }
  // It had its machines at `pending`. GitHub calls it queued again while its last jobs wait for one.
  if (seen.status === 'completed' || red.length) fail(`GitHub run ${p.run} is ${seen.status}, ${seen.conclusion}${red.length ? `, red: ${red.join(', ')}` : ''}: HANDOVER.md, "A stack"`);
  if (commit !== p.commit || hashOf(commit) !== code) fail(`GitHub run ${p.run} is not on this code`);
  for (const one of stack.steps) {
    const had = noteOf(one);
    if (one !== step && !had) continue;
    write({ ...(had ?? { step: one, kind: 'owed', stack: stack.name, last: stack.last, base, code }), paid: null, run: p.run, commit, ...(one === step ? { code, checks: p.checks } : {}) });
    lines(one, [`Package tests: owed, GitHub run ${p.run} on commit ${commit} goes on`]);
  }
  return `owed: GitHub run ${p.run} goes on on exactly this code, for ${stack.steps.join(', ')}`;
}

/** Whether a step may pass its build gate though a run is owed: it is the one after the stack whose run goes on. */
function ahead(p, phase, others) {
  if (!p.review || phase !== 'build' || asksMerge(p)) return false;
  const stack = stackOf(others[0].step);
  if (others.some((n) => !n.run || n.run !== others[0].run || n.stack !== stack.name) || !others.some((n) => n.step === stack.last)) return false;
  const ids = json('autobuild/plan.json').steps.map((s) => s.id);
  return ids.indexOf(p.id) === ids.indexOf(stack.last) + 1;
}

function github() {
  const [step, id] = args;
  if (!planned(step) || !/^\d+$/.test(id ?? '')) fail('usage: github <step> <run id>');
  return accept(step, id);
}
function accept(step, id) {
  const facts = askRun(id);
  const { seen, jobs, red, joined, commit } = facts;
  if (seen.status !== 'completed' || seen.conclusion !== 'success') fail(`run ${id} is ${seen.event}, ${seen.status}, ${seen.conclusion}${red.length ? `, red: ${red.join(', ')}` : ''}`);
  const ran = (name) => jobs.some((j) => j.name === name && j.conclusion === 'success');
  if (red.length || !ran('verify') || !ran('e2e')) fail(`run ${id}: not green, or without the jobs verify and e2e: ${red.join(', ')}`);
  const hash = hashOf(commit);
  const n = noteOf(step);
  let checks = null;
  if (hash !== hashHere()) {
    // One step ahead has changed the tree. Then the run has to be the one this step was closed on, and the
    // code ab.mjs committed for it the one that was tested.
    const waited = n && !n.paid && n.run === id && n.commit === commit && n.code === hash;
    const closed = waited ? git('log', '-1', '--format=%H', '--', noteFile(step)).trim() : '';
    if (!closed || hashOf(closed) !== hash) fail(`run ${id} was on ${commit}, whose code is not the present one`);
    checks = n.checks;
    if (checks?.length !== REVIEWED.length) fail(`the two checks with --reviewed are not noted for ${step}`);
  }
  sameAsOurs(id, facts);
  // Here for every run: whether ci.yml ran them hangs on the base the pull request had then.
  checks ??= reviewedHere();
  const file = keep(step, 'verify', { github: id, commit, attempt: facts.attempt, ...(facts.attempt > 1 ? { redBefore: facts.redBefore } : {}), ...(joined ? {} : { base: LANDED }), exit: 0, hash, hashAfter: hash, commands: [{ command: `GitHub run ${id}`, exit: 0 }, ...(checks ?? [])] });
  if (n && !n.paid && n.run === id) pay(stackOf(step), { kind: 'verify', file, github: id, commit, hash, attempt: facts.attempt, redBefore: facts.redBefore });
  return file;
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
    let tws1 = 'f'.repeat(40);
    const ask = (...a) => spawnSync(process.execPath, [self, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir, TWS12_GATE_TWS1: tws1 } });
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
    for (const f of ['frozen', 'e2e-gate']) write(`tools/checks/${f}.mjs`, "import { existsSync } from 'node:fs';\nprocess.exit(process.argv[2] === '--reviewed' && !existsSync('.git/not-reviewed') ? 0 : 1);\n");
    write('autobuild/reports/A.md', 'STATUS: DONE\n\nwords\n');
    const base = commit('base');
    // GitHub, by a stand-in of `gh` that answers from files.
    mkdirSync(at('.git/bin'), { recursive: true });
    write('.git/bin/gh', '#!/bin/sh\ncase "$2" in */logs) cat .git/log;; */attempts/*) cat .git/first;; */jobs*) cat .git/jobs;; */git/commits/*) cat .git/made;; *) cat .git/run;; esac\n');
    chmodSync(at('.git/bin/gh'), 0o755);
    const withHub = (landed, ...a) => spawnSync(process.execPath, [self, ...a], { cwd: dir, encoding: 'utf8', env: { ...process.env, TWS12_GATE_ROOT: dir, TWS12_GATE_LANDED: landed, TWS12_GATE_TWS1: tws1, PATH: `${at('.git/bin')}:${process.env.PATH}` } });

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

    // GitHub before the merge of main: the run goes on, one step ahead is built, and no more.
    {
      const landed = base;
      const plan0 = readFileSync(at('autobuild/plan.json'), 'utf8');
      plan((x) => { x[4].checks = [{ cmd: 'node gate.mjs evidence E verify' }]; return x; });
      for (const id of ['C', 'D']) write(`autobuild/handoff/TWS12/runs/${id}.owed.json`, { ...JSON.parse(readFileSync(at(`autobuild/handoff/TWS12/runs/${id}.owed.json`), 'utf8')), paid: null });
      closed = { C: { status: 'done', review: 'applied' }, D: { status: 'done', review: 'applied' } };
      write('packages/money/src/b.ts', 'export const e = 3;\n');
      phase('E', 'review', afterD);
      const tested = commit('E: reviewed, for GitHub');
      const tree = sh('git', ['rev-parse', `${tested}^{tree}`]);
      const green = ['static', 'verify', 'e2e'].map((name, i) => ({ id: i, name, status: 'completed', conclusion: 'success' }));
      const onMain = ['migrate', 'deploy'].map((name) => ({ name, status: 'completed', conclusion: 'skipped' }));
      const hub = ({ seen = {}, jobs = [...green, ...onMain], log, made = {} } = {}) => {
        write('.git/run', { status: 'completed', conclusion: 'success', event: 'pull_request', path: '.github/workflows/ci.yml', head_repository: { full_name: 'Abdes77/System_infra' }, head_sha: tested, pull_requests: [{ base: { ref: 'claude/final-build-bundle-18-a', sha: landed } }], ...seen });
        write('.git/jobs', { total_count: jobs.length, jobs });
        write('.git/log', log ?? `x +${'a'.repeat(40)}:refs/remotes/pull/9/merge\ny HEAD is now at aaaaaaa Merge ${tested} into ${landed}\n`);
        write('.git/made', { tree: { sha: tree }, parents: [{ sha: landed }, { sha: tested }], ...made });
      };
      const no = (name, word, facts, ...a) => { hub(facts); const r = withHub(landed, ...a); expect(name, r.status === 1 && r.stderr.includes(word)); };
      const yes = (name, word, facts, ...a) => { hub(facts); const r = withHub(landed, ...a); expect(name, r.status === 0 && r.stdout.includes(word)); if (r.status) console.log(r.stderr); };
      const on = { seen: { status: 'in_progress', conclusion: null }, jobs: [green[0], { name: 'tests (1)', status: 'in_progress', conclusion: null }] };
      const G = ['github', 'E', '7'];
      expect('before the merge it goes to the landed branch', withHub(landed, 'base').stdout.trim() === `claude/final-build-bundle-18-a ${landed}`);
      no('before the merge: a base that is main', 'no other counts', { seen: { pull_requests: [{ base: { ref: 'main', sha: landed } }] } }, ...G);
      no('the landed branch at another commit', 'no other counts', { seen: { pull_requests: [{ base: { ref: 'claude/final-build-bundle-18-a', sha: tested } }] } }, ...G);
      no('no pull request named', 'no other counts', { seen: { pull_requests: [] } }, ...G);
      no('a run of another workflow', 'no run of ci.yml', { seen: { path: '.github/workflows/scratch.yml' } }, ...G);
      no('a run by a push', 'no run of ci.yml', { seen: { event: 'push' } }, ...G);
      no('a run of a fork', 'another repository', { seen: { head_repository: { full_name: 'x/y' } } }, ...G);
      no('a red job', 'red: tests (1)', { seen: { conclusion: 'failure' }, jobs: [...green, { name: 'tests (1)', status: 'completed', conclusion: 'failure' }] }, ...G);
      no('a skipped job that does not belong to main alone', 'not green', { jobs: [...green, { name: 'browser (1)', status: 'completed', conclusion: 'skipped' }] }, ...G);
      no('a log that names another base', 'does not say', { log: `+${'a'.repeat(40)}:refs/remotes/pull/9/merge\nHEAD is now at aaaaaaa Merge ${tested} into ${tested}\n` }, ...G);
      no('a log without the joined commit', 'does not say', { log: 'nothing' }, ...G);
      no('a joined commit with another tree', 'is not the tree of', { made: { tree: { sha: 'b'.repeat(40) } } }, ...G);
      const aside = sh('git', ['commit-tree', tree, '-p', landed, '-m', 'aside']);
      write('.git/first', { jobs: [{ name: 'tests (3)', conclusion: 'failure' }, { name: 'browser (2)', conclusion: 'timed_out' }, green[0]] });
      no('a third attempt', 'is in its attempt 3', { seen: { run_attempt: 3 } }, ...G);
      no('a commit that is not in this branch', 'is not in this branch', { seen: { head_sha: aside } }, ...G);
      write('.git/not-reviewed', '');
      no('the checks ci.yml leaves out are red here', 'is red here', {}, ...G);
      no('and a run is not waited for with them', 'is red here', on, 'pending', 'E', '7');
      rmSync(at('.git/not-reviewed'));
      no('a run that has no machine yet is not waited for', 'only a run that has its machines', { seen: { status: 'queued', conclusion: null }, jobs: [] }, 'pending', 'E', '7');
      no('nor one that is red already', 'red already: static', { ...on, jobs: [{ ...green[0], conclusion: 'failure' }] }, 'pending', 'E', '7');
      no('nor for a step inside the stack', 'not the last step', on, 'pending', 'D', '7');
      no('nor for a step that stands alone', 'stands alone', on, 'pending', 'B', '7');
      write('packages/money/src/b.ts', 'export const e = 4;\n');
      no('nor on other code', 'not the present one', on, 'pending', 'E', '7');
      write('packages/money/src/b.ts', 'export const e = 3;\n');
      no('without that the last step is refused as ever', 'whole verify', on, 'evidence', 'E', 'verify');
      yes('a run that goes on on this code is waited for', 'is waited for', on, 'pending', 'E', '7');
      const early = ['C', 'D'].map((id) => [id, readFileSync(at(`autobuild/handoff/TWS12/runs/${id}.owed.json`), 'utf8'), report(id)]).concat([['E', null, report('E')]]);
      yes('a run that ended green between `pending` and the gate is judged by the gate', 'verify of E, exit 0', { seen: { run_attempt: 2 } }, 'evidence', 'E', 'verify');
      expect('and a second attempt says in every report what was red in the first', ['C', 'D', 'E'].every((id) => report(id).includes('GitHub run 7, its second attempt, red in the first: tests (3), browser (2), commit ')));
      for (const [id, n, r] of early) { if (n) write(`autobuild/handoff/TWS12/runs/${id}.owed.json`, n); write(`autobuild/reports/${id}.md`, r); }
      rmSync(at('autobuild/handoff/TWS12/runs/E.verify.json'));
      no('the gate asks again: red by then', 'red: static', { ...on, jobs: [{ ...green[0], conclusion: 'failure' }] }, 'evidence', 'E', 'verify');
      yes('the review gate of the last step passes as owed, also while its last jobs wait', 'owed: GitHub run 7', { ...on, seen: { status: 'queued', conclusion: null } }, 'evidence', 'E', 'verify');
      expect('all three reports say so, none says exit 0', ['C', 'D', 'E'].every((id) => report(id).includes(`Package tests: owed, GitHub run 7 on commit ${tested} goes on`) && !report(id).includes('exit 0')));
      expect('and `owed` names all three', ask('owed').stdout.trim().split('\n').length === 3 && ask('owed').stdout.includes('E: built and reviewed, GitHub run 7'));
      const shut = commit('E: review');
      closed = { ...closed, E: { status: 'done', review: 'applied' } };
      write('packages/server/src/index.ts', 'export const g = 1;\n');
      phase('F', 'build', shut);
      passes('the next step may be built: its build gate passes', 'evidence', 'F');
      phase('G', 'build', shut);
      refused('the one after it not', 'still owed', 'evidence', 'G', 'verify');
      phase('H', 'build', shut);
      refused('nor a step that stands alone elsewhere', 'still owed', 'evidence', 'H', 'verify');
      phase('F', 'review', shut);
      write('autobuild/reports/F.review.md', 'fine\n');
      refused('the review gate of the step ahead waits', 'still owed', 'evidence', 'F');
      no('a run that still goes on pays nothing', 'in_progress', on, ...G);
      no('nor another run than the one waited for', 'not the present one', {}, 'github', 'E', '8');
      no('nor a red one', 'failure', { seen: { conclusion: 'failure' } }, ...G);
      refused('and the step ahead waits on', 'still owed', 'evidence', 'F');
      const kept = ['C', 'D', 'E'].map((id) => [id, readFileSync(at(`autobuild/handoff/TWS12/runs/${id}.owed.json`), 'utf8'), report(id)]);
      const back = () => { for (const [id, n, t] of kept) { write(`autobuild/handoff/TWS12/runs/${id}.owed.json`, n); write(`autobuild/reports/${id}.md`, t); } rmSync(at('autobuild/handoff/TWS12/runs/E.verify.json'), { force: true }); };
      yes('the green run pays, though the step ahead has changed the tree', 'E.verify.json', {}, ...G);
      expect('with the base and the two checks in the record', (() => { const k = JSON.parse(readFileSync(at('autobuild/handoff/TWS12/runs/E.verify.json'), 'utf8')); return k.base.sha === landed && k.commands.length === 3; })());
      expect('all three reports have it', ['C', 'D', 'E'].every((id) => /^Verify: exit 0 \(one run for C, D, E; GitHub run 7, commit /m.test(report(id))) && ask('owed').stdout.trim() === 'nothing is owed');
      expect('and the step ahead passes its review gate', ask('evidence', 'F').stdout.startsWith('owed: '));
      rmSync(at('autobuild/handoff/TWS12/runs/F.owed.json'));
      // Red instead: repaired in the tree, with the step ahead, and a new whole run on all of it.
      back();
      write('packages/money/src/b.ts', 'export const e = 5;\n');
      refused('after a repair the old run pays nothing', 'whole verify', 'settle', 'C');
      saved('E', 'verify', {});
      passes('a new whole run on the repaired tree does', 'settle', 'C');
      passes('and then the step ahead goes on', 'evidence', 'F');
      sh('git', ['reset', '-q', '--hard', afterD]);
      sh('git', ['clean', '-fdq', '--', 'autobuild', 'packages']);
      sh('git', ['reset', '-q', '--hard', afterE]);
      write('autobuild/plan.json', plan0);
      closed = { C: { status: 'done', review: 'applied' }, D: { status: 'done', review: 'applied' }, E: { status: 'done', review: 'applied' } };
      phase('F', 'build', afterE);
    }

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
    write('autobuild/reports/TWS1S01.md', 'STATUS: DONE\n');
    const early = commit('main before TWS1');
    const kpis = ['kws4', 'kws6', 'cache'].map((n) => `tools/kpi/sites/${n}.mjs`);
    for (const f of ['packages/server/src/sites/store.ts', 'packages/server/src/sites/host.ts', ...kpis]) write(f, 'export {};\n');
    const landing = commit('TWS1 in main, its archive not');
    rmSync(at(kpis[2]));
    const torn = commit('a main without a file of TWS1');
    sh('git', ['reset', '-q', '--hard', landing]);
    write('docs/other.md', 'a later track\n');
    const other = commit('main goes on');
    tws1 = landing;
    sh('git', ['update-ref', 'refs/remotes/origin/main', other]);
    sh('git', ['checkout', '-q', 'main']);
    const join_ = (what, change = () => {}) => {
      sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', 'merge', '-q', '--no-ff', '--no-commit', what]);
      change();
      const made = commit('merge');
      write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${made}\n`);
      return made;
    };
    const beforeMain = sh('git', ['rev-parse', 'HEAD']);
    const apart = () => sh('git', ['reset', '-q', '--hard', beforeMain]);
    const reads = (f, ...a) => { const r = withHub(base, ...a); return f(r); };
    join_(early);
    refused('a main before TWS1 was in it', 'TWS1 was not in it', 'merged', 'A');
    expect('with it the pull request keeps its first base', reads((r) => r.stdout.trim() === `claude/final-build-bundle-18-a ${base}`, 'base'));
    apart();
    sh('git', ['update-ref', 'refs/remotes/origin/main', torn]);
    join_(torn);
    refused("a main that lacks a file of TWS1's code", 'not whole', 'merged', 'A');
    apart();
    sh('git', ['update-ref', 'refs/remotes/origin/main', other]);
    join_('other', () => rmSync(at(kpis[0])));
    refused("a merge that lost a file of TWS1's code", 'kws4.mjs', 'merged', 'A');
    apart();
    join_('other', () => rmSync(at('packages/server/src/sites/host.ts')));
    refused("a merge that lost another file of TWS1's folder", "files of TWS1's code out of main", 'merged', 'A');
    apart();
    join_('other', () => rmSync(at('autobuild/reports/TWS1S01.md')));
    refused("a merge that took TWS1's reports out of main in silence", 'run files of other tracks', 'merged', 'A');
    apart();
    sh('git', ['update-ref', 'refs/remotes/origin/main', early]);
    join_('other');
    refused('a merge of what is not in origin/main', 'not in origin/main', 'merged', 'A');
    apart();
    sh('git', ['update-ref', 'refs/remotes/origin/main', other]);
    sh('git', ['checkout', '-q', 'other', '--', 'packages/server/src/sites', 'tools/kpi/sites']);
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${commit('copied, not merged')}\n`);
    refused("TWS1's code without a merge", 'no merge', 'merged', 'A');
    apart();
    const mergeCommit = join_('other');
    passes('the real merge, though the archive of TWS1 is not in main yet', 'merged', 'A');
    // After the merge, with main as the base.
    const head = commit('reports');
    const hub = (run_ = {}, jobs = ['static', 'verify', 'e2e'], tip = other) => {
      write('.git/run', { status: 'completed', conclusion: 'success', event: 'pull_request', path: '.github/workflows/ci.yml', head_repository: { full_name: 'Abdes77/System_infra' }, head_sha: head, pull_requests: [{ base: { ref: 'main' } }], ...run_ });
      write('.git/jobs', { total_count: jobs.length, jobs: jobs.map((name) => ({ name, status: 'completed', conclusion: 'success' })) });
      write('.git/log', `+${'a'.repeat(40)}:refs/remotes/pull/9/merge\nHEAD is now at aaaaaaa Merge ${head} into ${tip}\n`);
      write('.git/made', { tree: { sha: sh('git', ['rev-parse', `${head}^{tree}`]) }, parents: [{ sha: tip }, { sha: head }] });
      return withHub(base, 'github', 'A', '7');
    };
    const not = (name, word, ...a) => { const r = hub(...a); expect(name, r.status === 1 && r.stderr.includes(word)); };
    not('a red run of GitHub', 'failure', { conclusion: 'failure' });
    not('one that still goes on', 'in_progress', { status: 'in_progress' });
    not('one without the browser jobs', 'without the jobs', {}, ['static', 'verify']);
    not('one on a commit from before the merge is judged by the base of that time', 'no other counts', { head_sha: base });
    write('packages/money/src/b.ts', 'export const other = 1;\n');
    not('one on other code', 'not the present one');
    sh('git', ['checkout', '-q', '--', 'packages/money/src/b.ts']);
    not('one for a pull request to another branch', 'does not go to main', { pull_requests: [{ base: { ref: 'x' } }] });
    not('after the merge the landed branch is no base any more', 'does not go to main', { pull_requests: [{ base: { ref: 'claude/final-build-bundle-18-a', sha: base } }] });
    not('main is newer than what is known here', 'git fetch', {}, undefined, 'f'.repeat(40));
    sh('git', ['checkout', '-q', 'other']);
    write('packages/money/src/c.ts', 'export {};\n');
    const newer = commit('newer main');
    sh('git', ['reset', '-q', '--hard', other]);
    write('docs/DECISIONS.md', 'a line of main\n');
    const words = commit('words of main');
    sh('git', ['checkout', '-q', 'main']);
    not('one that tested this branch joined with a newer main', 'joined with a newer main', {}, undefined, newer);
    expect('one from before that main counts: its log names the main it was joined with', hub().status === 0);
    expect('a main that is ahead by a record alone does no harm', hub({}, undefined, words).status === 0);
    write('.git/not-reviewed', '');
    not('the two checks are asked here after the merge too: ci.yml leaves them out when the base was another', 'is red here');
    rmSync(at('.git/not-reviewed'));
    expect('the pull request goes to main now', withHub(base, 'base').stdout.trim() === 'main');
    expect('the green run on this code counts', hub().status === 0);
    phase('H', 'review', head);
    passes('as a whole verify', 'evidence', 'H', 'verify');
    write('autobuild/archive/TWS1/plan.json', { project: 'erp-final-TWS1', steps: [] });
    write('autobuild/reports/A.md', `STATUS: DONE\nMerge: ${mergeCommit}\n`);
    passes('with the archive of TWS1 there too', 'merged', 'A');
    // A later main, in which TWS1's run files are archived. Git takes that for a renaming of ours.
    rmSync(at('autobuild/archive/TWS1'), { recursive: true });
    write('autobuild/reports/A.md', 'STATUS: DONE\n');
    const mine = commit('ours before the second merge');
    sh('git', ['checkout', '-q', 'other']);
    sh('git', ['reset', '-q', '--hard', other]);
    for (const f of ['plan.json', 'SPEC.md']) write(`autobuild/archive/TWS1/${f}`, f === 'plan.json' ? { project: 'erp-final-TWS1', steps: [] } : 'the spec of TWS1\n');
    const archived = commit('TWS1 is archived');
    sh('git', ['update-ref', 'refs/remotes/origin/main', archived]);
    sh('git', ['checkout', '-q', 'main']);
    const second = join_('other', () => write('autobuild/archive/TWS1/SPEC.md', 'the spec of TWS12\n'));
    refused('a second merge that wrote our spec into the archive of TWS1', 'wrote over 1 run files', 'merged', second);
    refused('is found among all merges', 'wrote over', 'merged', 'all');
    sh('git', ['reset', '-q', '--hard', mine]);
    const right = join_('other');
    passes('a right one passes by its commit', 'merged', right);
    expect('and with the first', ask('merged', 'all').stdout.startsWith('2 merges'));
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
  base: () => (mainIsIn() ? 'main' : `${LANDED.ref} ${LANDED.sha}`),
  pending,
  merged,
  secondpass,
  selftest,
};
if (!Object.hasOwn(commands, cmd ?? '')) fail(`usage: gate.mjs ${Object.keys(commands).join(' | ')}`);
console.log(commands[cmd]());
