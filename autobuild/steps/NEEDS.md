# Needs of track T18L, step by step

Read by the orchestrator before each step. State on 23 December 2026: T18P and T14S are in the checkout (and in `main`, 869ea4c4d).
T14K (`origin/claude/final-build-t14k`, 491485be) and T12D (`origin/claude/final-build-t12d-a`, 49bf32549) are finished and closed on their
branches, not in `main` and not merged here. T14N (9e3ecdf78) has one step built, T14F five; T15D (ba64dca9b) has its plan and **no step built**.

**29 December 2026, `main` 4117a9995**: T14K, T12D, T14F, T14N and T15D are closed and archived in `main`; the merge of `main` into this branch brings every part named below. The briefs of the open steps follow that `main`.
**T18LS16 left the plan**: `docs/design/part-60.md` D11 forbids its hook member, and by R-A its views and operations go to TUI15, because TBLK2 and TBLK3 are not in `main`. Order of the open steps after T18LS07b:
**S08c** (new: the chart of a deleted tenant is kept; platform migration 1806), S09, S12b, S10 (with S11), S08b, S14, S15, S18 (with S23), S20, S21, S25, S26.
**T18LS11 is part of T18LS10, T18LS23 part of T18LS18** (30 December 2026, order 1031 of the board: small steps may be built and reviewed as one, with one whole run).

**The full verify** (30 December 2026, order 1031): one whole run per step, on its final, reviewed code. No builder and no reviewer starts one or waits for one; the orchestrator does:
1. The builder ends, the gate of the build runs. `verified <id>` reads `autobuild/state.json` and answers "full verify due after the review" (exit 0) while this very step is in its build phase and has a review in the plan.
2. The reviewer ends. The orchestrator starts `verify <id> review` on what the review left, runs `wait <id> review`, and writes `Verify: exit 0 in <n> s, run <id>` into `autobuild/reports/<id>.review.md`. **Only then** the gate of the review:
   `verified <id>` is strict there (a run of exactly this code, exit 0, its line in the report), and strict too when the phase cannot be read. A gate run earlier fails and uses up a review attempt.
3. T18LS25 has no review: always strict. The orchestrator starts `verify T18LS25` after the builder ended and before the gate; the line goes into `autobuild/reports/T18LS25.md`. T18LS26 changes documents only and has no full run.
4. **A review dropped by `ab.mjs`** (three failed attempts) closes the step as built, without a further gate and so without this proof. Then `pause` at once and make the whole run by hand before the next step.
5. Red by a known red of `main` (gate notes) is red. Pull request 292 repairs two of them: merge the `main` that has it before the next whole run, between two steps.

6. **What counts as code** for `verified` (LEFT_OUT in the script): everything but the plan, briefs, reports and state of `autobuild/` and `docs/DECISIONS.md`, `docs/KPI_LOG.md`, `docs/acceptance/`. The other documents, `autobuild/*.mjs`, `autobuild/archive`,
   `handoff` and `specs` count, because tests read them. Where a brief says "outside `autobuild/` and `docs/`", this is meant: write no other document between the run and the gate.
7. **GitHub's run instead**: write `Verify: GitHub, every job green on <commit>` into the review report. A pull request's run tests the merge of the commit into `main`, so it counts only when the commit held the `main` of that moment
   (`verified` reads both from the log): merge `main` right before the push. One repeat of a failed job counts, a second does not (`autobuild/COORDINATION.md`).

**In another worktree**: `verify`, `wait` and `verified` keep the record and the log in `.tmp` of their tree, or in the absolute path of `T18L_RUNS`. The run counts only when the code tree (point 6) is the same to the byte.
Name the `.tmp` of the main tree there, then the gate finds the run without a variable. With a PostgreSQL of its own that ends with its command, the command has to wait for the run:
`T18L_RUNS=<main tree>/.tmp <wrapper> 'node autobuild/steps/t18l-checks.mjs verify <id> review && node autobuild/steps/t18l-checks.mjs wait <id> review for=14400'`.

The brief of T18LS08c was being built when this rule came and still says "last act: verify"; the rule above holds for it too.

| No. | Step | Builder | Class | Parts asked by `t18l-checks.mjs needs` | Names that must be in the branch |
| --- | --- | --- | --- | --- | --- |
| 1 | T18LS01 | opus, high | free | none of its own | - |
| 2 | T18LS05 | opus, high | free | none of its own | - |
| 3 | T18LS07a | sonnet, medium | free | none of its own | - |
| 4 | T18LS04a | opus, high | free | none of its own | - |
| 5 | T18LS13 | opus, high | after T14K | T14K | `requirePack`, `applyPack`, `definePackApplier` |
| 6 | T18LS12a | opus, high | after T12D | T12D | `TypePolicy.actions`, tag and unit rules, `via`; `store.allows` |
| 7 | T18LS02 | opus, high | after T15D's guards, and T14K | T14K documents.guards | `tenant_fn.document_guard`, `document_line_guard`, `tenant.period_locks`; `tenant.country_pack_entities` |
| 8 | T18LS03 | opus, high | after T15D's guards | documents.guards | the same guards |
| 9 | T18LS04 | opus, high | after T15D's registry and store rules | documents.registry documents.store | `dropSystem`, `document_posted` |
| 8a | T18LS04c | opus, high | after T15D's registry | documents.registry | `TYPED_TABLES`, `mapAll` |
| 8b | T18LS04b | opus, high | free (moved before T18LS04 on 23 December: `systemReader` is exported already, `documents.ts` was read for its style only) | none of its own | `lockDocument`, `readChildren`, `insertSystemRows`, `writeSystemColumns` |
| 11 | T18LS06 | opus, high | after T15D's numbers, T14F, T14N | T14F T14N documents.registry documents.store (its numbering rule moved to T18LS09 on 24 December) | field type `legalEntity`; `{FY}`, `raiseCounter`; registry; `takePostingNumber`, `at: 'post'` |
| 12 | T18LS17 | sonnet, medium | after the steps before it | T12D | `TypeRule.actions` |
| 13 | T18LS07b | opus, high | after the steps before it | T14K documents.system | pack seams; `insertSystemRows` |
| 13a | T18LS08c | opus, high | after `main` is merged | closed.T15D | `RETAINED_ON_DELETION`, `keepDocuments` |
| 14 | T18LS09 | opus, high | after the steps before it | T12D T14K T14N documents.system documents.numbers finance.periods | `allows`, packs, `{FY}`, system writes, `takePostingNumber`, `assertPeriodOpen` |
| 15 | T18LS12b | opus, high | after the steps before it | T12D | the reader rule's policy members |
| 16 | T18LS10 (with T18LS11) | opus, high | after the steps before it | documents.system documents.numbers finance.periods | as T18LS09; `verifyBalances` (T18LS12b) |
| 17 | T18LS08b | opus, high | after the steps before it | T14K documents.store | `appliedPacksIn`; `dropSystem` |
| 18 | T18LS11 | - | joined to T18LS10 on 30 December | - | - |
| 19 | T18LS14 | opus, high | after the steps before it | none of its own | - |
| 20 | T18LS15 | opus, high | after the steps before it | none of its own | - |
| 21 | T18LS16 | - | left the plan on 29 December (TUI15) | - | - |
| 22 | T18LS18 (with T18LS23) | sonnet, medium | after the steps before it | none of its own | - |
| 23 | T18LS23 | - | joined to T18LS18 on 30 December | - | - |
| 24 | T18LS20 | opus, high | after the closed T15D, T14N, T14F | closed.T15D closed.T14N closed.T14F | - |
| 25 | T18LS21 | opus, high | after the steps before it | none of its own | - |
| 26 | T18LS25 | sonnet, medium | all closed and merged | T14K T12D closed.T14F closed.T14N closed.T15D documents.guards documents.registry documents.store documents.system documents.numbers finance.periods | - |
| 27 | T18LS26 | sonnet, medium | after the steps before it | none of its own | - |

`node autobuild/steps/t18l-checks.mjs needs <parts>` looks for names in code and for archived runs; it is the first line of such a step's gate and
brief. The parts are named by content, because T15D has renumbered its steps once. In its plan of ba64dca9b they come from:

| Part | T15D step | | Part | T15D step |
| --- | --- | --- | --- | --- |
| `documents.guards` | T15DS01 | | `documents.system` | T15DS07 |
| `finance.periods` | T15DS03 | | `documents.numbers` | T15DS08 |
| `documents.registry` | T15DS05 | | `closed.T15D` | its archived run |
| `documents.store` | T15DS06 | | | |

There will be no `tenant_fn.period_open`: the period rule is inside `document_guard` and `period_guard`. If a branch chose another name, correct the script and the
briefs between two steps, and add a line below.

## A missing need must never reach a builder

`ab.mjs` issues the next step as soon as a gate passes. A builder that reports `BLOCKED` uses up the one rescue; a second time the step is blocked and
everything that depends on it with it. So the orchestrator stops the run **before** the open need:

1. While the last step ahead of an open need is still being worked on, before its **final** gate (the gate of the review; for T18LS25 of the builder):
   `node autobuild/ab.mjs pause "needs <part>"`. The gate works while paused; when it passes, the step is closed and nothing is issued.
2. Check that `autobuild/state.json` has `"current": null`. **Merge only then.** During a step a merge would make the `protect` hashes and the base of the
   review's diff wrong: the guard would undo merged files, or the reviewer would read another track's work.
3. Merge a branch at a commit where one of its steps is closed (its gate passed), never in the middle of a step:
   ```
   git fetch origin <branch by name>
   git merge --no-ff --no-commit origin/<branch>
   # conflicts by the rules below, then commit
   pnpm install
   pnpm contract:record            # append the printed `merge of:` lines to docs/DECISIONS.md
   pnpm db:migrate && pnpm db:migrate --target test
   pnpm typecheck && pnpm check
   node autobuild/steps/t18l-checks.mjs needs <parts of the next step>
   ```
4. Only when `needs` passes: `node autobuild/ab.mjs resume`. When the need is not there yet, the run stays paused.

**Pause points** (skip one when its part is in the branch already; run `needs` early to know):

| Pause during the final gate of | because the next step needs | from |
| --- | --- | --- |
| T18LS04a | T14K | T14K's branch (finished) |
| T18LS13 | T12D | T12D's branch (finished); merge it together with T14K if both can go in at once |
| T18LS12a | `documents.guards` | T15D |
| T18LS03 | `documents.registry`, `documents.store` | T15D |
| T18LS04b | `documents.registry`, `documents.store` (T18LS04 follows it now) | T15D |
| T18LS17 | `documents.system`, and before T18LS09 `documents.numbers` | T15D; T14F and T14N came with dd8c54001 |
| T18LS07b | `finance.periods` | T15D (likely there long before) |
| T18LS18 | `closed.T15D`, `closed.T14N`, `closed.T14F` | their closed branches, or `main` |
| T18LS21 | everything, and the last state of `main` | so that the readings are of what ships |

**The merge of T15D's registry turned three tests red** (23 December: `triggers.test.ts` compares the registry with every `rt_` table, and `exportTenant` takes a database now). The statement here that nothing
would turn red was wrong. So the registry half of T18LS04 became **T18LS04c**, the first step after that merge; the error map stays in T18LS04.

T18LS04b publishes no record type and may stand before it (23 December).

**To swap two steps** (a need arrives later than another): with `current` null and the run paused, move the step in the `steps` list of `autobuild/plan.json`. No step may stand before one it
names in `depends_on`. Then `node autobuild/ab.mjs validate`, `node autobuild/ab.mjs replan`, `resume`. `replan` refuses while a step is in progress and leaves a paused run paused.
Free to swap: T18LS13 with S12a; S03 with S04 or S04b; S12b with S09 (after S07b; S10 needs both); S14 and S08b (after S10); S18 and S15.

**Conflicts in a merge** (as T15D's plan has it): `autobuild/plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md`: ours. The other track's `autobuild/archive/**`, steps and reports: theirs, except `NEEDS.md`: ours.
`docs/DECISIONS.md`, `autobuild/FABLE_OWED.md`, `FINDINGS.md`, `docs/KPI_LOG.md`, `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`: both sides. `autobuild/kpi.json`, `docs/acceptance/*`: theirs. `tools/contract-frozen.json`: either
side, then `pnpm contract:record`. The K6 rows of T18LS01 in `docs/KPI_LOG.md` must survive: they are the start reading. Tried without writing anything on 23 December 2026: T14K and T12D conflict only in such documents.

After each closed step the orchestrator appends the open points and deviations of its report and its review to `autobuild/reports/OPEN_POINTS.md` (`- <step>: <point>`):
T18LS20, T18LS21 and T18LS26 read that file instead of every report.

## One step after another, no side worktree

Tried on 23 December 2026: with all six database URL variables of the process pointing to a database that does not exist, `pnpm test packages/db/test/tenant/money-tables.test.ts` still passed 37 of 37 against
`erp_test`. `vitest.config.ts` gives `.env.test` to the tests over the process environment, and the names of `db:migrate --target` are fixed in `packages/db/src/env.ts`. So a worktree on this machine cannot have a test
database of its own without editing a tracked file, and a second builder would fail as soon as T18LS01's tables are in the shared one. The track is built in sequence; `t18l-checks.mjs` holds one lock for
the machine (`/tmp/t18l-test-database.lock`), so a second user is refused at once and told who holds it.
Since 30 December 2026 a second worktree can have a PostgreSQL of its own, in a network namespace and a `/tmp` of its own; it is used for whole runs only (above).

## Where this plan differs from the spec or the design

Names follow the merged code, behaviour follows the design.

1. **Split and merged**: S07 into S07a (pure, with the vocabulary proof of S08) and S07b (writes); S08's saves are S08b; S12 into S12a (reader rule) and S12b (figures). New: S04a, S04b. S19 is part of S23 (now in S18), S11 of S10, K4 (S22) of S02's gate,
   K6 (S24) of S25's. **T18LS02 is not split**: an applied migration may not be edited (`MigrationChangedError`), the track was fixed at 1800 to 1803 (1804 came with T18LS03, 1805 with the merge of `main`, platform 1806 with T18LS08c; a further one is 1807), and nothing could post on unguarded tables.
2. `requirePack(ctx, entityId, area)` takes the entity's **id**, reads on a connection of its own (so before `commitChange`, never inside), and for `accounting` also asks for the installed part
   `chart` once T18LS07b registered it. Refusals: `no_country_pack`, `entity_country_missing`, `not_in_pack`, `pack_not_applied`. Appliers read types with `publishedSchemaIn(tx)`.
3. `ledger_account_guard` is created in **1802**, not 1800: it reads `rt_ledger_line`. The cross-pack refusal (`LEDGER_ACCOUNT_PACK`) is in 1802 from the start for the same reason.
4. `ledger_balances_guard` binds the app roles only, asks for the setting **and** a write from inside a trigger (`pg_trigger_depth() >= 2`), and answers `42501`. The design lets a session that sets the variable write
   balances. The grants of the design stay: the posting trigger runs with the caller's rights.
5. New trigger `rt_ledger_entry_state` in 1802: the app roles can insert drafts only, whatever `erp.document_write` says. Otherwise an entry inserted as posted would pass the check and the balances, which hang on the update.
6. **`rt_ledger_line.entry_number`**, a system copy column the design does not have: the account statement (design line 803) sorts by day, number and position through the caller's store, which can sort by no field of
   another record and by no reference. So **the number is taken before the lines are written**, against design 4.2; a refused posting rolls the counter back all the same.
7. `reverseSystemEntry` takes an optional `extraLines` (T18A: the exchange difference when a payment is voided; one entry per source and kind).
8. `pack_id` allows `^[a-z]{2}(-[a-z0-9]{1,8})?$` (spec Q18.36; the design's re-cut and T14K's table say two letters only, which fits inside it).
9. **Account `number` has no `unique: true`** in the template: that rule counts over the whole type and would refuse one number in two packs. The index of 1800 decides; the store answers `not_unique` instead of today's `id_taken`.
10. `report_line` as a choice needs option ids with dots, refused today: T18LS04a widens the rule in its four copies (records.md section 3.2), the counter's scope included.
11. An account's field `pack` is a system field, so the store drops it. T18LS08b adds a general store member (`systemValues`) and `legalEntityId` to `records.create` (records.md sections 6.1 and 6.8). The path of `pack_required` is `legalEntityId`.
12. Error paths are field ids, as everywhere in the store, where the design writes `number`.
13. Accounts are installed with `insertSystemRows` in one change, not through the caller's store (each store create opens its own change); the right to create accounts is checked first. So
   `packages/server/src/ledger/accounts.ts` is a **fourth system importer**, and all four are recorded once, in T18LS07b instead of T18LS09.
14. The chart applier has a file of its own: a file that calls `definePackApplier` may not name `commitChange` or a `.db`.
15. **System reads inside a change** (`systemReads`, T18LS04b) are new and general: T15D offers only `lockDocument` and `readChildren`. The one statement that joins `ledger_balances` with posted lines is in
   `packages/records/src/store/ledger-sums.ts`, because SQL on record tables is allowed only there.
16. `completeCommand` stores only `{ typeId, id, version }` of a record: a repeated `ledger.chart.install` answers as a second install, not with the first lists.
17. The contract group is defined in T18LS05 and joined in T18LS14: K1 calls every joined procedure and wants 200.
18. `ledgerTypes` finds types by key and table, without `documentTypeOf`. `ledger.chart.starters` is not built (re-cut).
19. The spec names the field type `legalEntity` and `{FY}` as coming "through T15D": they are T14F's and T14N's, whose branches T15D merges.
20. T12D's `TypePolicy` also has `actions` and tag rules; `fullLedgerReader` is closed for every member it does not know.
21. The generic seed fills every type of the template: T18LS06 makes it skip typed tables. The load tests (now in T18LS10) depend on the figures (`verifyBalances`), which the spec's order left open.
22. KL1 and KL4 are read with `KL_RUN=1` at the spec's exact sizes; without it the same files run a small case inside `pnpm verify` and print `KL1 small:`. The model is `KB1_RUN`, with one difference:
   `totals-then-by.kpi.test.ts` skips everything without its variable, the ledger files do not. No size or target changed.
23. `verify` is not in the `accept:run` list of T18LS25: a full run takes longer than its 1,000 s. The step's own full run, started by the orchestrator, and the one after the last merge of `main` prove it (spec, `docs/DECISIONS.md`).
24. The keys of both vocabularies are equal, the kinds of `bs.vat.output` are not (ledger `liability`; pack list `asset`, `liability`): the proof compares keys, and kinds as "allowed by the pack list" (also T14CS02's decision).
25. Every review runs on Opus at high; the Fable ones are in `autobuild/FABLE_OWED.md`.

Screens: every "Screens for later" row of the spec is in `autobuild/UI_DEFERRED.md` already; no step adds a row (`docs/design/part-60.md` gives them to TUI15). Owner questions: none; which plans get `ledger.core` is a line for
`docs/HUMAN_TODO.md` (T18LS26), and until then no plan has it.
