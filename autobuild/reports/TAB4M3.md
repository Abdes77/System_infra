STATUS: DONE

# TAB4M3: on the merged code of track TAB3

Verify: runs, the session records its end here

needs TAB2 TAB3: answers once bundle 23 is in `main`. Run today it exits 1 with "TAB3 is not merged: the head 3a8c164740… holds no run of TAB3", because that run is archived. The check is not changed and not worked around (autobuild/steps/TAB4-session.md, list 12).

TAB3 head: 3a8c164740f72bb15e0e3f89eca03b853967be36

Condition: read by hand in autobuild/archive/TAB3, because the check cannot read an archived run.
- All 24 building steps of autobuild/archive/TAB3/plan.json are `done` in state.json; TAB3S15 (acceptance) and TAB3S16 (documents) are too. Each report (reports/<step>.md) begins `STATUS: DONE`, and each `<step>.verify.json` has exit 0.
- All 10 planned reviews are `applied` in state.json, each with its file `reports/<step>.review.md`: TAB3S01, S03a, S07, S09d, S10a, S10b, S12, S13, S14a, S14b.
- The guard (S02a to S06b) passed reports/TAB3S07.review.md. The way into use and back passed reports/TAB3S14a.review.md and reports/TAB3S14b.review.md; the merge of `main` after them reports/TAB3S14c.review.md; the contract changes reports/TAB3CONTRACT.review.md. The comparison of amounts passed reports/TAB3S09d.review.md.
- Dropped reviews: none, so nobody had to make up for one. The other 14 building steps planned no review of their own.

Merged files: the 23 conflicts with what was kept are the table of autobuild/reports/TAB4-merge-TAB3.md. Cases that prove them, green in the table of the gate below or, where a row says so, in that report:

| Conflict | Proven by |
| --- | --- |
| api-contract-admin `contract.ts`, `index.ts`, its test | packages/api-contract-admin/test/contract.test.ts (23 procedures) |
| server-admin `procedures/{experiments,index}.ts`, `audit.ts`, the gate, override and permission tests | packages/server-admin/test/experiments/permissions.test.ts; test/{gate/gate,overrides/no-record-data,tenant-access/logged}.test.ts (run by the merge, see its report) |
| `fleet/alert-rules.ts` and both counts | test/fleet/alert-rules.test.ts; test/lifecycle/alert-rules.test.ts (run by the merge) |
| `tenant-tables.test.ts`, `experiments-functions.test.ts` | themselves (`pnpm test packages/db/test`) |
| `server-admin/src/experiments/index.ts`, `server/src/experiments/index.ts` | packages/server/test/experiments/kinds.test.ts (exact list of exports), typecheck |
| `isolation/experiments.test.ts` | itself: six tables (run by the merge; `pnpm kpi:k1` today) |
| `export-delete.test.ts` | itself (run by the merge) |
| docs/{ARCHITECTURE,DECISIONS,KPI_LOG}.md | logged.test.ts compares the table of ARCHITECTURE.md; the count of lines below |

No line of a side was lost. The 42 files both sides changed were counted again, line by line, in base 6e466b920, both parents and ace4942e0c. What is missing is only counts, titles, rows and comments that now name both sides, the signature of `lookInto`, and our reading in autobuild/kpi.json (theirs by rule). The files only TAB3 changed are equal to its head. Of those only we changed, two differ: propose/prompt.ts and first-test.test.ts, both named in the merge report.

Merged by hand: of isolation, permission or guard code
- packages/server-admin/src/procedures/experiments.ts (`lookInto`), packages/server-admin/src/procedures/index.ts, packages/server-admin/src/audit.ts
- packages/api-contract-admin/src/contract.ts, packages/api-contract-admin/test/contract.test.ts
- packages/server-admin/test/experiments/permissions.test.ts, packages/server-admin/test/gate/gate.test.ts, packages/server-admin/test/overrides/no-record-data.test.ts, packages/server-admin/test/tenant-access/logged.test.ts, packages/server-admin/test/export-delete/export-delete.test.ts
- packages/server/test/isolation/experiments.test.ts, packages/db/test/tenant-tables.test.ts, packages/db/test/experiments-functions.test.ts
- docs/ARCHITECTURE.md (the table of who opens a tenant)
- after the merge commit, in ae4cfa7d59: packages/server/test/isolation/experiments-guard.test.ts, packages/server/src/automations/exceptions.json

Frozen: docs/contracts/configuration.md, docs/contracts/permissions.md, docs/contracts/tenancy.md, packages/blocks/test/contract/hooks.test.tsx, packages/config/test/contract/helpers.ts, packages/db/test/contract/platform-api.test.ts. All came with TAB3's head (with `main` in it) and are equal to it; this track changed none.

## What this step changed

- packages/server-admin/test/experiments/results.test.ts: new case, both homes, `tell a test that the engine moves the same way as the planted one: it waits, comes into use, is watched to its end`. The watch leaves the winner to staff, staff apply it, the watch ends it after 14 days. At each of the three stages the whole row (state, lines, leads) equals that of a planted test. Helpers of the file take the tenant as an argument; no existing case changed.
- packages/server-admin/test/experiments/propose/start-by-ai.test.ts, new: a start by the AI with `{ codes: [], rev }` passes with a complete list; with a missing value it hears `limits_missing` with `{ codes, rev, amounts }` and nothing starts; version `a` has to be what `current` says now.
- The small points of autobuild/reports/TAB4-merge-TAB3.review.md:
  1. `Merged by hand:` of the merge report has the two files of the repair commit; so has the list above.
  2. docs/DECISIONS.md: a line for the exception of propose/ask.ts, with D8 of docs/design/part-44.md.
  3. The order is 1298 in the line of the merge and in the merge report. Order 1298 names head 3a8c164740 as finished; 1292 only gives the track to chain F.
  4. Attack 30: the sentence is reworded. The case shows `keep` by the kind of the table; no row of a proposal is planted. I planted none.
  5. Done: first-test.test.ts runs the tenant's job with all its steps. All its cases pass, no assertion changed.
  6. results.ts: the comment says what is true now. result-text.ts keeps its own `WATCH_DAYS`: TAB3 defines it in packages/experiment-rules/src/constants.ts but does not export it from the package, and files of TAB3 are not changed here. The case against `nextMove` in result-text.test.ts guards it.
- docs/DECISIONS.md: a line that the head was taken before TAB3 is in `main`, and by which rule.

Our code reaches no start and no apply: no file of propose/ in either package, nor results.ts or experiment-proposals.ts, names a function that creates, starts, stops, applies or takes back a test (searched).

## Commands of the gate

| Command | Exit | Result |
| --- | --- | --- |
| `tab4-checks.mjs needs TAB2 TAB3` | 1 | see the top |
| `pnpm db:migrate`, `--target test`, `--target split` | 0, 0, 0 | 0 files left to apply |
| `tab4-checks.mjs tests packages/server/test/experiments` | 0 | 887 tests |
| `tab4-checks.mjs tests packages/server-admin/test/experiments` | 0 | 1,738 tests |
| `tab4-checks.mjs tests packages/server-admin/test/fleet packages/db/test packages/experiment-rules packages/api-contract-admin` | 0 | 6,439 tests |
| `pnpm kpi:k1 --gate` | 0 | 0 leaks; 5,074 cases; tables 169 of 169, procedures 369 of 369, jobs 85 of 85 |
| `node tools/checks/frozen.mjs --reviewed` | 0 | 54 files |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | 0, 0, 0 | |
| `tab4-checks.mjs verified TAB4M3` | not run | the session's |

The test command of the gate ran in three parts, not as one. My first typecheck was red by a type in my own new test code; it is repaired, and the line above is the run after it.

Plan changes needed:

**General.** TAB3S09d is in the merged code. It is no function of its own but lines inside `startGate` (packages/server/src/experiments/gates.ts), with three private helpers: `toConfirm(kind, test, codes, read)` gives `{ codes, rev, amounts }`, `isAsShown(sent, detail)` compares the amounts as `canonicalJson`, `areConfirmed(sent, detail)` compares the codes as a set. Its code is `changed_since`, its detail `{ codes, rev, amounts }` with `amounts` `{ a: { lowMinor, highMinor, currency }, b: … }`. `codes` is empty when only the amounts differ. It compares amounts of staff whenever they were sent. It says yes when none were sent, and does not look at the codes once none is missing. Other amounts while a code IS missing are `limits_missing` with the same detail.

- **TAB4S04a**
  - Strike "Is TAB3S09d in the merged code": it is. Export `isAsShown` and `areConfirmed` by these names and call them. `isAsShown` answers yes when `amounts` is missing, so the check for missing amounts has to come first, as the brief says.
  - `whatToConfirm` is `missingOf` and `toConfirm`, both private there. `withConfirmation` holds the same three lines: let it call `whatToConfirm`, so that no second copy stands.
  - The exact list of exports to extend is in packages/server/test/experiments/gates.test.ts, the case `answer the same outside a software test, and have no other way in`.
  - `proposalForStart` goes after `startMove(...)` and after the check `openTestIdOf`: the refusal of the gate is thrown by `startMove`, not by `startGate`.
  - The last "Done when" for `Findings:` is the form "with it": TAB3S09d closed the gap for a test without a proposal when amounts are sent.
- **TAB4S04b**
  - Step 3: give `useRefusal` the limits as they are stored, as `startGate` does. `withEngineValues` is only for the two limits of the engine (step 4, `test_share_most`); `kind.limits` names neither.
  - Step 3: `missing` is `heldTo({ state: 'running', winner: null, waived: codes }, 'b')` with `codes = missingCodes(kind.limits, limits.values, await kind.currencies?.(read) ?? [])`; both are exported by `@erp/experiment-rules`. `missingOf` of gates.ts is private.
  - Step 6: compare version `a` with `isInUse(kind, { subject, versions }, readerOn(tx))`, which is exported, and not with a comparison of its own. Version `b` of a proposal has `ref` null, so hand in version `a` alone.
  - Steps 6 and 7: `authDb('admin').transaction` waits for a lock without an end. `tickTransaction` of store.ts waits 2 seconds (SQLSTATE 55P03); its comment says "for this folder only", so name propose/ there. Such a failure is no refusal: the row stays `written` and is tried a day later.
  - `readerOn(tx)` refuses the seven functions of `PlatformApi` that have a time limit (finding TAB3-R4): a kind whose `current` or `facts` calls one is `fact_missing` at a start. FINDINGS gives TAB4 the open half: a type of `Reader.platform` without the seven, before the first kind. No brief names it; here is its place. `experiment_off`, which step 6 asks, has no limit and works.
  - To decide: `testsOf.returnedAt` counts tests with outcome `returned` only. Since TAB3 staff can take a winner back after its test ended, and a stop of a watched test takes it back with another outcome; neither gives the 30 days of rest. `experiment_applies.undone_at` says it.
- **TAB4S05c**
  - Names and signatures hold. Both calls fit: `proposalForStart` in the function `commitMove` is given (it runs in `validate`), `proposalStarted(tx, …)` in its `write(tx)`, which may be asynchronous.
  - `gateRun` of tenant-store.ts is private and stays so: `run` is at hand in `startTenantTest`.
  - The account is `accountOpen` of `@erp/jobs`; `isAccountOpen` is the field of `TenantNow`. `billing_state` answers the stage too, so it takes the place of `billing_stage` in `tenantNow`; no second read.
  - `startMove` throws the gate's refusal in the tenant's start too, so `proposalForStart` goes after it, not only after `startGate`.
  - `jobFeatures(features, billing)` takes the answer of `billing_state` itself; `tenantNow` asks `billing_stage` today.
- **TAB4S05e**
  - `endOverChange` is no function to import. It is a member of `WatchMoves` (watch-input.ts) that each home fills (server-admin watch.ts, server tenant-watch.ts), for a test that runs. `endOverHand` (apply-fns.ts) is the one for a watched winner; it is asked today by `endApplied` and `endTenantApplied` only.
  - Add to "Read": packages/server/src/experiments/{moves,tenant-applies}.ts and packages/server-admin/src/experiments/{applies,alerts}.ts.
  - Findings TAB3-R1, R2 and R3 of autobuild/FINDINGS.md touch the same lines. By R3 a kind whose `current` words an applied version differently ends with `undo_blocked` at the end of the watch. The comment of `TestKind.current` ("What is in use now.") does not say so; it should, and TAB5, TAB6 and part 44 need a case each.
- **TAB4S07b**
  - Strike "with TAB3S09d's comparison where it is there": it is there. Ours on top are the missing amounts and the codes once none is missing.
  - A missing detail does NOT mean that version `a` is no longer in use. For a kind without `confirmsMissing` every `changed_since` has none, also that of an old `rev`. Decide by `isInUse` alone, and take the detail from `whatToConfirm` in every case.
  - `experiments.proposals.decide` declares no errors of its own: give it `.errors(experimentConflict({ ...experimentConfirmSchema.partial().shape, ...refusedVersion, proposalRev, testId }))` as `experiments.start` has, with both new members optional.
  - Existing codes to use again: `confirm.rev` other than `testRev` is `other_rev`, `confirm` beside `tenantId` is `wrong_home`.
  - `whatToConfirm` needs `gateTestOf(row, 'platform')`, which is exported, and a run, whose maker `gateRun` is private in packages/server-admin/src/experiments/store.ts: export it there or add one function there that answers the detail of a draft. store.ts is not under "Owns".
  - results.ts: `applyOf` is the place, and it is asked per test today; one statement a page means reading beside `proposedOf`. A refused undo (`undo_refused_at`) leaves `undone_at` null, so `undone` is false then, which is right.
- **TAB4S07c**
  - After `changed_since` the list of codes may be empty while the amounts differ: the dialog needs a text for that, shows the amounts anew and sends `codes: []` back.
  - Every member of the detail is optional in the contract: without `amounts` the dialog cannot ask again; it closes and reads the row again.
  - `experiments.decide`, `undo`, `applies.list`, `kinds.*` and `limits.*` exist now and stay out of scope.
- **TAB4S08a**
  - Strike "TAB4S04a or TAB3S09d": for the amounts it is TAB3S09d in `startGate`, for the old codes with a complete list TAB4S04a alone. With the amounts as shown and old codes, `startGate` by itself starts.
  - The kinds of the run need a limit for `use` and for each act (else `no_guard`), `amounts` with whole numbers and a currency (else a plain error, not a refusal), and a version `a` that equals `current` in `ref` and content.
  - Save the lists through `saveLimits`, which checks the values and adds the revision. `Child` and `Pool` in tools/kpi/experiments.mjs are not exported.

**`ApplyFns.apply` with `replaces`** (TAB3S14a): no brief of ours calls `apply`, so none changes. `replaces` is version `a` of the test, null without one. The stand-in kinds of TAB4S04b and S05c that are put into use, and the kinds of TAB5, TAB6, TWS6, compare it under the lock of their own thing and throw `changed_since`; `swapFns` in packages/server-admin/test/experiments/apply-kinds.ts is the model.

**Must `current` answer a version as it was applied?** A start of a proposal does not depend on it. It depends on `current` answering the same `ref` and content at the question, at the draft and at the start, because version `a` is taken from `current` each time (case `needs version a as the kind says it now, and not as somebody applied it`). The end of the watch does depend on it (docs/ARCHITECTURE.md, "When a watch may end").

For later steps:
- start-by-ai.test.ts shows the call of the AI; platformSide, gateKind and saveList of packages/server-admin/test/experiments/gate-sides.ts make such a kind in a few lines.
- packages/server-admin/test/experiments/into-use-homes.ts moves a test to its end with the real engine in both homes, with a clock handed in.

Settled details:
- The real test has the scenario of the planted one on earlier days (looked at on day 12, applied on day 13, ended on day 27), because day 0 is 28 days ago and the end has to lie in the past.

Findings:
- Low, TAB3: `WATCH_DAYS` is not exported by `@erp/experiment-rules`, so the 14 days stand twice, guarded by a case. One line in its index.ts would end that.
- None else in TAB2, TAB3 or `main`.

Rule 14: nothing generic was written; searched in the repository only, and the homes, kinds and figures of TAB3's tests are used.

Deviations: the `needs` check is red for the reason at the top. The gate's tests ran in three parts.

Skipped: none.
