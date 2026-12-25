// `node autobuild/steps/tab6-needs.mjs remote [--no-fetch]`: may step TAB6S10 (merge the needs) start?
// `node autobuild/steps/tab6-needs.mjs tree`: is what TAB2 and TAB3 provide in this working tree, and
// are autobuild/plan.json and state.json still those of TAB6? Every step after TAB6S10 asks this first.
// Reads only; no dependencies. Exit 0: yes, 1: no (the reasons are printed), 2: wrong use.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (...args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  return { ok: r.status === 0, status: r.status, out: (r.stdout ?? '').trim(), err: (r.stderr ?? '').trim() };
};

// What TAB6 uses of the two tracks: the file and a text it must hold.
const NAMES = [
  ['TAB2', 'packages/server/src/experiments/goals/revenue.ts', 'export async function measureRevenue('],
  ['TAB2', 'packages/server/src/experiments/goals/revenue.ts', 'export function revenueGoal('],
  ['TAB2', 'packages/server/src/experiments/goals/revenue.ts', 'export function paidGoal('],
  ['TAB2', 'packages/server/src/experiments/baseline.ts', 'export function figuresOfSample('],
  ['TAB2', 'packages/db/migrations/platform/4312_revenue_entries.sql', 'platform.revenue_entries'],
  ['TAB3', 'packages/server/src/experiments/arm.ts', 'export async function armFor('],
  ['TAB3', 'packages/server/src/experiments/apply-fns.ts', 'export interface ApplyFns<'],
  ['TAB3', 'packages/server-admin/src/experiments/applies.ts', 'export function registerPlatformApply('],
  ['TAB3', 'packages/server-admin/src/experiments/apply.ts', 'applyVersion('],
  ['TAB3', 'packages/db/migrations/platform/4320_experiment_policy.sql', 'platform.experiment_applies'],
];
const missingIn = (read) =>
  NAMES.filter(([, file, text]) => !(read(file) ?? '').includes(text)).map(
    ([track, file, text]) => `${track}: ${file} lacks "${text}"`,
  );

// Conflicts of these files are lists, texts or generated: any other one is a decision about code.
const HARMLESS = [/^docs\//, /^autobuild\//, /^pnpm-lock\.yaml$/, /^tools\/contract-frozen\.json$/, /^THIRD_PARTY\.md$/];

const show = (ref, path) => {
  const r = git('show', `${ref}:${path}`);
  return r.ok ? r.out : null;
};
const json = (ref, path) => {
  try {
    return JSON.parse(show(ref, path) ?? 'null');
  } catch {
    return null;
  }
};

/** The branches of a track, the newest commit first; a chain may take a track over on a new branch. */
const branchesOf = (track) =>
  git(
    'for-each-ref',
    '--sort=-committerdate',
    '--format=%(refname:short)',
    `refs/remotes/origin/claude/final-build-${track}`,
    `refs/remotes/origin/claude/final-build-${track}-*`,
  )
    .out.split('\n')
    .filter(Boolean);

/**
 * The plan and the state of `track` on `ref`; a closed track has them in its archive (autobuild/CHAIN.md, closing).
 * Null when `ref` holds neither.
 */
function runOf(ref, track) {
  for (const dir of ['autobuild', `autobuild/archive/${track}`]) {
    const plan = json(ref, `${dir}/plan.json`);
    const state = json(ref, `${dir}/state.json`);
    if (plan?.project === `erp-final-${track}` && state?.steps) return { plan, state };
  }
  return null;
}

/** Why the building steps on `ref` are not all done and reviewed; empty when they are. */
function openSteps(ref, track, mustBeReviewed) {
  const run = runOf(ref, track);
  if (!run) return [`${ref} holds no plan and state of ${track}, in autobuild/ or its archive`];
  const { plan, state } = run;
  const why = [];
  for (const step of plan.steps) {
    if (step.kind === 'accept' || step.kind === 'docs') continue;
    const { status, review } = state.steps[step.id] ?? {};
    if (status !== 'done') why.push(`${step.id} is ${status ?? 'not started'}`);
    else if (step.review && review !== 'applied') why.push(`${step.id} is done and its review is "${review}"`);
  }
  for (const id of mustBeReviewed) {
    if (!plan.steps.some((s) => s.id === id && s.review)) why.push(`${id} is not in the plan with a review`);
  }
  return why;
}

function codeConflicts(ours, theirs) {
  const r = git('merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs);
  if (r.status === 0) return [];
  if (r.status !== 1) return [`git merge-tree failed: ${r.err}`];
  return r.out.split('\n').slice(1).filter((f) => f && !HARMLESS.some((h) => h.test(f)));
}

const some = (files) => `${files.slice(0, 6).join(', ')}${files.length > 6 ? ', …' : ''}`;

function remote() {
  if (!process.argv.includes('--no-fetch')) {
    const f = git('fetch', '--quiet', 'origin');
    if (!f.ok) {
      console.error(`git fetch failed: ${f.err}`);
      return 1;
    }
  }
  const main = 'origin/main';
  const lacking = missingIn((file) => show(main, file));
  if (lacking.length === 0) {
    console.log(`MET, case A: ${main} (${git('rev-parse', '--short', main).out}) holds TAB2 and TAB3. Merge ${main} only.`);
    return 0;
  }
  console.log(`case A is not met: ${main} lacks ${lacking.length} of ${NAMES.length} names`);

  // A track may have several branches: the first that fits counts. When none fits, the one that lacks least is told.
  const tab2InMain = !lacking.some((l) => l.startsWith('TAB2'));
  const best = (found) => found.sort((x, y) => x.why.length - y.why.length)[0];
  const fault3 = (ref) => {
    const why = openSteps(ref, 'TAB3', ['TAB3S14a', 'TAB3S14b']);
    // Conflicts in the engine's code are TAB3's to settle and to have reviewed, not TAB6's.
    if (!git('merge-base', '--is-ancestor', main, ref).ok) {
      const files = codeConflicts(main, ref);
      if (files.length > 0) why.push(`${ref} has not merged ${main}, and ${files.length} code files conflict: ${some(files)}`);
    }
    return why;
  };
  const tab3 = best(branchesOf('tab3').map((ref) => ({ ref, why: fault3(ref) }))) ?? { why: ['no branch of TAB3'] };
  const fault2 = (ref) => {
    const why = openSteps(ref, 'TAB2', []);
    const files = tab3.ref ? codeConflicts(tab3.ref, ref) : [];
    if (files.length > 0) why.push(`${ref} and ${tab3.ref} conflict in ${files.length} code files: ${some(files)}`);
    return why;
  };
  const tab2 = tab2InMain
    ? { why: [] }
    : (best(branchesOf('tab2').map((ref) => ({ ref, why: fault2(ref) }))) ?? { why: ['no branch of TAB2'] });
  const why = [...tab3.why, ...tab2.why];
  if (why.length > 0) {
    console.log(`NOT MET, case B:\n${why.map((w) => `  - ${w}`).join('\n')}`);
    return 1;
  }
  const at = (ref) => `${ref} (${git('rev-parse', ref).out})`;
  const list = [main, ...(tab2InMain ? [] : [tab2.ref]), tab3.ref].map(at);
  console.log(`MET, case B. Merge in this order, the branches without their run files:\n${list.map((l) => `  - ${l}`).join('\n')}`);
  return 0;
}

function tree() {
  const read = (file) => (existsSync(join(root, file)) ? readFileSync(join(root, file), 'utf8') : null);
  const why = missingIn(read);
  const plan = JSON.parse(read('autobuild/plan.json') ?? 'null');
  if (plan?.project !== 'erp-final-TAB6') why.push(`autobuild/plan.json is that of ${plan?.project}`);
  const state = read('autobuild/state.json');
  if (state && !state.includes('"TAB6S')) why.push('autobuild/state.json names no step of TAB6');
  if (!(read('autobuild/SPEC.md') ?? '').startsWith('# Spec of track TAB6')) why.push('autobuild/SPEC.md is not that of TAB6');
  const foreign = readdirSync(join(root, 'autobuild/steps')).filter((f) => /^tab[1-57]/i.test(f));
  if (foreign.length > 0) why.push(`autobuild/steps holds files of another track: ${foreign.slice(0, 5).join(', ')}`);
  if (git('diff', '--name-only', '--diff-filter=U').out) why.push('there are unmerged files');
  if (why.length > 0) {
    console.log(`NOT IN THE TREE:\n${why.map((w) => `  - ${w}`).join('\n')}`);
    return 1;
  }
  console.log(`the tree holds all ${NAMES.length} names of TAB2 and TAB3, and the run files are those of TAB6`);
  return 0;
}

const modes = { remote, tree };
const mode = modes[process.argv[2]];
if (!mode) {
  console.error('usage: node autobuild/steps/tab6-needs.mjs remote [--no-fetch] | tree');
  process.exit(2);
}
process.exit(mode());
