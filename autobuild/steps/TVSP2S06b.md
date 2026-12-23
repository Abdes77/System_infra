# TVSP2S06b · K1 (`pnpm kpi:k1`) inside its 240 s: take over the measured speed work, decide the fourth worker, two isolation cases that fail by clock or load

## Outcome

`pnpm kpi:k1` runs the tenant isolation suite (`packages/server/test/isolation`, 2,510 cases) for every
track. It takes 182 to 364 s on the containers against the 240 s of its suite in
`tools/accept/suites.json`, which is never raised. After this step it is faster by cause, with the same
cases, and names a leak as well as before.

**1. Before any change** take the self-test twice, in the background, each into
`.tmp/tvsp2/s06b-self-before-<n>.log`: `node tools/kpi/k1-selftest.mjs > <log> 2>&1` (five runs of the
suite, about 15 minutes), and one `pnpm accept:run --only kpi:k1 --strict` for its seconds.

**2. Take over the branch** `claude/final-build-k1-speed` (five commits; their code applies cleanly):
`git diff 869ea4c4d81716812603a96ee5150bb897d3442c 986175e7a7e4d50b9377eeb07e48d025d2aebf42 -- packages | git apply`
(fetch the branch from origin if the commits are missing). It changes `registry.ts`, `tables.test.ts`,
`tenant-restore.test.ts` and `world.ts` of the suite and `packages/server/test/offline/support.ts`:
B's fingerprint is planned once per connection, seeding shares a connection while the calls under
attack keep their own, path and meta are read without JSON Schemas, and the world's logo is set before
the first request (repairs the case "the preview parameter in production mode", which failed once: the
app keeps a resolved tenant 2 s). Read it as if you had to approve it; you own it now. Its gain is small
(241 s to 222 and 234 s). Do not build tenants A and B at the same time: it was faster, but with the
planted `policy` leak 24 files did not run and only 68 cases named it (in turn: 5 to 11 files, 626 to
1,444 cases).

**3. The fourth worker, for K1 alone.** With three workers about 30 % of the CPU is idle; one run with four
took 142 s. Against it stands `workersFor` in `vitest.config.ts` (one worker fewer than CPUs), because
four failed a 5 s and a 10 s limit in the whole verify on GitHub's 4-vCPU runner (`docs/DECISIONS.md`,
"TVSP close"). `workersFor` stays. Measure on the code of 2, under GitHub's conditions: `CI=true`,
PostgreSQL beside on the same 4 CPUs, `node autobuild/checks/clean-db.mjs` before each run, no
result cache of earlier runs, nothing else running. At least three runs each way, alternating:
`CI=true ERP_CONTRACT=1 pnpm exec vitest run packages/server/test/isolation --maxWorkers=<w>
--reporter=json --outputFile=.tmp/tvsp2/s06b-k1-<w>-<n>.json` (w = 3, 4; n = 1, 2, …).
`node autobuild/checks/s06b-report.mjs --runs` prints seconds, failures and the ten slowest cases.
- Keep it only when no run with four failed a case, no case on the default 5 s limit reached 4,000 ms
  in one (repair such a case by cause first, then measure again), and the median is at least 10 %
  lower. Then `tools/kpi/k1.mjs` passes the count to the suite's run (`spawnSuite`; a small pure
  function of the CPU count, with cases in `tools/kpi/test/k1.test.ts`; under 4 CPUs as `workersFor`). Main
  has added other lines to that file since: change only the few lines you need, so the merge stays clean.
- Else refuse it with the numbers, and look for the next cause of the suite's time in the ten slowest
  files (test code only).

**4. Two cases that fail for a known cause:**
- `schedule.test.ts` "TSCH attack 10" fails when the file runs across a half hour: the world
  (`seedSchedule` in `world.ts`) books the first free slot, and the case then expects it among the upcoming ones.
  Book one far enough ahead for the longest run, for the case and for every other user of it.
- `config-conversion.test.ts` "online steps 0400_config_object_rows and 0401_config_overrides…": 1.8 to
  2.5 s quiet, over 5 s under load. `loadSteps()` loads all ten step files, about 1.2 s, for two. TVSP2S05c
  repaired the same cause in `packages/server/test/online/0301_record_links.test.ts` (`loadSteps(dir)` on a
  directory with links to the files needed): do the same, without a second copy of that helper.
- Near the limit under load: `offline.test.ts` "T21B grants" (4.6 s) and `settings-module.test.ts`
  "TSET attack 7" (4.4 s). Report their times; repair by cause when over 3,500 ms in your runs.

**5. After the last change** take the self-test twice more (`s06b-self-after-<n>.log`) and
`pnpm accept:run --only kpi:k1 --strict` again. Each planted leak is named by no fewer cases, and no more
files fail to run, than before; if not, find the change that did it and take it back.

Allowed repairs and "Never": as in `autobuild/steps/TVSP2S05.md`. The calls under attack, their
connections, roles and tenants, and every assertion stay as they are. You may not use git to commit, stash,
switch or merge.

## Owner's rules (verbatim)

Owner's rules for this track (they override anything else): repair by cause only; never drop, skip, merge away or loosen a test or an assertion (no fewer property-test runs, no smaller loops, no raised per-test timeouts); never raise any limit (verify 1,000 s, step gates 1,000 s, acceptance caps 12,600 s / 16,200 s, test timeouts); the test-count baseline (`tools/test/count.mjs --compare`) shows no test lost; reuse TVSP's tools (count.mjs, under-load.mjs, verify-run/verify.mjs) rather than writing new ones; no new browser tests or screens; no product behaviour change, no frozen contract change unless unavoidable (then the record-line step of CHAIN.md); no CI job change beyond what the measurement justifies. Fable is paused: no step and no review on `fable`; `plan.models` without fable; reviews on `opus` at `high`. Any change to tenant isolation, sign-in or permissions sources needs an independent review (a review step by an agent that did not see the work) and K1/K2 gates. Timings and flakes outside the track go to `autobuild/FINDINGS.md`-bound notes in step reports, not repairs.

**How these rules apply in this track.** The frozen-contract files and the sensitive sources
(tenant isolation, sign-in, permissions, migrations, the apps, the K1/K2 measurements) are
guarded for builders and reviewers alike (`autobuild/checks/guards.mjs`). Open for this step alone:
`tools/kpi/k1.mjs`, for the worker count and nothing else; after it, the file is held to your version. A cause found in
any other guarded path is not repaired in this track: write it under `For the chain session:` in your
report, with its numbers. No package script but `test` and `verify` may change
(`autobuild/checks/scripts.mjs`), and `.github/` is guarded: a CI change the numbers would
justify goes under `For the chain session:` as well.

## Read

- the branch's diff; `tools/kpi/k1.mjs` (`spawnSuite`, `isolationRun`), `tools/kpi/k1-selftest.mjs`
- `docs/DECISIONS.md`: `grep -n 'TVSP close' docs/DECISIONS.md`; `git show 986175e7a -- docs/DECISIONS.md`
- `autobuild/reports/TVSP2S06.md` (`CPU after:`, levers); then only the test files you repair

## Owns

- `packages/server/test/isolation/`, `packages/server/test/isolation-inputs/`,
  `packages/server/test/offline/support.ts`, `packages/server/test/online/` (the shared step loader)
- `docs/acceptance/suites.json`, `autobuild/kpi.json` (only as the K1 commands write them)
- `tools/kpi/k1.mjs`, `tools/kpi/test/k1.test.ts`; `docs/DECISIONS.md`: `- TVSP2S06b: …` lines at the end
  (write the branch's note yourself, corrected to what you measured, and the verdict on the fourth worker)

## Do not change

The paths under `protect` for this step in `autobuild/plan.json`: `vitest.config.ts` and the rest of TVSP2S06's
layout, every other `tools/kpi/*.mjs` (the self-test too), `tools/accept/`, sensitive product sources,
frozen contracts, the count tool and its baseline, `package.json`, `.github/`, `autobuild/checks/`.

## Interfaces

- Consumes the layout of TVSP2S06. Provides a K1 that TVSP2S08 reads against 240 s in its own suite.

## Done when

- `node autobuild/checks/s06b-report.mjs` passes. Lines: `K1 run <w>-<n>: <s> s, <f> failed | <json file>` for
  every run; `Fourth worker: kept: …` or `refused: …` with the numbers; `kpi:k1: <s> s -> <s> s of 240 s`;
  `Near the limit:` (cases over 3,500 ms of 5,000, per worker count); a `Flaky: <file>: <cause> -> <repair>`
  line per case of 4; `Self-test: …` (cases and files per leak, before and after); `Changed product files:`;
  `Changed sensitive files:`; `For the chain session:`.
- The gate then runs guards, loosening, scripts, layout-frozen, typecheck, lint, check, the changed
  files and all that import them against the baseline (`step-files.mjs`), `accept:run --only kpi:k1
  --strict` (240 s), K1/K2 with their coverage, the self-test with the comparison, and "online steps 0400…"
  20 times under load.
- `docs/DECISIONS.md` ends with your `- TVSP2S06b:` lines; you ran `node autobuild/checks/clean-db.mjs` last.

Review focus (for the reviewer, who did not see the work; this is the independent review of the branch's
code too): in `world.ts` and `registry.ts`, does every case still attack through the same call, role,
connection and tenant, and does `fingerprint` still read every table and row of B at each call (a
prepared statement must not miss a table made later, a held connection must not keep a tenant setting
or a transaction)? Does `refresh` still give the same versions? Are paths and meta the ones
`contractToJson` gave? Is the verdict on the fourth worker what the runs say? Fix correctness only. Do
not repeat the timing runs, the self-test or the under-load run; the gate does. Run clean-db last.

## Out of scope

- `workersFor`, the layout and the whole verify (TVSP2S06); the feed lock, `definer-temp-types.test.ts`,
  the other flaky tests and `packages/server/src/middleware/rpc.ts` (TVSP2S06c).
