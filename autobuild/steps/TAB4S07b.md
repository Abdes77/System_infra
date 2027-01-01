# TAB4S07b · Staff start a proposal, with what they were shown; the review of the whole path

## Outcome

Staff start a proposal that waits, or one that was too small to be worth it by itself. They confirm exactly the codes and the amounts they were shown; when one of them has changed since, nothing starts and they are shown the new ones. The results now also say who put a version into use. Then a reviewer on the strongest model reads the whole way: a tenant's words to the model and back, and every start of a price or an offer.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/procedures/experiment-proposals.ts; packages/server-admin/src/experiments/propose/{enter,settle,choose}.ts
- packages/server-admin/src/procedures/experiments.ts: `experiments.start` with `confirm` and the detail of a `CONFLICT` as track TAB3 built them; packages/server/src/experiments/gates.ts (`Confirm`, `withConfirmation`, `whatToConfirm`)
- packages/server-admin/src/experiments/results.ts and the tables `experiment_applies` (migrations 4320, 4322)

## Owns

- `start` in `experiments.proposals.decide` (contract and handler); `export` before `movePlatform` and `mustHaveFeature` in packages/server-admin/src/procedures/experiments.ts; `apply` in results.ts; packages/server-admin/test/experiments/propose/decide.test.ts

## Interfaces

- `experiments.proposals.decide({ proposalId, tenantId?, rev, decision: 'start', testId?, testRev?, confirm? })`, `confirm: { codes, rev, amounts }`, all three required as in `experiments.start`. Permission `experiments.manage`. It declares no errors of its own yet: `.errors(experimentConflict({ ...experimentConfirmSchema.partial().shape, ...refusedVersion, proposalRev, testId }))` as `experiments.start` has, the two new members optional, else the detail does not go out.
- **The state is asked before the `rev`.** `refused`, `declined`, `started`, `asking` or `due`: `CONFLICT` with the state as reason, so whoever sends the same yes again after a lost answer hears `started`, not `changed_since`.
- **The detail** of every `CONFLICT` about a draft is `{ codes, rev, amounts, proposalRev, testId }`: what `whatToConfirm` says now (on the platform with `gateTestOf(row, 'platform')` and `gateRun` of store.ts, exported since TAB4S04a), the proposal's own `rev` and its test. It is made here in every case: the engine's own `changed_since` has no detail for a kind without `confirmsMissing`, also for an old `rev`. Without `proposalRev` the next yes would be refused as `changed_since` for ever, because noting new amounts adds one to it.
- `written`: `CONFLICT` with the state as reason; the runner enters it, staff decline it or wait.
- **`waits`**: `testId`, `testRev` and, for a kind with `confirmsMissing`, `confirm` are required; `confirm.rev` equals `testRev`, else `VALIDATION` with the code `other_rev`, as in `experiments.start`. It calls the store's start with origin `staff`, the staff member, `confirm` and a forecast: `forecastAhead`, or the proposal's own without `basis` when its `basis` is `past` (the argument is null by default, and then none would be stored). **Codes and amounts are compared inside the start's transaction in every case**, also when no code is missing any more (`startGate` the amounts that were sent; `proposalForStart`, TAB4S04a, also missing amounts and the codes once none is missing). After `limits_missing` or `changed_since`, codes, amounts and `test_rev` are written on the proposal (`home.move` without a state, after the refused transaction), and `CONFLICT` has the detail. **Is version `a` no longer in use** (`isInUse` false, asked here; a missing detail does not say it), no yes could ever start it: the proposal becomes `refused` with `changed_since`, and the `CONFLICT` has the state `refused` as reason. Another `rev` of the proposal than the stored one answers the same detail.
- **`too_few`** has no draft yet, so it takes two calls. The first, without `testId`: the steps 2, 3, 5 and 6 of `enterProposal`, the proposal gets to `waits` (with `waits_since` now, so its 30 days begin here) and the staff audit row `experiment_proposal:<id>` stands in the transaction of step 6 (for a tenant after it, by `recordTenantMove`: the change is its own and the audit is a table of the platform), and the answer is `{ state: 'waits', rev, testId, testRev, codes, amounts }`, from `whatToConfirm`; nothing runs. Step 6 asks `mayEnter`, not `mayAsk`: the rest of 30 days after `too_few` comes from this proposal and would refuse every one. Another open proposal of the subject: `CONFLICT` with the reason `unanswered`, and nothing is made; `open_test`, `rests` (a test returned or a winner was taken back in the last 30 days, TAB4S04b) and `off` likewise. The second call is that of `waits`. The first call again on a proposal that `waits` by now (no `testId` in it): `CONFLICT` with the detail, and nothing is made; the page goes on with its dialog.
- Origin of the test stays `ai`, so the engine's limits `test_share_most` and `tests_at_once_most` hold also when staff start. The AI's own `on` is not asked: staff may start while it is off.
- With `tenantId`: `mustHaveFeature`, then `lookInto(errors, context, tenantId, 'tests_write')` (its fourth argument is there since TAB3S10a), whose database is the one that is used, no second `opened`; the tenant's start, `recordTenantMove`; `confirm` beside `tenantId` is `VALIDATION` with the code `wrong_home`.
- results.ts: `apply` = `{ by, undone: undone_at !== null }` of the test's row in `experiment_applies` of its home, read beside `proposedOf`, one more statement a page; `applyOf`, which is asked per test today, goes. A refused undo leaves `undone_at` null, so `undone` is false.

## Done when

- decide.test.ts: a waiting price started with what was shown; codes missing, one too many, an old rev: nothing starts, the new detail comes back and, with its `proposalRev`, can be confirmed at once; both homes; two staff at once: one start; the same yes twice: one start and `started`; another price put into use while one waits: `refused`, no circle; a share kind of the platform without `amounts` and a tenant's kind, each from `too_few` to running; a `written` one
- `TAB4 attack 4: …` in four forms: the draft was replaced after the amounts were shown (another rev); the amounts changed under the same rev; the list became complete meanwhile and the amounts are others; and a fourth: it became complete, the amounts are the same and the old codes are sent. Nothing starts in any, by `decide` and by `experiments.start`
- `TAB4 attack 7: …` a `too_few` proposal with three tests of the AI open, and with a share above the staff's limit: refused by the engine's limits though staff start it; a plan nobody of the staff made, with an incomplete list: refused before `prepare`
- a `too_few` proposal of yesterday starts in two calls, also one of day 31 with a pass of the runner between them; beside another open proposal it answers `unanswered`; the first call twice (the second hears the detail), and killed after `prepare`: one version, one draft
- results.test.ts: a version put into use by the AI, by staff, and one taken back later have the sentences `done.appliedAuto`, `done.appliedStaff`, `done.undone`; the case of TAB4M3 there that compares a moved test with a planted one: an apply by staff is planted too, and both say `done.appliedStaff`
- `pnpm test packages/api-contract-admin packages/server-admin/test/{experiments,coverage.test.ts,gate,staff-roles,tenant-access} packages/server-admin/test/overrides/no-record-data.test.ts` and `pnpm kpi:k2 --gate` pass
- docs/DECISIONS.md: "the confirmation carries the amounts" (the gate's words; the spec names codes and rev only); two calls for `too_few`
- the three phases exit 0, and the tests of the packages in the gate (order 1263: no whole `pnpm verify` at this step)

## For the reviewer (Review F, required)

You did not see the work. Read packages/server/src/experiments/propose/, packages/server-admin/src/experiments/propose/ (money.ts too), packages/server-admin/src/procedures/experiment-proposals.ts, results.ts and what it calls, the migrations 4330 and 4331, the added lines in both stores and gates.ts, with the diffs of TAB4S02a, S02b, S03a, S03c, S03d, S04a, S04b, S05a, S05b, S05c, S05d, S05e, S06b, S07a and this step (`git log --oneline --grep '^TAB4S'`), and the files that `Merged by hand:` of TAB4M2.md and TAB4M3.md names. Answer each in a line of the report that begins so, with file and line as evidence:

- `Tenant words:` which words of a tenant reach a request, on which route, for whom; what of them is stored, where, and who reads it; what stays when the tenant is deleted, restored, moved or loses the feature in the middle; can one tenant's turn see another's; can the answer of a model change anything but the text of version `b` and the reason?
- `Price or offer:` can a price or an offer start without exactly the codes and the amounts that were shown?
- `Gate:` is there any start that does not pass `startGate`, or that passes round the proposal's word? Can the past figures a kind gives (TAB4S03d) reach anything but the forecast?
- `Merged by hand:` is each conflict that was settled by hand in isolation, permission or guard code right?
- `Watch:` (TAB4S05e) can a watched winner's test be ended by anybody round its rule, or go on being given after somebody changed by hand what is in use? Its notes are in .tmp/tab4/TAB4S05e-notes.md on this machine; nothing of them goes into a pushed file.
- `Own fault:` plant one of your own (say, a reader kept in module state, or a route that falls back), see a test find it, take it out: what was planted, which test saw it.
- `Model: fable` or `Model: opus`. On opus you write the line for TAB4S07b in autobuild/FABLE_OWED.md.

## Out of scope

- Deciding a running or waiting test (`experiments.decide`, track TAB3); the pages (TAB4S07c).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '4,7' packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/tenant-access packages/server-admin/test/overrides/no-record-data.test.ts`
- `pnpm kpi:k2 --gate`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'the confirmation carries the amounts'`
- `node autobuild/steps/tab4-checks.mjs review-f`
- `pnpm test packages/server-admin --shard=1/2`
- `pnpm test packages/server-admin --shard=2/2`
- `pnpm test apps packages/experiment-rules packages/api-contract-admin`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S07b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
