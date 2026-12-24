# TVSP2S07 · What is left, by cause, towards two whole verify runs on a clean database of at most 850 s

## Outcome

Two whole `pnpm verify` runs in a row, each started on a clean test database, the first cold
(`TURBO_FORCE=true`) and the second warm, end in **at most 850 s** on this 4-CPU container (KPI KVSP1's target;
QVSP2.3 and QVSP2.5 of `autobuild/SPEC.md`), never by doing less. The steps before repaired main's red tests,
the test databases, the layout, the known flaky tests and KINB9; this step takes the slowest files that are left
(TVSP2S05b's `Slowest files:` as TVSP2S06's last run shows them), largest first. The suite grew by two thirds
since the target was set: when 850 s cannot be reached by cause, the reading says so and the target stays.
TVSP2S06 came to 860 s cold (a second cold run 891 s: the noise is larger than the 10 s missing) with 28.6 % of
the CPU idle on three workers; four gained 20 s and were refused. What is left is mostly the tests' own time
(its report, `CPU after:`, `Levers`). If the target is already met, take the final pair and report `Repaired:
none: verify at <s> s (cold) and <s> s (warm) before any change`.

**Runs, bounded across attempts.** Each whole run is one background script into `.tmp/tvsp2/s07-verify-<n>.log`:
`node autobuild/checks/clean-db.mjs >> <log> 2>&1`, then `node autobuild/checks/tree-id.mjs >> <log>` (the
`tree: <hash>` of the code it runs on), the tenants and `pg_database_size('erp_test')`, then `pnpm verify >>
<log> 2>&1` (with `TURBO_FORCE=true` for a cold run); nothing else running; blocking waits of at most 4.5
minutes, or one read at the end. At most **6 such logs in all**, counted by the gate over every
`.tmp/tvsp2/s07-verify-*.log` across attempts: a retry continues the numbering and never deletes a log (your
earlier report may be gone; the logs are not). Each log is cited by one line, in run order: `Verify run <n>: <s>
s | log .tmp/tvsp2/s07-verify-<n>.log | tenants <t> | db <mb> MB | cold|warm` (`<s>` as the log's `verify: ok in
<s> s` says; no limit stops a run, and one of 1,000 s or more is a true reading), or, for a run in which a phase
or a test failed, `Full run <n>, failed: <why> | log .tmp/tvsp2/s07-verify-<n>.log`. Every run except the final
pair follows a changed tree (a new repair or layout change since the run before), or is the one rerun of a
failed run, or completes a cold and warm pair meant as final that a later repair replaced (both stay cited; only the
last pair gives the verdict). The last two lines are the final pair, cold then warm (or warm then cold), both on the final tree.

**For the second attempt (24 December 2026).** The first attempt finished the work and stopped on this check alone: it
refused runs 3 and 4, the replaced pair. The check is corrected. The repairs, the logs and the report are in the working
tree. The bound is used up: take no whole run, repair nothing more, change no code. Read your earlier report, run `node
autobuild/checks/s07-report.mjs`, guards, loosening, scripts and layout-frozen, bring the report up to date (line 1, the
part on the decision; the missed target, the noise of the runs and the split reading over 960 s stay said as plainly as
they are now) and end.

**Repairs.** Read the phase lines and `node tools/test/count.mjs --slowest 30 .tmp/verify`, then repair in
batches as TVSP2S05 did (its brief, `autobuild/steps/TVSP2S05.md`, sections "The loop", "Allowed repairs", the
hook rule and "Never", hold here unchanged, with per-file reports named `.tmp/tvsp2/s07-file-<name>-…json`): the
next slowest files by cause, each proven alone (time before and after, its tests against the baseline). Moving a
case's work into a hook to get under the case limit is not a repair; a `vi.waitFor`/`expect.poll` deadline is at
most what it replaces and listed as `deadline <N> ms <= <M> ms` on its `Repaired:` line. Builder rule 14 of
`autobuild/RULES.md`: vitest's installed helpers (`vi.waitFor`, `expect.poll`, fake timers) before any helper of
your own.

**The layout as TVSP2S06 left it.** `node` shares a worker's modules, `node-fresh` shares the worker but every
file starts and ends with fresh modules (`vi.hoisted(() => vi.resetModules())` at the top, then
`vi.resetModules()` and `closeConnections` in a last hook), `node-isolated` has a process per file, `node-alone`
runs `sql-isolation` and `tenant-drain` last. A new or changed file is shared by default and undoes what it
changes with the block at its top: keep that block, and copy it from a neighbour with the same reason when your
repair adds a stub, a spy or a seam. Where the cost is the isolation of files, you may change in
`vitest.config.ts` only the isolation lists, the detector with its undo lists and `ALONE_FILES` (above
`SlowFirstSequencer`), each with a case in `tools/test/vitest-projects.test.ts` and the shuffled proof of
TVSP2S06's lever 1; never `workersFor`, the pool, the sequencer, the lanes or the global setup
(`autobuild/checks/layout-frozen.mjs` holds them to TVSP2S06's version). At most **10 repaired files**.

**Not yours, however slow** (chain A's session repairs them and splits GitHub's test phase over about three
machines; both come with a later merge of main; `guards.mjs` refuses a change): everything in
`packages/server/test/isolation/` (main's `hosting.test.ts` too), `request-path/request-path.test.ts` (the 402
and the superuser case), `ai-eval/builder.test.ts`, `schedule/calendly-sync.test.ts`,
`auth/signin-pending.test.ts`, `online/1415_money_default_entity.test.ts` and `workflows/permissions.test.ts` of
`packages/server/test`; `packages/db/test/storage-default.test.ts`, `packages/jobs/test/worker.test.ts`,
`packages/server-admin/test/restore/dry-run.test.ts`. Take the next file of the list instead; when one of them
fails a run at its limit, say so on the run's line and name it under `For the chain session:`.

**One failure without a cause:** `packages/server/test/email/events.test.ts` "a wrong secret, no signature, …"
failed once in TVSP2S06 and never again. When it, or any other case, fails in a run of yours, keep the whole
output (the message, the project, the files before it in the worker) before you rerun, and repair it by cause;
it counts among the 10 files. When it never fails, one line says so (`events.test.ts: …`).

**Stop at the target or at the bound, not before:** the report says `Target: met, <s> s cold and <s> s warm` or
`Target: missed, <s> s cold and <s> s warm; left: …` (what is left, by cause and seconds; with the words `over
the 1,000 s limit` when a run of the pair took 1,000 s or more). A missed target is reported, not hidden, and
does not block the step (`autobuild/PLANNING.md`, section 11); the gate refuses a missed target while the bound
(6 runs or 10 repaired files) is not used up. Run `node autobuild/checks/clean-db.mjs` last.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). A cause found in
a guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- `autobuild/steps/TVSP2S05.md` (the sections named above)
- `autobuild/reports/TVSP2S05b.md` (`Causes:`, `Limits:`, `Slowest files:`), `TVSP2S05.md` (`Not
  repaired`), `TVSP2S06.md` (levers, `Run` lines, `test:split:`, `What sharing brought to light`), `TVSP2S06.review.md`
  (`Findings`), `TVSP2S06c.md` (`Import`), `TVSP2S06d.md` (`Harness`); then only the files you repair

## Owns

- what TVSP2S05 owned (test files and helpers, `packages/*/src/testing.ts`, non-sensitive product
  source only behaviour-identical and listed), without the files named under "Not yours"
- in `vitest.config.ts` only the isolation lists, the detector with its undo lists and `ALONE_FILES`;
  `tools/test/vitest-projects.test.ts` (new cases only)
- `docs/DECISIONS.md`: `- TVSP2S07: …` lines at the end (one per repaired file and per layout change)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: sensitive product sources, the
verify runner, `tools/db/*.mjs`, the harness, the count tool and its baseline, `package.json`,
`.env.test*`, frozen contract files, `tools/accept/`, `tools/checks/`, `.github/`, `autobuild/checks/`, the files under "Not yours". Main has changed `vitest.config.ts`, `tools/db/global-setup.mjs`, `tools/db/lib.mjs`,
`packages/db/src/testing.ts` and `tools/test/vitest-projects.test.ts` since: small edits there keep the closing
merge readable; do not merge.

## Interfaces

- Consumes: `.tmp/verify/` and the phase lines, `count.mjs`, `under-load.mjs`, the layout of TVSP2S06.
- Provides: a tree on which `pnpm verify` ends at most 850 s (or the numbers of what is left);
  TVSP2S08 runs it three times.

## Done when

- `node autobuild/checks/s07-report.mjs` passes: every `.tmp/tvsp2/s07-verify-*.log` (at most 6)
  cited by one line in the forms above, each with its `clean-db` and `tree:` lines before the run,
  each `Verify run` within 1 s of its log; earlier runs each on a changed tree or
  the one rerun of a failed run (or a replaced pair, see above); the final pair one cold (typecheck 10 s or more) and one warm, on
  the final tree; `Target: met …` or `Target: missed …` with the bound used up; 1 to 10
  `Repaired:` lines in TVSP2S05's form (or `Repaired: none: …`), each file changed by this step;
  `test:split: <s> s`; `test:legacy: <s> s`; `events.test.ts: …`; `Changed product files:`; `Changed sensitive files:`;
  `For the chain session:`.
- The gate then runs guards, loosening, scripts, `layout-frozen.mjs`, typecheck, lint, check, every
  test file in three shards (1,000 s each) with the count compare, the split suite in three shards
  (960 s each), test:legacy in two (250 s each), K1/K2 and clean-db; the whole split and legacy
  readings (`test:split:`, `test:legacy:` against 960 s and 250 s) are yours, taken once at the end.
  When split is over 960 s, its slowest files count among the 10 you repair.
- `docs/DECISIONS.md` ends with your `- TVSP2S07:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer): TVSP2S05's review focus for every changed file (the isolation and
permission suites named there first), and for each file moved to a shared project that it undoes
what it changes. Fix correctness only (a wrong project, leaking shared state, a leftover process, an
unlisted change); a performance doubt goes into your review report as a finding. A review fix needs
no new whole-verify run: the report's runs stay tied to the build's tree. Run each changed test file
alone with `count.mjs --compare` on its report. Do not run pnpm verify, the shards, test:split, the
selftest or the harness; the gate runs them after you. Run `node autobuild/checks/clean-db.mjs` last.

## Out of scope

- The files and cases under "Not yours", K1's time and GitHub's test phase (chain A's session)
- Workers, pool, sequencer, the global setup and the verify lanes (TVSP2S06); the acceptance runs
  and documents (TVSP2S08, TVSP2S09).
