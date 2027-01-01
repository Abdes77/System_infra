# TAB4S04a · The proposal has a word in every start, and in its own end

## Outcome

A test that came from a proposal starts only while its proposal allows it, whoever starts it and by whatever way: not after it was declined, not by the AI when the AI is switched off or nobody could say how long it takes, and not by staff on other amounts than they were shown. A proposal that waits 30 days is declined, and never a running test with it.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,settings,runner}.ts
- packages/server/src/experiments/{gates,locks,errors}.ts, in gates.ts above all `toConfirm`, `isAsShown`, `areConfirmed`, `startGate`: since TAB3S09d it compares amounts that were sent also when no code is missing, but `isAsShown` says yes when none were sent, and codes are not compared then
- packages/server-admin/src/experiments/store.ts: `startPlatformTest` and its comment: after a refusal the caller's transaction can go on

## Owns

- packages/server-admin/src/experiments/propose/settle.ts; the 30-day function of runner.ts; the decline in packages/server-admin/src/procedures/experiment-proposals.ts, which now calls this one
- small additions to files of TAB1 and TAB3, named in the report: two lines in `startPlatformTest`, `export` before `gateRun` there (private today; the first call of TAB4S07b needs it for `whatToConfirm`), up to three exports in gates.ts: `whatToConfirm` and the two comparisons of TAB3S09d (and in the list of its names in packages/server/test/experiments/gates.test.ts), two codes in the comment of errors.ts; `whatToConfirm` and what `server-admin` needs of it in packages/server/src/experiments/index.ts and in the exact list in packages/server/test/experiments/kinds.test.ts
- packages/server-admin/test/experiments/propose/settle.test.ts; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `whatToConfirm(test: GateTest, run: GateRun): Promise<{ codes; rev; amounts }>`, exported from gates.ts: what `limits_missing` would show of this draft now, also when no code is missing. It calls the functions that are there; no arithmetic of your own. **For a kind without `confirmsMissing`** (most kinds and every tenant's) it answers `{ codes: [], rev, amounts: {} }` before it calls anything: `toConfirm` throws for a kind without `amounts`. It then needs no `run`, which is optional for that reason. **Is TAB3S09d in the merged code** (TAB4M3 says so under `Plan changes needed:`), its comparison is exported and called here, never written again.
- `proposalForStart(tx, row, { by, confirm, forecast, run }): Promise<Proposal | null>`, called in `startPlatformTest` after the gate has answered yes and **before anything is written**, because a caller's transaction may go on after a refusal. It locks the proposal of this test (the last lock of the start), found by `test_id`, **else by its id = the test's `key`**: a tenant's draft is committed before its `test_id` is noted. None found, `origin` `ai` and a `key` that is an id (`isTestId`): `proposal_declined`, because only a proposal gives such a key. None found otherwise: null, nothing else happens, so no other test of the engine changes. Else, in this order:
  - `refused` or `declined`: `ExperimentError('proposal_declined')`
  - `by` is not staff: `on` of the AI's settings is false: `ai_off`; `forecast` is null: `no_forecast`; family `plan`, `limits.complete` of `run.policy('share')` false and `madeByStaff` (read with `run.read`) not true: `plan_not_by_staff`. The gate does not ask this: `plan` has `confirmsMissing` false, so it waives a value that staff removed after the check of TAB4S04b, which they may while no test is open
  - `by` is staff and the kind has `confirmsMissing`: `confirm.codes` (as a set) **and** `confirm.amounts` (as `canonicalJson`) equal those of `whatToConfirm`, **in every case**, also when no code is missing any more: codes that were shown and are no longer missing are not what was confirmed. This check for missing amounts comes first. Amounts missing, or one of the two different: `changed_since` with `{ codes, rev, amounts }` of now as its detail. With TAB3S09d the amounts that were sent are compared there; what stays ours, for tests with a proposal: a start of staff **without** `confirm.amounts` is refused, and the codes are compared also when none is missing
- `proposalStarted(tx, proposal, now)`, the last statement of the start, `home.move` with `state` and that `tx`: `written` or `waits` → `started`; it notes `test_id` when it is still empty. A `too_few` one has no test, so it never comes here (TAB4S04b, step 4). When it changes no row it throws, in both homes, so the start is undone.
- So `experiments.start` of the staff cannot go round it either, and a waiting proposal whose draft staff started is `started`, not waiting. Staff may start while the AI is switched off, and without a forecast, as with every other test.
- `declineProposal(home, id, by, now, { rev?, tx? } = {})`: by staff (with `decidedBy`, and with the `tx` of the procedure, in which its audit row is written) or after 30 days: lock the test's row, found by `test_id`, else by `key` = the proposal's id, then the proposal; only a test in `draft`, or none, lets it become `declined`; when the test has left `draft` it becomes `started`. `stopPlatformTest` is never called. The tidying of the runner does it for what `home.expired` answers: `written` 30 days after `at`, `waits` 30 days after `waits_since`; every pass, not once a day.

## Done when

- settle.test.ts, on the real database, each through the store's own start: every line above with a proposal and without one; a refused start in a transaction that goes on and commits: the test is still a draft; a proposal found by the test's `key` alone; `origin` `ai` with an id as `key` and no proposal is refused, one without a `key` (as the suites of TAB1 to TAB3 start them) is not
- `TAB4 attack 5: …` a declined proposal and `experiments.start` at the same moment, 20 times: never a running test of a declined proposal
- `TAB4 attack 6: …` the draft started by staff, by another way, on day 5; day 31: the test runs on, also when a winner is in use; a `too_few` proposal of day 31 that gets to `waits` is still there after the next pass and is declined 30 days later
- amounts X were shown with a code missing; staff complete the list. The amounts become Y, and a start with X; the amounts stay X, and a start with X and the old code; X without amounts: `changed_since` with what holds now by the store; by the procedure `experiments.start` too when `confirm` is left out, while a `confirm` without `amounts` is `VALIDATION` there (TAB3S10a); then with that: it starts
- the suites of TAB1, TAB2 and TAB3 pass unchanged: `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`
- docs/DECISIONS.md: "the proposal is asked before the first write of a start" (the gate's words) and why, its codes, and that it holds for tests with a proposal only
- the three phases exit 0, and the tests of the packages in the gate (order 1263: no whole `pnpm verify` at this step); without TAB3S09d a line `Findings:` says that for a test of the staff without a proposal `startGate` starts on other amounts once the list has become complete, for the owner of gates.ts; with it, `Findings:` says who closed it

## For the reviewer

Is there a start that writes before the proposal was asked? Can a proposal be declined and its test run? Does the lock order of the common page hold in every path?

## Out of scope

- Making the draft (TAB4S04b); a tenant's proposals (TAB4S05c); the staff's `start` of a proposal (TAB4S07b).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '5,6' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'the proposal is asked before the first write of a start'`
- `pnpm test packages/server --shard=1/6`
- `pnpm test packages/server --shard=2/6`
- `pnpm test packages/server --shard=3/6`
- `pnpm test packages/server --shard=4/6`
- `pnpm test packages/server --shard=5/6`
- `pnpm test packages/server --shard=6/6`
- `pnpm test packages/server-admin --shard=1/2`
- `pnpm test packages/server-admin --shard=2/2`
- `pnpm test apps packages/experiment-rules packages/api-contract-admin`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S04a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
