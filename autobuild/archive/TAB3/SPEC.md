# Spec of track TAB3: modes, hard limits, applying and going back

Part 43, tests of everything (`docs/REQUIREMENTS.md` section 17). The owner on modes: "Not by default, it should run small tests and show the results to our staff, but there should also be an option in our settings to have the ai do it itself, same for
everything", and "Show staff first except for automation." On limits: things the AI must never do whatever a test says, written by staff. Design: `docs/design/part-43.md`; **read sections 3 to 9 of it, nothing else.** Branch `claude/final-build-tab3`.
Needs TAB1 and TAB7 in `main`. Migrations 4320 to 4329. Steps `TAB3S01` to `TAB3S13`.

After this track a real kind can be tested: each version is checked before it acts, a winner waits for staff or is put into use, and the previous version comes back by itself. **This track is the brake of the whole part.**

## Where the track starts

- From TAB7: `checkFacts`, `limitsComplete`, `chooseVersion`, `nextMove`. **All rules are there. This track feeds them, does what they say, and writes no rule of its own.** A missing rule is added to `packages/experiment-rules` first, with its proof run again.
- From TAB1: `startGate` and `stageGate` (refuse every real kind until this track replaces them), the ticks with a list of steps (this track adds its file and one line to each), `closeTenantTests`, `drawUnit` in `units.ts` (only `arm.ts`, made here, may import it), the stores, `openTests`, switches, the permission `experiments.limits`.
- TAB2 (figures) is built at the same time; neither waits. Verdicts come from its `reportOf`; until it is in `main` the tests give them. Whichever of the two merges second runs KTB 7 and KTB 8 with real figures.
- Alerts: `defineAlertRule` (`packages/server-admin/src/fleet/alert-rules.ts`), `docs/HOWTO.md` "Add an alert rule". Staff audit without a person: `AUTO_AUDIT` in `credits/audit.ts`.

## Rules every step of this track follows

Quoted from `CLAUDE.md`, `autobuild/COORDINATION.md` and `docs/HOWTO.md`, so that you need not search:

- Tenant data only through `getTenantDb(tenantId)`; writes only through `commitChange` (audit row and outbox entry in one
  transaction); ids from `newId()`; times in UTC; money in minor units with a currency code; conditions are JSON, never code; no
  `eval`. No SQL names a platform table and a tenant table together: they may be in different databases.
- A migration is additive, named `NNNN_words.sql`, in the numbers of this track, never edited after it was applied. A tenant table
  starts its key with `tenant_id`, calls `tenant_fn.protect`, gets a line in `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), a row
  factory in `packages/db/test/tenant-rows.ts` and its rights in `packages/db/test/client-role.extras.json`. A platform table that names a tenant goes
  into `RESTORE_OUTSIDE` (`packages/server-admin/src/restore/outside.ts`) and into the deletion of a tenant (`procedures/delete.ts`).
- A definer function in `platform_api`: `security definer set search_path = pg_catalog, platform, pg_temp`, every type and table with its
  schema, arguments `p_…`, rights by name; the interface and wrapper in `packages/db/src/{contract,platform-api}.ts`; an entry in
  `packages/server/test/isolation-inputs/platform-api.ts`; the list of `packages/db/test/contract/platform-api.test.ts` (frozen: clause and reason
  to `docs/DECISIONS.md`, `pnpm contract:record`).
- Staff-only code only in `blocks-staff`, `api-contract-admin`, `server-admin`, `apps/admin`. New feature keys start off. Built-in text comes from a
  catalog. No screen is built. A job ends within 20 seconds; longer work is done in slices. Every job has its isolation case.
- Nothing this track adds may stop a hosted app from starting, and no page of the app asks the test engine (signup and the billing page excepted, TAB5).
- Before writing a piece that is not specific to this product, look for an installed or maintained package (MIT, Apache-2.0, BSD, ISC, Unlicense,
  PostgreSQL). Copy nothing from the projects `CLAUDE.md` lists. Fix the code, never weaken a test.
- **Models** (`autobuild/COORDINATION.md` section 13): reading and searching: Sonnet. A step that follows this spec in one package with tests
  named: Sonnet, medium. A step on the database, on concurrency or across packages, or one that failed once: Opus, high. A review: an agent that did not
  see the work, Opus, high. **Review F**: Fable, high, before the merge, only while the account's Fable usage of the week is under 70 %; above that it
  runs on Opus and a line goes to `autobuild/FABLE_OWED.md`.
- Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track.
  Start the database with `pg_ctlcluster 16 main start`. The clock is an argument in every function that decides by time.
## Requirements

**Q43.301 Tables.** `4320_experiment_policy.sql` (kinds, limit history, platform applies, touches, `return_wanted` on `platform.experiments`), `4321_experiment_policy_functions.sql`, `4322_tenant_experiment_applies.sql`. `erp_client` has no right on the first four; it reads through
`experiment_policy(p_kind)` and reports through `experiment_touch`.

**Q43.302 Modes.** `policyOf(kind)`: the kind's own row, else the row of `family:<family>`, else the default: `ai_applies` for the family `automation`, `staff_first` for all others. A kind with `follows` uses the mode of that kind (which need not be registered yet; its family decides). **While
the limits are not complete the answer is `staff_first`**, whatever is stored. `kinds.setMode` for a family removes the rows' modes of its single kinds in the same transaction.

**Q43.303 The list.** `limits.save` (permission `experiments.limits`, a reason of 3 to 500 characters, `expectedRev`): refuses an unknown code, a wrong type, a value outside `min` and `max`; refuses with `in_use_breaks` and the names of the versions while a version in use, or a winner that is
being watched, breaks the new values; writes the new revision and the history row. `null` removes a value; refused with `in_test` while a test of the kind is open. For a kind with `scope: 'tenant'` the save does not look into 5,000 tenants and is not refused: open tests there
are checked again by each tenant's tick (Q43.307), and each act is checked anyway; the answer says so. **It is the only writer**: a test reads the source and fails when another file names the table in a write, and the client role is refused by the database.

**Q43.304 The check at the start.** `startGate`: a known kind; `checkTest`; every version, `a` included, passes `checkFacts` for the act `use` with its facts; `test_share_most` for a test of origin `ai` (20 % without a value), `tests_at_once_most` (3 without a value); neither for `watchedBy: 'kind'`. **A list that is not complete does not
stop a start** (requirements, section 17: staff see it first): the codes without a value are written as `waived`. For a kind with `confirmsMissing` (price, offer) the start then answers `limits_missing` with the codes, the test's `rev` and, for each version, the lowest and highest amount per seat and month; it goes on only when **a staff member** calls again with
exactly these codes and this `rev` (`confirm: { codes, rev }`). **The start is compare-and-set on that `rev`**: when the draft was replaced in between, by whom ever, it refuses with `changed_since` and shows the new amounts. `waived_by` is stored with the `rev` (`waived_rev`). Origins `ai` and `kind` can never confirm. The revision checked against is stored as `limits_rev`. The gate runs inside the transaction of the start, with a lock on the kind's row, so that a list saved at the same moment is seen. `stageGate` checks shape and `test_share_most` for every new
stage in the same way, so that a share cannot be raised past the limit after the start; the stage of `applyVersion` (90 %) is made by the engine alone.

**Q43.305 The check before each act.** `armFor` and `tenantArmFor` (design 7.3) are the only way to ask which version acts. They read policy, switch and test (10 seconds old at most, now with `fresh`), call `chooseVersion`, which asks for the draw (`drawUnit`) and for the check when it needs them; get the facts from the kind with the caller's `facts`, and answer. For the version in use `missing` is `skip`, for a challenger the test's `waived`. The unit is noted with `counts`, not with the version given. A touch is reported with `experiment_touch` before the answer; if reporting fails the act is still refused. `facts` that throws counts as `fact_missing`. With `tenantId`, a company without the feature `experiments.core` gets the version in use, not counted. **When something cannot be read:** older than 10 seconds gives `a`; with `fresh` the answer is `none`. `none`: the caller must not act; critical alert `experiment_none_allowed` (for a refusal, not for a failed read). `tenantArmsFor` (design 7.3) gives a page made near the visitor what the guard allows for the next 10 seconds: the versions left after the act `use`, never the test itself; paused, dropped, returning or off leaves `a` only.

**Q43.306 A touch.** `experiment_touch` (with the tenant's id for a tenant's test) counts, and for a `never` limit sets in the same transaction: while `running`, the version dropped (`drop_code`, a new stage with its share at `a`); while `watching`, `return_wanted`. From then on `openTests` shows it, and `chooseVersion` gives `a`. For a
tenant's test the server does the same in the tenant with one `commitChange`; the platform only gets the count.

**Q43.307 New limits, old tests.** The tick compares `limits_rev` of open tests with the kind's; for a newer one it checks every version again: a version that breaks is dropped, then the new revision is written. Until then `chooseVersion` gives `a`.

**Q43.308 Applying.** `applyVersion`: a lock on kind and subject; `apply` of the kind and the row in `experiment_applies` in one transaction; with a test also the state `watching`, the winner, a stage of 9,000 for it and 1,000 for `a`, `watch_from`. The version is checked again right before (act `use`,
`fresh`). The same call again changes nothing. When the report says `leadsDiffer`, only staff apply (`leads_differ`). **Every origin but `staff` applies only when `policyOf`, read in this transaction, says `ai_applies`** (so the list is complete); that binds a kind that watches itself too. Without a test only staff apply. A test in `waits` when the mode changes stays there: only `decide` applies it.

**Q43.309 Undoing and going back.** `undoApply`: `undo` of the kind and the marks in one transaction; `changed_since` when something else is in use now (nothing is changed, staff are told). The watch uses the same function. The test ends as `returned`. An apply without a test can be undone too. When a test ends as `applied` the kind's `finish` runs in the same transaction; until then the previous version can still be given out. `closeTenantTests` (a tenant that lost `experiments.core`) undoes an apply still in `watching`, then ends the test.

**Q43.310 The watch.** `watch.ts`, once per tick and test with `watchedBy: 'engine'`, order of design 7.6: returns wanted first; `nextMove` with the verdict; `watched_until` last, and only if everything before worked. Tests of `watchedBy: 'kind'` are not touched. After a return `calm_until` (30 days, in
the test's row as `outcome_code` and time of end) is what TAB4 reads.

**Q43.311 Staff.** Procedures `kinds.list` (kind, mode in force and stored, complete, what is missing, suggested values), `kinds.setMode`, `limits.get`, `limits.save`, `limits.history`, `applies.list`, `start` with `confirm`, `decide` (a test that `waits`, or one that runs: use a version or keep the old one, with a reason), `undo`.
Staff are told by warnings: `experiment_waits`, `experiment_applied`, `experiment_returned`, `experiment_worse` (staff applied it), `experiment_undo_blocked`; critical: `experiment_none_allowed`, `experiment_watch_silent`. **Nothing needs an answer to stay safe.**

**Q43.312 What a test can never do.** The kinds' limits of the code say it; and by construction: no function of the engine takes a permission, a role, a tenant id of another tenant, a tax rate, a limit or a mode from a version's content. A test plants each of these in a version's content and shows that nothing reads it.

## KPIs

| KPI | Target | How |
| --- | --- | --- |
| KTB 7 the eight rules of design 5.7 with database, two ticks, killed processes, lists saved, emptied and extended by a currency in between, a tenant that loses the feature, 12 planted faults (a draft replaced after the amounts were shown, a kind that applies in *staff first*, a stage past the share limit, a mode changed while a winner waits among them) | 0 broken in 1,000 histories; 12 of 12 found | `node tools/kpi/experiments.mjs --only KTB7 --gate` |
| KTB 8 touch to old version for all; worse figure to undo; in use after an undo | ≤ 1 s for `fresh` callers and ≤ 10 s for the others; ≤ 5 min; 100 % as before | `… --only KTB8 --gate` |
| KTB 9 challengers after a switch, one tenant and all, by the server and by a page drawn from `tenantArmsFor`; with the database out of reach for 60 s | 0 of 1,000 later than 10 s; 0 with `fresh` | `… --only KTB9 --gate` |
| KTB 3 normal pages, again | p95 ≤ 1.05 ×; 0 queries | `… --only KTB3 --gate` |
| K1, K2 | pass | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` |

## What changes for people using the app

Nothing.

## Frozen clauses changed

`packages/db/test/contract/platform-api.test.ts`: `experiment_policy`, `experiment_touch`. Reason: processes of the client role check limits and report touches.

## Out of scope

The codes of price, plan, offer (TAB5) and text (TAB6); the guard of automations (`choose`, `mayAct` of part 44: it uses only `policyOf`, `applyVersion`, `undoApply` from here); proposals (TAB4).

## Decisions taken by default

Design D9 to D13, D18, D20 and D22. A figure that turns worse sends back what the AI applied, and only warns for what staff applied.

## Screens for later

*Limits and modes*: `kinds.list`, `kinds.setMode`, `limits.*`. *One test*: `decide`, `undo`, `applies.list`. Lines for `UI_DEFERRED`.

## Step outline

| Step | Title | Kind | Produces and proof | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TAB3S01 | Stories first | test | 40 stories: who gets what after a touch, a new list, a switch, silence, a kill between apply and record, two staff deciding at once; protected | Opus high | Opus high | Q43.302 to Q43.310 |
| TAB3S02 | Tables and functions | build | 4320 to 4322, lists, wrappers, isolation inputs | Opus high | with S07 | Q43.301, Q43.306 |
| TAB3S03 | Modes and the list | build | `server-admin/src/experiments/policy.ts`, `server/src/experiments/policy.ts`, the test on writers | Opus high | with S07 | Q43.302, Q43.303 |
| TAB3S04 | The check at the start | build | `gate.ts`, replaces `startGate` | Opus high | with S07 | Q43.304, Q43.312 |
| TAB3S05 | The check before each act | build | `arm.ts` | Opus high | with S07 | Q43.305 |
| TAB3S06 | Touches, new limits | build | `touch.ts`, `recheck.ts` | Opus high | with S07 | Q43.306, Q43.307 |
| TAB3S07 | Review of the guard | review | S02 to S06; the reviewer plants a fault of its own; findings repaired | Opus high (repairs) | **Review F** | Q43.301 to Q43.307 |
| TAB3S08 | Applying and undoing | build | `apply.ts`, both homes, registries | Opus high | with S11 | Q43.308, Q43.309 |
| TAB3S09 | The watch | build | `watch.ts` in both homes, closing | Opus high | with S11 | Q43.309, Q43.310 |
| TAB3S10 | Staff procedures and alerts | build | contract, handlers, rules, texts, matrix (`manage` without `limits` cannot save) | Sonnet medium | Opus high | Q43.311 |
| TAB3S11 | KTB 7, KTB 8 and review of the whole | test, review | histories with kills, planted faults, times; then the review from the version to the return | Opus high | **Review F** | Q43.308 to Q43.310, KPIs |
| TAB3S12 | KTB 9, KTB 3, K1, K2 | test | switches, pages, attack cases by an agent that did not see the work | Opus high | Opus high | KPIs |
| TAB3S13 | Acceptance and documents | accept | full `pnpm verify`; `ARCHITECTURE`, `HOWTO` "Add a hard limit", `RUNBOOK` "A version went back", `HUMAN_TODO` 43-1, `DECISIONS`, `UI_DEFERRED` | Sonnet medium | none | all |
