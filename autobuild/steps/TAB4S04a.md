# TAB4S04a · The proposal has a word in every start, and in its own end

## Outcome

A test that came from a proposal starts only while its proposal allows it, whoever starts it and by whatever way: not after it was declined, not by the AI when the AI is switched off or nobody could say how long it takes, and not by staff on other amounts than they were shown. A proposal that waits 30 days is declined, and never a running test with it.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,settings,runner}.ts
- packages/server/src/experiments/{gates,locks,errors}.ts, in gates.ts above all `toConfirm`, `isConfirmed`, `startGate`: with no code missing it does **not** look at `confirm`
- packages/server-admin/src/experiments/store.ts: `startPlatformTest` and its comment: after a refusal the caller's transaction can go on

## Owns

- packages/server-admin/src/experiments/propose/settle.ts; the 30-day function of runner.ts; the decline in packages/server-admin/src/procedures/experiment-proposals.ts, which now calls this one
- small additions to files of TAB1 and TAB3, named in the report: two lines in `startPlatformTest`, one export in gates.ts, two codes in the comment of errors.ts
- packages/server-admin/test/experiments/propose/settle.test.ts; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `whatToConfirm(test: GateTest, run: GateRun): Promise<{ codes; rev; amounts }>`, exported from gates.ts: what `limits_missing` would show of this draft now, also when no code is missing. It calls the functions that are there; no arithmetic of your own.
- `proposalForStart(tx, row, { by, confirm, forecast, run }): Promise<Proposal | null>`, called in `startPlatformTest` after the gate has answered yes and **before anything is written**, because a caller's transaction may go on after a refusal. It locks the proposal of this test (the last lock of the start). No proposal: null, nothing else happens, so no other test of the engine changes. Else, in this order:
  - `refused` or `declined`: `ExperimentError('proposal_declined')`
  - `by` is the AI: `on` of the AI's settings is false: `ai_off`; `forecast` is null: `no_forecast`
  - `by` is staff and the kind has `confirmsMissing`: `confirm.amounts` has to equal the amounts of `whatToConfirm` (compared as `canonicalJson`), **in every case**, also when no code is missing any more; missing or different: `changed_since` with `{ codes, rev, amounts }` of now as its detail
- `proposalStarted(tx, proposal, now)`, the last statement of the start, `home.move` with `state` and that `tx`: `written` or `waits` → `started`. A `too_few` one has no test, so it never comes here.
- So `experiments.start` of the staff cannot go round it either, and a waiting proposal whose draft staff started is `started`, not waiting. Staff may start while the AI is switched off, and without a forecast, as with every other test.
- `declineProposal(home, id, by, now, { rev?, tx? } = {})`: by staff (with `decidedBy`, and with the `tx` of the procedure, in which its audit row is written) or after 30 days: lock the test's row, then the proposal; only a test in `draft`, or none, lets it become `declined`; when the test has left `draft` it becomes `started`. `stopPlatformTest` is never called. The tidying of the runner does it for what `home.expired` answers: `written` 30 days after `at`, `waits` 30 days after `waits_since`; every pass, not once a day.

## Done when

- settle.test.ts, on the real database, each through the store's own start: every line above with a proposal and without one; a refused start in a transaction that goes on and commits: the test is still a draft
- `TAB4 attack 5: …` a declined proposal and `experiments.start` at the same moment, 20 times: never a running test of a declined proposal
- `TAB4 attack 6: …` the draft started by staff, by another way, on day 5; day 31: the test runs on, also when a winner is in use; a `too_few` proposal of day 31 that gets to `waits` is still there after the next pass and is declined 30 days later
- amounts X were shown with a code missing; staff complete the list and the amounts become Y; a start with X confirmed: `changed_since` with Y, by the procedure `experiments.start` too; then with Y: it starts
- the suites of TAB1, TAB2 and TAB3 pass unchanged: `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`
- docs/DECISIONS.md: the added check in the start, its codes, why it stands before the first write, and that it holds for tests with a proposal only
- the three phases and one full `pnpm verify` exit 0; a line `Findings:` says that for a test of the staff without a proposal `startGate` starts on other amounts once the list has become complete, for the owner of gates.ts

## For the reviewer

Is there a start that writes before the proposal was asked? Can a proposal be declined and its test run? Does the lock order of the common page hold in every path?

## Out of scope

- Making the draft (TAB4S04b); a tenant's proposals (TAB4S05c); the staff's `start` of a proposal (TAB4S07b).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --attacks '5,6' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S04a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S04a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
