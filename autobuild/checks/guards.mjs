// Track TVSP2, planner's check (not a builder file; protected in every step). Reviewers are not
// bound by `protect`, so this always-run check repeats the guard for builders and reviewers alike.
// "Unchanged" means as in the last merged main (`base.mjs`), so main's own changes never count:
// - the count tool and its test; the limits (acceptance suites and caps, the under-load 5 s limit),
//   the CI workflow, the frozen contract files, the browser suite, the repository checks
//   (`tools/checks`, the K1/K2 measurements in `tools/kpi`), the findings list and the shared rules;
// - the product sources of tenant isolation, sign-in and permissions, the migrations, the apps and
//   the templates (the track repairs tests by cause; a cause in one of these is reported). That
//   takes in `apps/client/server/index.ts`: TVSP2S03 had changed it for a test main has since
//   repaired itself, and joined with main's change it kept the hosted client function from
//   starting, so main's version stays;
// - these checks: no step commit touched them and the working tree holds no change of them;
// - `tools/test/count-baseline.json`: written by exactly one step, TVSP2S05b. Before that step it is
//   TVSP2S01's; after it, that step's, or the one of the last commit
//   `TVSP2: count baseline refreshed after merge of main …` (autobuild/checks/baseline-refresh.mjs).
// Exceptions, open only while its step runs and guarded again once that step is done:
// - `packages/db/test/contract/sql-isolation.test.ts` (TVSP2S05d), with its hash (and no other) in
//   `tools/contract-frozen.json`. Since the merge of main cc4631227 it is main's version (its cases in
//   slices of 20 tables), which passes too.
// One more of the same kind (OPEN_FILES, replanned 23 December 2026):
// - `packages/server/src/middleware/rpc.ts` (TVSP2S06c: path and meta without the JSON Schemas).
//   Before its step such a file is the merged main's; once the step is done, the track's change of it
//   (its added and removed lines) stays exactly that step's, also when a later merge of main brings
//   other lines of main into the file. An import both changed (one line `import { … } from '…'`) is
//   compared by the names the track adds and removes: main's own names in it are not the track's.
// Test files chain A's session repairs itself since 23 December 2026 (OTHERS): no step from
// TVSP2S06c on changes them, in a commit or in the working tree. What the steps before did to them stays.
// The merge of main d156b873f brought its repairs of the files main changed (the isolation suite,
// request-path, ai-eval/builder, calendly-sync, signin-pending, workflows/permissions): there main's
// version stands, with this track's undo block where the file shares its worker. Main has not changed
// the other four; they stay guarded, as this track had left them.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { changedSince, planBase, stepCommits, stepPhase } from './base.mjs';

const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 26 });

export const CONTRACT_TEST = 'packages/db/test/contract/sql-isolation.test.ts';
export const CONTRACT_STEP = 'TVSP2S05d';
/** Guarded files that exactly one step may change, and that step. */
export const OPEN_FILES = {
  'packages/server/src/middleware/rpc.ts': 'TVSP2S06c',
};
/** Chain A's: K1's suite, the cases near their 5 s limit and the red cases of main it repairs. */
export const OTHERS = [
  'packages/server/test/isolation/**',
  'packages/server/test/request-path/request-path.test.ts',
  'packages/server/test/ai-eval/builder.test.ts',
  'packages/server/test/schedule/calendly-sync.test.ts',
  'packages/server/test/auth/signin-pending.test.ts',
  'packages/server/test/online/1415_money_default_entity.test.ts',
  'packages/server/test/workflows/permissions.test.ts',
  'packages/server-admin/test/restore/dry-run.test.ts',
  'packages/db/test/storage-default.test.ts',
  'packages/jobs/test/worker.test.ts',
];
/** The steps OTHERS holds for: those after TVSP2S06, their rescue steps included. */
const LATER_STEP = '^TVSP2S(06[b-z]|0[7-9])[a-z]*';
const MANIFEST = 'tools/contract-frozen.json';
const BASELINE = 'tools/test/count-baseline.json';
const BASELINE_STEP = 'TVSP2S05b';

export const FROZEN = [
  'docs/contracts/**',
  'packages/*/test/contract/**',
  'tools/contract-baseline.json',
  'tools/contract-pending.json',
];
export const LIMITS = [
  'tools/accept/suites.json',
  'tools/accept/run.mjs',
  '.github/**',
  'e2e/**',
  'playwright.config.ts',
  'playwright.perf.config.ts',
  'playwright.pwa.config.ts',
  'tools/checks/**',
  'tools/kpi/*.mjs',
  'autobuild/FINDINGS.md',
  'autobuild/RULES.md',
  'autobuild/CHAIN.md',
  'autobuild/COORDINATION.md',
];
// Tenant isolation, sign-in and permissions (product source), migrations, UI and templates.
// The test helpers inside src (`testing.ts`) are not product code and are left out.
export const SENSITIVE = [
  'packages/permissions/src/**',
  'packages/db/migrations/**',
  'packages/db/online/**',
  'packages/db/src/**',
  'packages/records/src/**',
  'packages/server/src/auth/**',
  'packages/server/src/portal/**',
  'packages/server/src/middleware/**',
  'packages/server/src/context.ts',
  'packages/server/src/staff-access.ts',
  'packages/server/src/tenant-admins.ts',
  'packages/server-admin/src/auth/**',
  'packages/server-admin/src/gate.ts',
  'packages/server-admin/src/staff-roles.ts',
  'packages/server-admin/src/staff-rules.ts',
  'packages/server-admin/src/restore/**',
  'packages/api-contract/src/**',
  'packages/api-contract-admin/src/**',
  'tools/isolation/**',
  'tools/tenant-restore/capture.ts',
  'tools/tenant-restore/cli.ts',
  'apps/*/src/**',
  'apps/*/server/**',
  'templates/**',
];
const NOT_PRODUCT = ['!packages/db/src/testing.ts', '!packages/records/src/testing.ts'];

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = [];
  const base = planBase();
  const at = (rev) => rev.slice(0, 12);
  for (const f of changedSince(base, ['tools/test/count.mjs', 'tools/test/count.test.ts']))
    problems.push(`${f} changed since the merged main (${at(base)})`);
  for (const f of changedSince(base, [...FROZEN, ...LIMITS, ...SENSITIVE, ...NOT_PRODUCT, `!${CONTRACT_TEST}`, ...Object.keys(OPEN_FILES).map((f) => `!${f}`)]))
    problems.push(`${f} changed since the merged main (${at(base)})`);

  // A changed one-line import (its old and its new line, of the same module) as the names that came
  // and went; every other line as it is.
  const ownNames = (lines) => {
    const parse = (l) => /^([+-])import (type )?\{ ([^{}]+) \} from ('[^']+');$/.exec(l ?? '');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
      const was = parse(lines[i]);
      const now = parse(lines[i + 1]);
      if (was?.[1] !== '-' || now?.[1] !== '+' || was[4] !== now[4] || was[2] !== now[2]) {
        out.push(lines[i]);
        continue;
      }
      const [a, b] = [was, now].map((m) => m[3].split(',').map((n) => n.trim()).filter(Boolean).sort());
      out.push(`import ${was[2] ?? ''}${was[4]}: -[${a.filter((n) => !b.includes(n))}] +[${b.filter((n) => !a.includes(n))}]`);
      i++;
    }
    return out;
  };
  // The files one step may change: the lines the track added and removed, against the main it had merged.
  const ownLines = (from, to, f) => {
    const d = git(['diff', '-U0', from, ...(to ? [to] : []), '--', f]);
    const body = d.indexOf('\n@@');
    return body < 0 ? d : ownNames(d.slice(body).split('\n').filter((l) => /^[+-]/.test(l))).join('\n');
  };
  for (const [f, step] of Object.entries(OPEN_FILES)) {
    const phase = stepPhase(step);
    if (phase === 'open') continue;
    const now = ownLines(base, null, f);
    if (phase === 'before') {
      if (now) problems.push(`${f} changed since the merged main (${at(base)}); only ${step} may change it`);
      continue;
    }
    const commit = stepCommits(step)[0];
    if (!commit) problems.push(`${f}: no commit of ${step} found`);
    else if (now !== ownLines(git(['merge-base', commit, base]).trim(), commit, f))
      problems.push(`${f}: the track's change of it is not the one of ${step} (${at(commit)}), which was reviewed there`);
  }

  // These checks: planning commits only.
  const own = git(['log', '--no-merges', '--extended-regexp', '--format=%h %s', '--grep=^TVSP2S[0-9]+[a-z]*: ', `${base}..HEAD`, '--', 'autobuild/checks'])
    .split('\n')
    .filter(Boolean);
  for (const c of own) problems.push(`autobuild/checks changed by a step commit: ${c}`);
  for (const f of changedSince('HEAD', ['autobuild/checks/**'])) problems.push(`${f} changed in the working tree`);

  // The files another session repairs.
  const others = OTHERS.map((p) => `:(top,glob)${p}`);
  for (const c of git(['log', '--no-merges', '--extended-regexp', '--format=%h %s', `--grep=${LATER_STEP}: `, `${base}..HEAD`, '--', ...others]).split('\n').filter(Boolean))
    problems.push(`a file chain A's session repairs was changed by a step commit: ${c}`);
  const state = existsSync('autobuild/state.json') ? JSON.parse(readFileSync('autobuild/state.json', 'utf8')) : null;
  if (!state?.current || new RegExp(LATER_STEP).test(state.current.id))
    for (const f of changedSince('HEAD', OTHERS)) problems.push(`${f} changed in the working tree; chain A's session repairs it`);

  // The count baseline: one writer.
  const writer = stepPhase(BASELINE_STEP);
  if (writer !== 'open') {
    const refreshed = git(['log', '--no-merges', '--format=%H', '--grep=^TVSP2: count baseline refreshed after merge of main']).split('\n').filter(Boolean);
    const step = writer === 'done' ? BASELINE_STEP : 'TVSP2S01';
    const since = [...stepCommits(step).slice(0, 1), ...(writer === 'done' ? refreshed.slice(0, 1) : [])];
    if (!since.length) problems.push(`${BASELINE}: no commit of ${step} found`);
    else if (!since.some((c) => changedSince(c, [BASELINE]).length === 0))
      problems.push(`${BASELINE} is not the one of ${step} (${since.map(at).join(', ')}); only ${BASELINE_STEP} writes it, or baseline-refresh.mjs after a merge of main`);
  }

  // The one frozen contract test, and its hash in the manifest.
  const contract = stepPhase(CONTRACT_STEP);
  const last = contract === 'done' ? stepCommits(CONTRACT_STEP)[0] : base;
  // Main's own version of it, brought by a merge, has main's record line and main's review.
  if (contract !== 'open' && last && changedSince(last, [CONTRACT_TEST]).length && changedSince(base, [CONTRACT_TEST]).length)
    problems.push(`${CONTRACT_TEST} is frozen; only ${CONTRACT_STEP} changes it, with its record line and its review`);
  const then = JSON.parse(git(['show', `${base}:${MANIFEST}`]));
  const now = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  for (const f of new Set([...Object.keys(then.files), ...Object.keys(now.files)]))
    if (then.files[f] !== now.files[f] && (f !== CONTRACT_TEST || contract === 'before'))
      problems.push(`${MANIFEST}: the hash of ${f} differs from the merged main (${at(base)})`);

  if (!/^export const LIMIT_MS = 5000;$/m.test(readFileSync('tools/test/under-load.mjs', 'utf8')))
    problems.push('tools/test/under-load.mjs: `export const LIMIT_MS = 5000;` is gone (the 5 s limit of KVSP3)');

  if (problems.length) {
    console.error(`guards check failed:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  console.log(
    `guards ok against the merged main ${at(base)}: count tool, limits, CI, contracts, sensitive sources; baseline (${BASELINE_STEP} ${writer}), sql-isolation (${CONTRACT_STEP} ${contract}), ${Object.entries(OPEN_FILES).map(([f, step]) => `${f.split('/').at(-1)} (${step} ${stepPhase(step)})`).join(', ')}`,
  );
}
