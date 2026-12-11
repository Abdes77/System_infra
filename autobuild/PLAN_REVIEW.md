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

(written by the track session after the planning agent applied the findings)
