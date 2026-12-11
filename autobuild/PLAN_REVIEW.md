# Plan review of track TPERF, round 1

Three read-only critics on Opus at high (Fable agents wait for the owner, CHAIN "Fable reviews wait";
the completeness critic would have been Fable). All findings below are applied by the planning
agent unless marked otherwise in "Round 1 outcome".

## Critic A: completeness and architecture

1. MUST, KPERF3 / TPERFS04a/04b/06 (`limitMs`): the K4 target is loosened. The spec's target is "main's level (≤ 0.6 s on the same machine)" and says never loosen a target; the plan passes a reading above 600 ms whenever 42269c6 also reads above 600 ms (1.1 × base). Fix: keep the comparison verdict but add `specTargetMet: head.medianP95Ms <= 600` to `k4-vs-base.json`; TPERFS06 reports it on its own line and TPERFS07's KPI table shows "0.6 s not met on this machine" whenever false; never report the 1.1× case as target met.
2. MUST, TPERFS06: the suites covering changed code are not run again (`access-scopes`, `records:index-plan`, `test:legacy`, `test:split`, `records:slow` with `ERP_SLOW_TESTS=1`, `test:org-closure`). Add them to the `--only` list and to the gate's recorded-pass-after-newest-code-commit list.
3. MUST, TPERFS03 and TPERFS06: an open high security finding can reach "finished". TPERFS03's brief: an unrepaired high finding means `STATUS: BLOCKED`. Add a TPERFS06 check that the `Findings:` lines of `autobuild/reports/TPERFS03.md` and of the TPERFS03/TPERFS04b `.review.md` files contain no open `high`.
4. SHOULD, TPERFS03 checks: the reviewer's own fixes are only partly re-proven. Copy from TPERFS02b: `pnpm test:legacy`, `pnpm test:contract packages/records/test/contract packages/permissions/test/contract`, `index-plan-choice.test.ts`, `index-plan-statements.test.ts`, plain `K3_STEP=TPERFS03 pnpm kpi:k3 --gate` with `k3-ready` before and after.
5. SHOULD, TPERFS04b protect and checks: protect `packages/records/test/scope-index`, `org-unit-field`, `via`, `index-plan*.test.ts`, `packages/permissions/test/harden-scopes.test.ts`, TPERFS01's four round-trip test files; add TPERFS02b's checks (scope-index count, `test:legacy`, `kpi:k3 --scoped --gate`, `kpi:k3 --gate`) at least whenever `Changed sensitive files:` names `packages/records`.
6. SHOULD, TPERFS05 guard: libpq variables. `psql()` follows `PGHOST`, `PGHOSTADDR`, `PGPORT`, `PGSERVICE`, `PGSERVICEFILE`. Guard refuses when `PGHOST`/`PGHOSTADDR` is not a local host or socket path, or `PGSERVICE`/`PGSERVICEFILE` is set. Run the guard on the environment as at start, before `localDbEnv` values are injected. Add these cases to test e.
7. SHOULD, TPERFS05 item 2: `deleteTenant` purges only the tenant's own database. State the order: `tenant_fn.purge_tenant` in every database of `tenantDatabases(target)` first, then `deleteTenant` (or its platform part).
8. SHOULD, TPERFS05 item 4 (`global-setup.mjs`): deletion can hit a running suite. Automatic delete in the setup uses a long cutoff (created > 2 h ago and closed > 60 min ago); 5 minutes only for explicit `--all`. Test it.
9. SHOULD, TPERFS05 refusal check: it runs after `--all` emptied the backlog, so it proves nothing. Inside the check, first make an old closed tenant, then assert it still exists after the refused run.
10. SHOULD, TPERFS02b rule 4: parameters bound twice at 10,000 ids (`ACCESS_PARAMS_MAX` 20,000, PostgreSQL limit 65,535). Require the index part to reuse the read condition's parameter positions or one array parameter; agreement test at the largest condition `ACCESS_PARAMS_MAX` allows.
11. SHOULD, TPERFS02a item 5 / KPERF2: `policyBuildMs` not judged. Judge `listP95Ms + policyBuildMs ≤ 300`, or give `policyBuildMs` its own stated bound; record which in DECISIONS.
12. SHOULD, TPERFS02a item 1: the unit index is filled by hand-written SQL. Use the product's fill (`packages/records/src/index-fill.ts`), or add a harness test comparing a sample of harness entries with `maintainIndex`'s in both layouts.
13. SHOULD, TPERFS01 `body-members.test.ts`: `update` bodies go through `objectBodySchema`, a first-match union of non-strict objects. Assert `draftOpSchema.parse({ op: 'update', id, body })` and `newObjectSchema.parse(...)` return the body unchanged, for a full body of every kind.
14. SHOULD, TPERFS01 / QPERF.5: `resolvedFieldSchema` extends `fieldBodySchema`, so `config.resolve` starts sending `unique`, `onDelete`, `autoNumber`. Name it in the report and the `- TPERFS01:` DECISIONS line as intended, or `.omit` them and assert it.
15. SHOULD, migration numbers 0260–0299 lie in part 2's range (CHAIN rule 1). The step writes a DECISIONS line naming rule 1, the number and why, and checks `origin/main` and running track branches (after `git fetch`) for the number first.

## Critic B: step design

1. MUST, TPERFS04b/06: the K4 p95 gate fails by chance (main's own S083 runs read 391, 376, 620, 347, 325, 1402 ms). Gate uses `--rounds 3` though KPERF3 defines the median of 5. Use 5, or better drop the gate's re-measurement and check that `autobuild/reports/TPERFS04b-k4.json` was written after the newest code commit; TPERFS06 re-measures. Say in both briefs: when a series flips on noise, run one more series and report both, never "repair".
2. MUST, TPERFS05 test c fails on the product's own deletion path: `jobs.due` and `jobs.failures` in `erp_test` carry `tenant_id` and neither `purge_tenant` nor `deleteTenant` removes them. Define c as "schemas `platform` and `auth`", and either leave `jobs.*` to `pruneTestPointers` or explicitly allow deleting `jobs.due`/`jobs.failures` rows by `tenant_id`.
3. MUST, TPERFS05 command: where URLs come from is unspecified. Run the guard on the environment as received; then fill only unset variables from `localDbEnv(ERP_TEST_ENV==='split' ? 'split' : 'test')`; then run the guard again on the final URLs.
4. SHOULD, TPERFS05 backlog drain: measure ms per tenant, run `--all` in the background with waits, check `timeout_s` 7200.
5. SHOULD, order and verify time: move TPERFS05 to the front of `plan.steps`; set `verify_timeout_s` to 1000 (as TK3 did).
6. SHOULD, TPERFS02b protect: add `packages/server/test/request-path/access-attributes.test.ts`, `packages/records/test/index-plan-statements.test.ts`, `index-plan-choice.test.ts`, and the `via-*` tests (`via-compile`, `via-layouts`, `via-refusal-order`, `via-same-table`, `via-write`); keep `via-bound-plan.test.ts` owned under rule 7. Same in TPERFS03.
7. SHOULD, TPERFS03 and TPERFS04b can weaken TPERFS02b's tests: TPERFS03's new tests go in `packages/records/test/scope-index-review/`; protect `scope-index` for TPERFS03 and TPERFS04b; add the JSON count check (≥ 16, none skipped) to both.
8. SHOULD, TPERFS03/04b: legacy layout and frozen contracts unchecked after repairs (covered by A4/A5; also add `test:legacy` to TPERFS06, A2).
9. SHOULD, TPERFS07 checks contradict "depends on no step": make each requirement (HOWTO section, ARCHITECTURE names, FABLE_OWED `| TPERF | TPERFS03 |` row) conditional on that step's status in `autobuild/state.json`, or state the exact "not built" wording; drop the FABLE row when TPERFS03 is not done.
10. SHOULD, TPERFS07: `tools/checks/report.mjs` reads the first K1–K8/suite row; its verdict must equal `autobuild/kpi.json` and `docs/acceptance/suites.json`. Say that the verdict cell of those first rows is updated in place when TPERFS06 changed a reading.
11. SHOULD, TPERFS02a/02b `--explain`: give the exact command, and specify `--explain` writes plans only, no timed runs.
12. SHOULD, TPERFS05 automatic delete: long cutoff (same as A8), add to test d.
13. SHOULD, TPERFS04b reading pointer: `createAttributeCache` is in `packages/permissions/src/server/org.ts` (`loader.ts` only instantiates it); `createRoleCache` is in `packages/permissions/src/server/index.ts`.

## Critic C: model, effort and cost

1. MUST, TPERFS04b: the K4 series runs up to four times per attempt. One 5-round series per code state: check the shape of `autobuild/reports/TPERFS04b-k4.json` and run the 5-round series into it only when a file under `packages`/`apps` is newer (`find packages apps -type f -newer autobuild/reports/TPERFS04b-k4.json | grep -q . && K4_STEP=TPERFS04b node tools/kpi/k4-compare.mjs --base 42269c6 --rounds 5 --head-harness --gate --out autobuild/reports/TPERFS04b-k4.json`). Drop the 3-round `.tmp` series. Reviewer measures again only if it changed product code.
2. MUST, TPERFS06: an independent permissions review can be lost silently (ab.mjs keeps a step "as built, not reviewed" after three failed review tries). Add a check on `autobuild/state.json`: TPERFS03 `review === 'applied'` and `autobuild/reports/TPERFS03.review.md` exists; TPERFS04b likewise whenever its `Changed sensitive files:` line is not `none`.
3. SHOULD, TPERFS04b: add a "For the reviewer" section with numbered items (cache key holds tenant, user, configuration version, role ids and attributes hash; cache bounded; a role/unit/group change visible within 30 s; no entry shared across tenants; the statement-count test holds; K1/K2 case counts did not shrink); require `Item n:` lines in `TPERFS04b.review.md`; the C2 check looks for them.
4. SHOULD, TPERFS02b/03/04b/05: move cheap file/report/DECISIONS/frozen checks to the front of each `checks` array.
5. SHOULD, TPERFS03 and TPERFS05: guard heavy checks so they don't rerun after a review that changed nothing: `git diff --quiet HEAD -- packages tools apps && test -z "$(git ls-files --others --exclude-standard -- packages tools apps)" || <heavy check>`.
6. SHOULD, TPERFS02a: drop the gate's re-run of `kpi:k3 --scoped`; check 3 reads the builder's `docs/acceptance/k3-scoped.json` (written after the newest file under `tools/perf` and `tools/kpi`).
7. SHOULD, order: TPERFS05 before TPERFS04a (same as B5); TPERFS06 accepts TPERFS04b's 5-round "at level" series when written after the newest code commit, else measures again.
8. SHOULD, TPERFS04a: build the cause rule into `k4-compare.mjs` (`--cause` mode) with unit tests; a gate check recomputes cause and medians from `TPERFS04a-k4.json` (+ `-more`) and compares with `TPERFS04a-cause.json`. Optionally split tool building (sonnet high) from the cause step.
9. SHOULD, TPERFS01/02b: verify near its limit. Time budget per new test file (≤ 30 s added to `pnpm test`, measured and reported); size the rows-read test's data set to it.
10. SHOULD, TPERFS07: check `| TPERF | TPERFS04b (review) |` and `| TPERF | TPERFS03 (review) |` rows whenever that report's `^Changed sensitive files:` line is not `none`.
11. SHOULD, TPERFS05: `prune --all` in the background with waits; record ms per tenant before the gate.
12. SHOULD, TPERFS04b: if `git diff --quiet HEAD -- packages/records/src` fails, also run `pnpm kpi:k3 --scoped --gate` and `pnpm test:legacy`.

## Round 1 outcome

Applied by the planning agent on 11 December 2026 (plan, briefs and the `- TPERF plan:` lines of
`docs/DECISIONS.md`). Every new or changed check one-liner was run with `sh` (dash) on sample files
in a scratch repository, passing and failing cases each; the refusal check ran against a scratch
PostgreSQL database. `node autobuild/ab.mjs validate`: valid, no errors.

- A1: applied. `k4-compare.mjs` writes `specTargetMet` (`head.medianP95Ms <= 600`) beside the
  verdict (TPERFS04a brief); KPERF3's target is the 600 ms median, the 1.1 times comparison is
  reported beside it, never as met. The checks of TPERFS04a, TPERFS04b and TPERFS06 verify
  `specTargetMet`; TPERFS06's `K4 p95:` line must say `0.6 s met` or `0.6 s not met on this
  machine` as the file gives (checked); TPERFS07's TPERF section must say `0.6 s not met on this
  machine` whenever TPERFS06 does (checked). The gates still need `at level` (a regression gate).
- A2: applied. TPERFS06's `--only` list and its recorded-pass check name `access-scopes`,
  `records:index-plan`, `test:legacy`, `test:split`, `records:slow` (its command sets
  `ERP_SLOW_TESTS=1`) and `test:org-closure`.
- A3: applied. TPERFS03: an unrepaired high finding means `STATUS: BLOCKED`; the `Findings:` line
  uses tags `[high fixed]`, `[high open]`, … or `Findings: none`, and TPERFS03's own check refuses
  `[high open]` and untagged lines. TPERFS06's new review check reads the `Findings:` lines of
  `TPERFS03.md`, `TPERFS03.review.md` and `TPERFS04b.review.md` (the reviewers are told the format
  in the briefs) and fails on `[high open]`.
- A4: applied. TPERFS03 checks: the scope-index count (at least 16, none skipped),
  `index-plan-choice.test.ts`, `index-plan-statements.test.ts`, `access-attributes.test.ts`,
  `pnpm test:legacy`, `pnpm test:contract` (records, permissions), and `k3-ready` before and after
  `K3_STEP=TPERFS03 pnpm kpi:k3 --gate`; Done when says the same.
- A5: applied, with one correction. Protecting the files TPERFS01 and TPERFS02b create would be
  wrong against the code: TPERFS04b does not depend on those steps, and a protected path that does
  not exist makes `git add` in `pathsHash` of `autobuild/ab.mjs` fail, so the guard hashes an empty
  tree and the whole protection is silently off. So TPERFS04b protects only paths that always
  exist (`harden-scopes.test.ts`, `org-unit-field`, `via`, the three `index-plan*.test.ts`), and a
  check with `git diff`/`git ls-files` fails when `scope-index`, `scope-index-review` or the four
  round-trip tests changed. TPERFS02b's checks were added as: the scope-index count always (only
  where the folder exists), `test:legacy`, `kpi:k3 --scoped --gate` and `k3-ready`/`kpi:k3 --gate`
  whenever `packages/records/src` changed since the last commit (one version with C12, judged by
  git rather than by the report line).
- A6: applied. TPERFS05 guard: `PGHOST`/`PGHOSTADDR` only local hosts or a socket path,
  `PGSERVICE`/`PGSERVICEFILE` unset; it runs on the environment as received, before local values
  are filled in; test e has the cases; the gate's refusal check also runs with
  `PGHOST=db.example.invalid`.
- A7: applied. TPERFS05 item 2 states the order: `purge_tenant` in every database of
  `tenantDatabases()` first, then `deleteTenant` (which purges only the tenant's own database).
  `tenantDatabases` takes no argument in `packages/db/src/testing.ts`: it reads the URLs of the
  environment, hence B3.
- A8: applied. The setup deletes only tenants created more than 2 hours and closed more than 60
  minutes ago; 5 minutes only for `--all`; test d covers both cutoffs.
- A9: applied. The refusal check first inserts a closed tenant two hours old into `erp_test`, runs
  the refused command twice (hosted URL, hosted `PGHOST`) and asserts the tenant is still there.
- A10: applied, second option: the index part binds the unit ids once, as one array parameter;
  an agreement test reads under the largest scope `ACCESS_PARAMS_MAX` (20,000,
  `packages/records/src/store/condition.ts`) allows (TPERFS02b rule 4; TPERFS03 item 7).
- A11: applied, first option: a size is judged on `listP95Ms + policyBuildMs <= 300` (the
  harness's `pass`, the checks of TPERFS02a, TPERFS02b and TPERFS06, which also verify that `pass`
  agrees with the sizes); recorded in the `- TPERF plan:` line and asked of TPERFS02a's DECISIONS
  line.
- A12: applied, second option: `fillRecordIndex` commits per 1,000 records and waits 60 s per
  state row (hours over 2,000,000 records, audit rows in the K3 tenant), so the harness keeps its
  set-based fill and a harness test compares it with `maintainIndex`'s entries in both layouts
  (`setRecordStorage`, as `packages/records/test/layouts.test.ts`).
- A13: applied. `body-members.test.ts` asserts `draftOpSchema.parse({ op: 'update', id, body })`
  and `newObjectSchema.parse({ id, kind, key, body })` (the shape of `fresh` in
  `packages/api-contract/src/schemas/config.ts`) return the body unchanged for a full body of
  every kind; the check greps the test for the three schema names.
- A14: applied, first option: intended. `ResolvedField = FieldBody & { id, key, readonly }`
  (`packages/config/src/contract.ts`) already declares the three members; the test asserts
  `resolvedFieldSchema` keeps them; named in `Lost at:` and a `- TPERFS01:` line.
- A15: applied to TPERFS02b rule 8 and TPERFS04b: the step runs a tested one-liner over `main` and
  the branches `autobuild/tracks.json` lists as running, takes a number no branch holds, and
  writes a DECISIONS line naming CHAIN rule 1; TPERFS03 item 11 checks it (0260 to 0299).
- B1: applied, with C1 and C7 as one version: TPERFS04b's gate takes no series of its own (it
  reads the builder's 5-round file and measures again only when product code is newer), TPERFS06
  accepts it when it stands for the final code; both briefs say to run one more series and report
  both when a series flips on noise, never to "repair".
- B2: applied, second option: test c covers the schemas `platform` and `auth`; the delete removes
  `jobs.due` and `jobs.failures` rows by `tenant_id` (`pruneTestPointers` covers only old
  `jobs.due` rows), and test b checks them.
- B3: applied (TPERFS05 item 3): guard on the environment as received, fill only unset variables
  from `localDbEnv(ERP_TEST_ENV === 'split' ? 'split' : 'test')`, guard again on the final URLs.
- B4: applied. TPERFS05 measures ms per tenant first (the `Limit:` line must give `<n> ms per
  tenant`, checked), drains with `--all` in the background with blocking waits, and the gate's
  drain check has `timeout_s` 7200.
- B5: applied. TPERFS05 is first in `plan.steps` (milestone M4 first too); `verify_timeout_s` 1000.
- B6: applied to TPERFS02b and TPERFS03: `access-attributes.test.ts`, `index-plan-choice.test.ts`,
  `index-plan-statements.test.ts`, `via-compile`, `via-layouts`, `via-refusal-order`,
  `via-same-table`, `via-write` and `via/support.ts` (the tests import it); `via-bound-plan.test.ts`
  stays owned under rule 7.
- B7: applied. TPERFS03's new tests go in `packages/records/test/scope-index-review/`;
  `scope-index` is protected for TPERFS03 and checked by git for TPERFS04b (A5); the JSON count
  check (at least 16, none skipped) runs in both (vitest's path filter `scope-index` also takes
  `scope-index-review`).
- B8: applied through A4, A5 and A2 (`test:legacy` in TPERFS06).
- B9: applied, first option: every name TPERFS07's checks ask for (BUILD_REPORT, ARCHITECTURE,
  HOWTO, THREAT_MODEL, FABLE_OWED rows) is required only when its step is `done` in
  `autobuild/state.json`; the `| TPERF | TPERFS03 |` row is required when TPERFS03 is done and
  refused when it is not; the brief gives the wording `not built (<status>: <reason>)`.
- B10: applied. TPERFS07's brief says `tools/checks/report.mjs` reads the first row per KPI or
  suite and that its verdict cell is updated in place when TPERFS06 changed a reading.
- B11: applied. The exact command is
  `pnpm exec tsx tools/perf/k3-scoped.ts --explain <file>` (after a `pnpm kpi:k3 --scoped` run);
  it writes plans only: no timed runs, no result line, no result file, no log row.
- B12: applied with A8.
- B13: applied. TPERFS04b's reading list and rule 14 point at
  `packages/permissions/src/server/org.ts` (`createAttributeCache`) and
  `packages/permissions/src/server/index.ts` (`createRoleCache`).
- C1: applied (see B1). TPERFS04b's gate: `fresh || measure` into
  `autobuild/reports/TPERFS04b-k4.json` (`timeout_s` 7200), then the shape check; the 3-round
  `.tmp` series is gone. The freshness test uses `git ls-files -co --exclude-standard` so caches
  under `node_modules` never trigger a series.
- C2: applied. A TPERFS06 check needs `review` `applied` in `autobuild/state.json` and the
  `.review.md` file for TPERFS03, and for TPERFS04b when its `Changed sensitive files:` line is
  not `none`.
- C3: applied. TPERFS04b's brief has "For the reviewer" with six numbered items; the C2 check
  needs `Item 1:` to `Item 6:` in `TPERFS04b.review.md` when it changed a sensitive file. Item 1
  follows the critic: the key holds the tenant and the user, so the brief's cache bound says so too.
- C4: applied. The report, DECISIONS and file checks come first in TPERFS02b, TPERFS03, TPERFS04b
  and TPERFS05 (TPERFS03 also `frozen.mjs`; TPERFS04b the git check of earlier steps' tests).
- C5: applied. TPERFS03's eight heavy checks and TPERFS05's tests and drain run behind
  `git diff --quiet HEAD -- packages tools apps && test -z "$(git ls-files --others …)" || …`.
- C6: applied. TPERFS02a's gate no longer runs `kpi:k3 --scoped`; it checks that
  `docs/acceptance/k3-scoped.json` is newer than every file under `tools/perf` and `tools/kpi`
  and reads it.
- C7: applied (see B1, B5).
- C8: applied without the optional split (the review reads the tool and the cause together, and
  a split adds an agent for no cheaper model): `k4-compare.mjs --cause <files…>` prints
  `K4_CAUSE {cause, medians, runs, moreNeeded}`, unit-tested; "4 of 5 / 7 of 8" became "all head
  runs but one"; a gate check runs it on `TPERFS04a-k4.json` (and `-more`) and compares cause,
  medians (within 1 ms) and run counts with `TPERFS04a-cause.json`, and fails while `moreNeeded`.
- C9: applied. TPERFS01 and TPERFS02b: at most 30 s per new test file, the rows-read data set
  sized to it, durations in a `Test time:` report line (checked).
- C10: applied with B9 (rows exactly when their condition holds).
- C11: applied with B4.
- C12: applied with A5 (one version: run when `packages/records/src` changed since the last
  commit, which covers the builder in the build gate and the reviewer in the review gate).

Warnings left by `validate`, answered: the briefs of TPERFS05 (160 lines), TPERFS02b (155) and
TPERFS04b (153) are over 140 lines because the review asked for exact rules, named cases and a
reviewer section; each is still one step whose parts share invariants (the deletion path and its
guard; the candidate rule and its tests; the repair and its measured proof), so splitting would
make both halves guess.
