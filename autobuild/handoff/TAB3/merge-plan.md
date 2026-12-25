# TAB3: plan for merging TAB2's closing (a) and main with chain F's bundle 2 (b)

SEEN = read in the code named; SUPPOSED = only a test or a run will show it. T3 = 04d63aa5a (local head d2bb5ff90 differs in state.json alone), A = e4b56738c, F2 = 020aa39ec (bundle 2). `NNN` = line number.
Nothing was tested or type-checked. Static check scripts run on the trial tree and passed: url-can-parse, layout, migrations, log-tables, notify-only, connector-call-sources, claude-md, runbook. knowledge-door, json-types and experiments-imports could not start there (no node_modules).

## 0. Before anything

- **The clone is shallow (49 grafts). Make its history full first.** SEEN: in it git finds no base for the two merge bases (b069e2035, af7090a31), takes an empty one and reports **87** conflicted files for (a), most false. With full history: **(a) 28, then (b) 24**. `git fetch --unshallow origin` (repository about 305 MB; TAB3S15 needs it anyway for `frozen.mjs --reviewed`).
- **A is already in main** (by 49cc5ce54, "Bundle E1", PR 239), main 4cdcc8344 is in F2. SEEN. One merge of (b) would bring all, with 42 conflicts; two steps are easier, because (b) then has one clean base, A. Do (a), then (b).
- PR 265's branch has moved: 9081026d3 is F2 plus one commit (database per migration test; packages/db/test/migrate/**, one line of docs/DECISIONS.md). SEEN: of TAB3's files it touches DECISIONS.md only. Take the then current head, or main once the PR is in. Look for more: `git diff --stat 020aa39ec <head>`.
- **Help, untested:** the bare full-history clone `/tmp/claude-0/s/092389631403/scratchpad/full.git`, branch `trial-merge` (fbca27807), holds both merges resolved as below. One file: `git -C <full.git> show trial-merge:<path>`. It has NOT the repairs of section 2 (export columns, account), nor new kpi or contract-frozen records. Compare, do not copy blindly.
- Always `git -c merge.directoryRenames=false -c merge.conflictStyle=diff3 merge --no-commit --no-ff <ref>`. `ab pause` first: no commit while an action is issued.

## 1. Conflicts

### Merge a (28)

| File | Resolution (SEEN unless said) |
|---|---|
| .dependency-cruiser.cjs | both: `T('ads-text')` before `T('experiment-rules')`; `T('experiments')` once |
| autobuild/kpi.json | theirs (main's readings, CHAIN.md rule), then **add TAB3's `KTB7` again**: it is the only key main lacks |
| docs/acceptance/experiments.json | theirs; no key of TAB3 is lost. KTB4-tick is measured again in S15 |
| docs/ARCHITECTURE.md | hunk 1 ours (tests_read/tests_write with applies.list, decide, undo); hunk 2 joined ("come before both", and "One more rule stands beside those above"); hunks 3, 4 theirs (TAB2's new before-delete text) |
| docs/DECISIONS.md | theirs, then TAB3's five sections "## Final build, track TAB3…" (119 lines) at the end. Every TAB2 line of ours is already in theirs |
| docs/HUMAN_TODO.md | theirs whole; TAB3 has nothing in it |
| docs/KPI_LOG.md | theirs, then the 63 lines only TAB3 has |
| docs/RUNBOOK.md | theirs, plus the paragraph on the seven alerts (`experiment_waits` …) after `experiment_figures_missing`; our older "Deleting a company" paragraph goes, TAB2's newer one stands |
| docs/THREAT_MODEL.md | row CF-8: both sides' sentences (word merge against b069e2035 is clean) |
| packages/db/src/schema/tenant.ts | `experimentTotals` once, at theirs' place; TAB3's tables stay |
| packages/db/test/tenant-tables.test.ts | ours (66/64); (b) changes it again |
| packages/server-admin/src/audit.ts | ours |
| server-admin src/fleet/alert-rules.ts, src/fleet/locales/en.json, test/fleet/{alert-rules,text}.test.ts, test/lifecycle/alert-rules.test.ts | both; counts add (15 and 20 after a). Order: …, `figuresMissingRule`, TAB3's seven, **`ADS_WRONG_ACCOUNT_RULE` last** (main's test/fleet/ads-rules.test.ts:68 reads `FLEET_RULES.at(-1)`) |
| server-admin/src/lifecycle/delete.ts | theirs (tenant row locked first, Stripe client, slices) plus `experiment_touches` in the table loop and its comment |
| server-admin/test/experiments/baseline.test.ts | theirs (`holdOldRows`, 120_000), without `passGatesForTests` |
| …/figures-permissions.test.ts | theirs, all five hunks (stricter) |
| …/figures-procedures.test.ts, …/permissions.test.ts | ours (OPENED/LOOK constants; 18 procedures) |
| server-admin/test/tenant-access/logged.test.ts | ours, plus theirs: alert-rules.ts imports exactly alerts.ts and figures.ts; 'alerts' in the list of those that open no tenant |
| server/test/experiments/report-as-verdict.ts | ours; path in its comment → `autobuild/archive/TAB2/steps/tab2-checks.mjs` |
| server/test/isolation/client-functions.test.ts, experiment-figures.test.ts | theirs (stricter) |
| server/test/isolation/world.ts | theirs' planted rows plus our `experiment_touches`. **Git leaves a second key `'platform.experiment_totals'` outside the conflict: delete it** |
| tools/contract-frozen.json | theirs, then `pnpm contract:record` |

### Merge b (24)

| File | Resolution (SEEN unless said) |
|---|---|
| docs/DECISIONS.md, KPI_LOG.md, THREAT_MODEL.md | as in (a) |
| docs/contracts/tenancy.md (frozen) | both. **`experiments_open()` comes out twice: keep the row with `return_wanted`** (ours), delete main's; keep main's `database_touch`, `dispatch_endpoint` and door rows |
| packages/api-contract-admin/src/contract.ts | union of the imports (`intakeProfiles`, `ADMIN_ERRORS`, `adminProcedure`, `recordTypeMovesContract`) |
| packages/db/src/contract.ts, src/schema/{platform,tenant}.ts, src/tenant-tables.ts, test/client-role.extras.json | both |
| **packages/db/src/platform-api.ts** | our `apiOver(send, alone)` takes main's time limit, see below |
| packages/db/test/contract/platform-api.test.ts (frozen) | main's list plus `experiment_policy`, `experiment_touch_counts`, `experiment_touch`; no line twice |
| packages/db/test/tenant-tables.test.ts | theirs plus one: **71** `keep` tables, 66 in the second count; "TAB3" in the title |
| server-admin/src/fleet/alert-rules.ts | both imports (capacity, alerts), one header line |
| server-admin/src/restore/outside.ts, test/export-delete/export-delete.test.ts | both |
| server-admin/test/fleet/alert-rules.test.ts | both; units **20** (13 + 7), ADS last |
| server-admin/test/fleet/text.test.ts | both |
| server-admin/test/lifecycle/alert-rules.test.ts | both; units **27** (20 + 7). **Trap: both sides say 20, so git keeps 20 silently** |
| server/src/experiments/tenant-tick.ts | comment only: order of steps (ours) and "runs in every billing stage" (main). The text is true only with the repair of 2.1 |
| server/test/isolation-inputs/platform-api.ts, isolation/client-functions.test.ts, isolation/world.ts | both |
| tools/contract-frozen.json | theirs, then `pnpm contract:record` |

platform-api.ts, joined (SUPPOSED to compile; `door_count`, `door_count_all`, `door_use`, `database_touch` hand over a limit):
```ts
type Send = (text: string, params: unknown[], limitMs?: number) => Promise<readonly Row[]>;
// platformApi:   limitMs === undefined ? pool().unsafe<Row[]>(text, params as never[])
//                : withinLimit(pool(), limitMs, (conn) => conn.unsafe(text, params as never[]))
// platformApiIn: throws a TypeError when limitMs is given (the transaction is the caller's), else tx.query(text, params)
// rows(text, params = [], limitMs?) → send(text, params, limitMs)
```

## 2. Merged without a conflict, wrong or worth a look

**2.1 The hourly job and the account: the one real fault.**
- SEEN (F2): `packages/server/src/jobs/accounts.ts` 57-61 lists `experiments.tenant-tick: 'records'` and says that a later step that applies a result must ask `accountOpen` itself; main's comment in tenant-tick.ts says the same. TAB3's step `watch` applies, takes back, drops and ends tests, and asks nobody.
- SEEN: `experiments.tenant-tick` (tenant-tick.ts:88) is the only `defineJob` of a tenant in TAB1 to TAB3 (tools/checks/job-account-listed.json has it; no new line).
- **Keep `records`.** With `waits` (or no name, which means `waits`) a scheduled run is skipped for a restricted or shut tenant, and who-got-what would outlive its 30 days (docs/DECISIONS.md:13471, review R5, MUST 1; packages/server/test/jobs/accounts.test.ts:476). `drops` skips it too.
- Billing stages: the job runs in all of them while the status is `active`. By step:

| Step | Account not open (`restricted`, `shut`) | Why |
|---|---|---|
| returns | goes on | takes something back; it protects the tenant |
| figures, resend-index, purge-units | go on | measure what happened, repair the index, delete by date |
| recheck | goes on | only takes versions out |
| **watch** | **starts nothing new, confirms nothing** | applies winners, writes settings, ends tests |

- Proposed repair (SUPPOSED until tested): in `tenantPolicyNow` (packages/server/src/experiments/tenant-watch.ts:100), which both callers pass (steps/watch.ts:71 and `watchTenantTest`:377, reached from `tickTenantTest`), also read `tenant_runtime(tenantId)` and `billing_stage(tenantId)` with the same 2 s limit, and return `off: true` when `!accountOpen({ status, stage })` (from `@erp/jobs`; exported). No tenant found counts as not open.
  - SEEN: `nextMove` (experiment-rules/src/move.ts:113-120) then answers `stay`, but a wanted return still goes first; the watch writes its notes `off` and `on`, so the days do not run on.
  - A test must also not be confirmed then: leave it out of `lookedAt` in steps/watch.ts. After 3 hours without confirmation the guard gives version `a`. Without this a shut tenant keeps a "watched" winner that nobody watches.
  - Known price: an `off` note caused by billing looks like a switch of staff in the history. Say so in the report, or give the note a reason.
  - Not enough: returning early from the step. The 14 days would run on, and the first look after reopening would end the test `applied` without a day of watching.
- Staff `decide` and `undo` stay possible in every stage (staff work, as account.ts says of the staff queue).
- Cases to add: restricted, shut, paid again (the clock goes on where it stood); a wanted return in a shut tenant; `tickTenantTest` in a shut tenant; the 30-day deletion still runs. Statement counts of existing watch cases may rise (SUPPOSED; the count is a fact to correct, not a check to weaken).
- It changes the guard after S07, S09d: S14a (watching) and S14b (what is given) must judge it.

**2.2 Export columns: lines missing, a test will fail.** SEEN: F2's packages/server-admin/src/lifecycle/export-columns.ts has nothing of TAB3; packages/server/test/export/export-secrets.test.ts compares it with the catalog.
- New, before `experiment_events`: `experiment_applies: 'tenant_id id test_id kind subject version before after by staff_id reason at undone_at undone_by undone_staff_id undo_refused_at undo_code undo_reason'`.
- `experiments`: add `return_wanted` (tenant migration 4324, its only column).
- `REPLACED_VALUES`: `experiment_applies.staff_id` and `.undone_staff_id`, each `staffWord('…')`.
- Nothing is left out, so `EXPORT_RULE` stays 1. TAB1's and TAB2's tenant tables are named already.

**2.3 Restore, K1, deletion.** SEEN, nothing to add: tenant-tables.ts keeps `experiment_applies`; restore/outside.ts and world.ts name `experiment_touches` (after the resolutions above); `NOT_COMPARED` of whole.ts (order 441) needs no line; `platform.deleted_signups` (4314) names no tenant. K1 itself: SUPPOSED.

**2.4 Tenant row first.** SEEN: packages/server-admin/src/tenant-lock.ts names procedures/experiments.ts among those that lock with their own SQL; 954-958 there takes `for key share` first. TAB3's tenant writes go through `lookInto` (863 decide, 919 undo). Functions 4303:196, 4312:176, 4323:95 take the tenant row `for key share`. No fault found; whether TAB3's order holds against main's new deletion, SUPPOSED (lifecycle and export-delete tests).

**2.5 Shared functions of main that TAB3 calls.** SEEN:
- `staffTenantDb`: same signature; a deletion that began and failed now answers `CONFLICT` `deletion_begun` beside `deletion_running`. TAB3 names neither code: nothing to change.
- `apiOver`: see platform-api.ts above. fleet/alerts.ts got a kind `code`; TAB3's parameters stay valid.
- `defineJob`/`defineSchedule`: new optional `account`, `failed`, `dropped`, `mayWait`. Do not set `mayWait` on the hourly job: it works by the calendar.
- `commitChange` may mark a write held up by a lock (`isWriteHeldUp`); a write to a dedicated database is noted (touch.ts). No call of TAB3 changes.
- Unchanged since T3: deadline.ts, middleware/report.ts, storable-text.ts, freeze-deep.ts, money/rates.ts, tenant-admins.ts, fleet/{budget,cursors,tick}.ts.
- kept.ts holds TAB1S12b's shared fresh read already (`MAX_WAIT_MS`:19, `settle`:53); open.ts stays ours.
- Of TAB2's closing, product code that arrives new: server-admin experiments/baseline.ts, revenue/deleted-signups.ts and before-delete, server goals/revenue.ts (comments). baseline.ts now also counts deleted companies' people: numbers of a start forecast can differ (SUPPOSED).

**2.6 Migrations.** SEEN: F2 holds platform 4300-4314, tenant 4301-4311 and higher parts; TAB3's 4320-4329 collide with none and depend on none higher. 4329 is used (`experiment_units_split_idx`), so TAB3's next is 4380. main's check now wants `if (not) exists` in no-transaction files: TAB3's pass. A database that has higher numbers already gets 4320-4329 late, which the migrator allows.

**2.7 Feature keys.** SEEN: features.ts equals main's after the merge; main's keys first, `finance.tax` last (764). TAB3 adds none.

**2.8 Frozen files changed on both sides.** SEEN, of 54: docs/contracts/tenancy.md and packages/db/test/contract/platform-api.test.ts only. One merge line for each in docs/DECISIONS.md. docs/contracts/configuration.md (7.15) is main's.

**2.9 Money.** SEEN: no `Intl` or `/100` on an amount in the files of the tests. packages/server/src/billing/revenue-window.ts takes digits from `currencyDigits` of @erp/money; its `stripeDigits` (:46) is Stripe's own unit, TAB2's, reviewed there. main has a second Stripe table (adapters/stripe-decimals.ts, `STRIPE_DIGITS`): two tables for one fact, a finding for TAB2's owner, not for this merge.

**2.10 Checks new in main:** url-can-parse, job-account, knowledge-door (tools/checks/index.json). First: passes. job-account: SUPPOSED to pass (job listed). knowledge-door: SUPPOSED, TAB3 touches no knowledge code.

**2.11 Other orders.** 447/453: kpi.test.ts from 66ed8d51b only. 449, 470, 477: main's lines in `@erp/runtime`, apps/client shell.tsx and api.ts stay (TAB3 changes none of these files). 764: no new suite in the core list of tools/accept/suites.json. 723: compare red tests with main's known list before repairing.

## 3. Run files

- SEEN in both trial merges with `merge.directoryRenames=false`: autobuild/{plan.json,state.json,SPEC.md,PLAN_REVIEW.md} unchanged, no TAB3 file in steps/ or reports/ touched. TAB2's go to autobuild/archive/TAB2/; steps/{tab2-checks.mjs,tab2-types.json,tab2-verify.sh} leave autobuild/steps. autobuild/FABLE_OWED.md takes main's lines: right.
- Take state.json from the branch as it is then, not from T3. Before each commit both must print nothing:
```
for f in plan.json state.json SPEC.md PLAN_REVIEW.md; do git show HEAD:autobuild/$f | diff - autobuild/$f; done
git diff --name-status HEAD -- autobuild/steps autobuild/reports | grep TAB3
```
- Should a file differ: `git show HEAD:autobuild/<f> > autobuild/<f>`; then see that autobuild/archive/TAB2/<f> is TAB2's (`git show e4b56738c:autobuild/archive/TAB2/<f>`).
- `tab3-checks.mjs tab2-files` starts from the commit that added stored-figures.ts and passes over merge commits (SEEN, 262-275), so what the merges bring is not counted. A separate repair commit must not begin with `TAB3Snn: `, or the check asks for lines in that step's report.

## 4. Briefs

Every path in the five briefs, TAB3-common.md, tab3-checks.mjs and tab3-verify.sh was looked up in the merged tree. **Only `autobuild/reports/TAB2S09.md` is no longer there** (files that a step itself makes aside).

| Brief | Now | Proposed |
|---|---|---|
| S13 | 14: `autobuild/reports/TAB2S09.md` | `autobuild/archive/TAB2/reports/TAB2S09.md` |
| S13 | KTB3 "1.0435" | still right (SEEN in F2's kpi.json) |
| S13 | K1 "new tenant table … covered" | add for the reader: main covers 137 tables, 323 procedures, 70 jobs; the merged counts are higher |
| S13 | attacks on the hourly job | name the account rule: a restricted or shut tenant gets nothing applied (2.1) |
| S14a | 17, TAB2's files | add: "TAB2's reports and steps lie in autobuild/archive/TAB2/" |
| S14a | "To judge" | add a point: `watch` and the account (2.1): `off`, not confirmed, clock, wanted return, `tickTenantTest` |
| S14a | 16: migrations 4324 to 4329 | still right |
| S14b | 17: the merges | the command stays; it lists the two new merges. Say that TAB2's closing and main with bundle 2 have their own sections in the two TAB3-merge reports |
| S14b | "To judge" the merges | add: 27 alert rules, ADS last, `limitMs` in platform-api.ts, export columns, the account rule |
| S14b | 16: "4380 on" | still right |
| S15 | 26-27: KTB4 8.68, KTB4-tick | F2's record: 8.68 and **1748.97** (TAB3's own was 1835.77). Compare with the merged kpi.json |
| S15 | 29: `git fetch --unshallow origin main` | already done for the merge; harmless: "if still shallow" (a full clone refuses `--unshallow`) |
| S15 | 12: "TAB2 measures them on its own final code" | done: TAB2 is closed, its readings are in kpi.json |
| S16 | 12: "TAB2's … until then only its lines" | they are there: ARCHITECTURE "## Figures of tests and revenue (track TAB2)", RUNBOOK "## Revenue from Stripe (track TAB2)", BUILD_REPORT "## Final build, track TAB2", autobuild/UI_DEFERRED.md "### Track TAB2 …, added by TAB2S12" |
| S16 | 12: "docs/RUNBOOK.md, its last section", the same for UI_DEFERRED and BUILD_REPORT | the last section is now another track's (RUNBOOK "Payments by a tenant's own customers", BUILD_REPORT "track TPO12"); name TAB1's or TAB2's section as the form |
| S16 | 28: seven alerts | RUNBOOK has a paragraph on them already: replace or extend, do not repeat |
| S16 | 31: DECISIONS | add the account rule of `watch` |

Also: TAB3-session.md, point 1 ("Only TAB2's closing … comes"), point 8 (TAB2's files are guests) and plan.json `notes.after_merge` (66 and 64; "4329 is still free") are out of date: now 71 and 66, next number 4380. plan.json only through `ab replan` or the session's own way, after the byte check. The numbers in TAB3-after-tab1.md are history; leave them.

## 5. Commands, in order

1. `ab pause`; `git status` clean; `git fetch --unshallow origin`; `git fetch origin claude/final-build-tab2-e claude/chain-f-bundle-2 main`.
2. Merge a, resolve, section 3's check, `grep -rnE '^(<<<<<<<|>>>>>>>)' docs autobuild packages tools apps`, commit. No tests needed between a and b.
3. Merge b (bundle head, or main when PR 265 is in), resolve, the same checks, repairs 2.2, commit. Repair 2.1 as its own commit with its cases.
4. `pnpm install` (pnpm-lock.yaml merged without a conflict; commit it if pnpm changes it); `pg_ctlcluster 16 main start`; `pnpm db:setup`; `pnpm db:migrate && pnpm db:migrate --target test && pnpm db:migrate --target split`.
5. `pnpm contract:record`, then the merge lines in docs/DECISIONS.md; `node tools/checks/findings.mjs --report --write`.
6. **Side by side:** typecheck, lint and check (`node tools/verify.mjs --only <phase>`).
7. **One after the other** (one test database), cheapest first:
   - `pnpm test packages/db packages/jobs packages/experiment-rules packages/experiments packages/api-contract-admin`
   - `pnpm test packages/server/test/{experiments,jobs,export,isolation,billing}`
   - `pnpm test packages/server-admin/test/{experiments,fleet,lifecycle,tenant-access,export-delete,restore,revenue,trials,gate,overrides} packages/server-admin/test/coverage.test.ts`
   - `pnpm test tools/kpi tools/checks`; `pnpm test:split packages/server/test/experiments packages/db/test/experiment-policy-tables.test.ts`
8. **Alone, nothing beside them** (they time or fill the machine; agree with the measuring agent): `pnpm kpi:k1 --gate`; `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`; `node tools/kpi/experiments.mjs --only KTB7 --gate` (the watch changed); `node tools/kpi/experiments.mjs --only KTB4 --part tick --gate` (the watch reads two more platform functions per kind).
9. `node autobuild/steps/tab3-checks.mjs tab2-files TAB3S13`; `node autobuild/ab.mjs validate`; full `pnpm verify`, alone.
10. A section each in autobuild/reports/TAB3-merge-TAB2.md (a) and TAB3-merge-main.md (b): one line per resolved file with the case that proves it (S14b reads them). Correct the briefs (section 4). Commit, `ab replan` if the plan changed, `ab resume`.
