# TAB4S04b · From an answer to a test

## Outcome

A written version becomes a test when every limit holds and the test can teach something: a draft of origin `ai` with two versions, started through the gate of track TAB3 and nothing else. What must wait for a staff member waits as a draft; what is forbidden, too small or outdated never starts; a killed process leaves one version and one test.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,choose,runner,settle,worth}.ts
- packages/server/src/experiments/{gates,policy,locks,errors,kinds}.ts; packages/server-admin/src/experiments/{store,policy}.ts
- packages/experiment-rules/src/policy.ts (`withEngineValues`, `heldTo`); packages/server-admin/test/experiments/propose/stories/home.ts

## Owns

- packages/server-admin/src/experiments/propose/enter.ts, `afterWritten` in runner.ts, the limits shown to the model
- packages/server-admin/test/experiments/propose/{platform-home.ts,platform-stories.test.ts,enter.test.ts}; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `enterProposal(home: ProposalHome, id: string, now: Date): Promise<Proposal>`, called again as often as one likes. In this order, and each stop is saved with its codes:
  1. Before any transaction: `readAiSettings`, `on` false: stays `written`, `ai_off`. `policyOf(kind, { fresh: true })`, off: stays `written`, `switched_off`.
  2. Family `plan` and a list that is not complete: only when `proposer.madeByStaff?.(read, content)` answers true; else `refused`, `plan_not_by_staff`.
  3. `useRefusal(kind, { ref: 'proposal:<id>', content }, limits, missing, read)` with `limits` through `withEngineValues`, `missing` as `startGate` works it out: a code is `refused`. A kind's `facts` must answer from `content` alone; the gate asks again with the true ref. Write that rule into the comment of `Proposer.prepare`.
  4. The share: `min(5000, test_share_most)`, which is 2,000 without a value; `worthStarting` with it: `too_few`.
  5. `prepare(read, content, id)`; it answers a `ref` only, which is saved. The content is the one that was checked.
  6. One transaction: `lockSubject`; `on` of the AI's settings again (`ai_off`); `mayEnter(facts, id, now)`, which leaves this proposal itself out (TAB4S05a); `createPlatformTest(tx, input, { origin: 'ai' })` with `key` = id, version `a` = what `current` says now (another than the proposal's: `refused`, `changed_since`); the proposal gets `test_id` (`home.move` without a state, in this transaction). The name is made by code from the kind's key and the subject.
  7. `forecastAhead(testId, confirm, now)`, then one transaction with `startPlatformTest(…, by ai, { codes: [], rev }, now, forecast)`. A null forecast is handed on as it is: the start answers `no_forecast` after its own checks (TAB4S04a), so an outdated draft still answers `changed_since`.
- What stays `written` and what does not. Stays, with its codes and `enter_after` a day later, until the 30 days are over: `ai_off`, `switched_off`, `open_test`, `rests`, `unanswered`, `subject_busy`, `tests_at_once_most`, `no_forecast` of the start. `limits_missing` → `waits` with `codes`, `amounts` and, as `test_rev`, the `rev` of its detail. Done → `started`, in the start's own transaction. Every other code → `refused` with it.
- Steps 2, 3, 5 and 6 can be called by TAB4S07b for a `too_few` proposal: one function with who asks and, for staff, what else is written in the transaction of step 6 (the audit row). For staff the AI's `on` is not asked.

## Done when

- the 20 stories of the platform pass on the real database, unchanged, each through `runProposalTick` (platform-stories.test.ts). PS16 kills the pass and lets the **next pass** go on; PS19 lets a pass 30 days later decline
- `TAB4 attack 8: …` a plan without `madeByStaff`, with false, with true, each with a complete and an incomplete list; `prepare` was called only where it may be
- `TAB4 attack 9: …` between answer and start: a return, another proposal of the subject that waits, testing switched off, **the AI switched off** (before step 1, between 5 and 6, between 6 and 7): nothing starts, the row stays `written`; switched on again, a pass a day later starts it
- `TAB4 attack 11: …` SIGKILL of a real child after `prepare`, after the draft, after the start, and two processes at once: one version made, one test
- a start whose forecast cannot be made leaves the row `written` with `no_forecast`, and the next day it starts
- no way round the gate: no `platform.experiments` row of origin `ai` ran without `limits_rev`, and the source of propose/ names no state change of a test but these calls
- docs/DECISIONS.md: 20 % without a value; why refusals before `prepare` use a stand-in ref; what is tried again and when; `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

Is there any way to a running test of the AI that does not pass `startGate` with the true ref and the true amounts? Is there a `written` row that no pass ever ends?

## Out of scope

- Tenants (TAB4S05c), the staff's `start` (TAB4S07b).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --told 'platform' --attacks '5,6,8,9,11' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S04b`
- `node autobuild/steps/tab4-checks.mjs report TAB4S04b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
