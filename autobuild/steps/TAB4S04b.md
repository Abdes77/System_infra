# TAB4S04b · From an answer to a test

## Outcome

A written version becomes a test when every limit holds and the test can teach something: a draft of origin `ai` with two versions, started through the gate of track TAB3 and nothing else. What must wait for a staff member waits as a draft; what is forbidden, too small or outdated never starts; a killed process leaves one version and one test.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store,choose,runner,settle,worth}.ts
- packages/server/src/experiments/{gates,policy,locks,errors,kinds}.ts; packages/server-admin/src/experiments/{store,policy}.ts
- packages/experiment-rules/src/policy.ts (`withEngineValues`, `heldTo`); packages/server-admin/test/experiments/propose/stories/home.ts

## Owns

- packages/server-admin/src/experiments/propose/enter.ts, `afterWritten` in runner.ts, the limits shown to the model; the export of `useRefusal` in packages/server/src/experiments/index.ts and in the exact list in packages/server/test/experiments/kinds.test.ts; in packages/server/src/experiments/kinds.ts the comments of `Proposer.prepare`, `TestKind.facts` and `TestKind.amounts` and the type of `Reader.platform`, no other line of code; the rest in home.ts (`testsOf`) and its reading of `experiment_applies` in both homes; the comment of `tickTransaction` in packages/server-admin/src/experiments/store.ts ("for this folder only"), which names propose/ too
- packages/server-admin/test/experiments/propose/{platform-home.ts,platform-stories.test.ts,enter.test.ts}; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `enterProposal(home: ProposalHome, id: string, now: Date): Promise<Proposal>`, called again as often as one likes. In this order, and each stop is saved with its codes:
  1. Before any transaction: `readAiSettings`, `on` false: stays `written`, `ai_off`. `policyOf(kind, { fresh: true })`, off: stays `written`, `switched_off`.
  2. Family `plan` and a list that is not complete: only when `proposer.madeByStaff?.(read, content)` answers true; else `refused`, `plan_not_by_staff`.
  3. `useRefusal(kind, { ref: 'proposal:<id>', content }, limits, missing, read)` with `limits` as they are stored, as `startGate` does (`withEngineValues` is for the engine's own two, step 4), and `missing` = `heldTo({ state: 'running', winner: null, waived: codes }, 'b')`, `codes` = `missingCodes(kind.limits, limits.values, (await kind.currencies?.(read)) ?? [])`, both of `@erp/experiment-rules`: a code is `refused`. **Version `a` is asked the same way** (`heldTo(…, 'a')`, its own ref and content), as the gate asks it, so that nothing is prepared for a proposal the start then refuses; and `read` is `readerOn(authDb('admin'))`, the gate's reader, not `home.read`, which takes calls the gate refuses. **What `facts` and `amounts` read**: for a ref that begins `proposal:` they answer from `content`, because nothing is behind it yet; **for every other ref they read the thing behind it** (the price row, the price at Stripe), and `facts` throws when that differs from `content` in anything a company pays or gets. The gate asks again with the true ref, and a throw is its `fact_missing`. A `facts` that always answered from `content` would let the gate check a text while another price is charged. Write this into the three comments.
  4. The share: `min(5000, test_share_most)` of `withEngineValues(limits)`, which is 2,000 without a value; `worthStarting` with it: `too_few`. **Is there a draft of this proposal already** (`test_id`, else by `key`: a start refused yesterday, a process killed after step 6), its own share is used, and `go: false` leaves the row `written` with those codes and `enter_after` a day later, never `too_few`: else a live draft would hang on a proposal that has none.
  5. `prepare(read, content, id)`; it answers a `ref` only, which is saved. The content is the one that was checked.
  6. One `tickTransaction` (store.ts), here and in step 7: it waits 2 seconds for a lock, `authDb('admin').transaction` without an end. SQLSTATE 55P03, which `ownErrors` turns into `database_failed` with it in the detail, is no refusal: the row stays `written` and is tried a day later. In it: `lockSubject`; `on` of the AI's settings again (`ai_off`); `mayEnter(facts, id, now)`, which leaves this proposal itself out (TAB4S05a), its `off` saved as `switched_off`; **the facts are read with this `tx`**: `factsOf`, `testsOf` and `of` take an optional `tx`, the switch goes through `platformApiIn(tx)`, `current` through `readerOn(tx)` (rule 8: the pool has 4 connections, and four calls at once that each wait for a second one wait for ever); `createPlatformTest(tx, input, { origin: 'ai' })` with `key` = id, version `a` = the proposal's, once `isInUse(kind, { subject, versions: [a] }, readerOn(tx))` says that it is what `current` says now (`b` has no `ref` yet, so `a` alone; false: `refused`, `changed_since`). **A key that is there already answers its old test unchanged**, so the test is read and must be `origin` `ai`, `rev` 1, of this kind and subject, with these two versions (ref and content): else `refused`, `changed_since`. The proposal gets `test_id` and `test_rev` 1 (`home.move` without a state, in this transaction). `move` answers null (it was declined or moved meanwhile): the transaction is undone, so no draft is left, and `enterProposal` ends and starts nothing. The name is made by code from the kind's key and the subject.
  7. `forecastAhead(testId, confirm, now)`; when that of step 4 rests on past figures (`basis` `past`), step 4's is always handed on, without `basis`: 49 ended units give days too, but those were not what the decision rested on. Then one `tickTransaction` with `startPlatformTest(…, by ai, { codes: [], rev }, now, forecast)`; `rev` is the stored `test_rev`, never one read again. A null forecast is handed on as it is: the start answers `no_forecast` after its own checks (TAB4S04a), so an outdated draft still answers `changed_since`.
- What stays `written` and what does not. Stays, with its codes and `enter_after` a day later, until the 30 days are over: `ai_off`, `switched_off`, `open_test`, `rests`, `unanswered`, `subject_busy`, `tests_at_once_most`, `no_forecast` of the start, a lock that was not got in time. `limits_missing` → `waits` with `codes`, `amounts` and, as `test_rev`, the `rev` of its detail. Done → `started`, in the start's own transaction. Every other code → `refused` with it.
- Steps 2, 3, 5 and 6 can be called by TAB4S07b for a `too_few` proposal: one function with who asks and, for staff, what else is written in the transaction of step 6 (the audit row). For staff the AI's `on` is not asked.
- **The 30 days of rest** (decided by the track session) begin also when a winner that was in use was taken back, by staff or by a stop, during the watch or after it: `returnedAt` of `testsOf` is the later of the last end with outcome `returned` and the last `experiment_applies.undone_at` of a test of the subject (`test_id` not null). It stands once, in `proposalReads`, so for both homes; `mayAsk` and `mayEnter` stay as they are. A refused undo leaves `undone_at` null and gives no rest.
- **The type of `Reader.platform`** (the open half of TAB3-R4, autobuild/FINDINGS.md; before the first kind): `PlatformApi` without the seven functions that have a time limit, which `platformApiIn` refuses inside a transaction: `databases_list`, `database_region`, `database_endpoint`, `database_touch`, `dispatch_endpoint`, `assistant_mode`, `personal_switch`. `experiment_off` has none and stays.

## Done when

- the 20 stories of the platform pass on the real database, unchanged, each through `runProposalTick` (platform-stories.test.ts); the home hands `raw` in as the input of the tool call, letter by letter, also when it is no JSON (as plain text it would end after one request, and the stories count two). A kind whose figures are normal needs an ended test of that kind with totals, planted by platform-home.ts in `define`: without one, and without past figures, nothing has a forecast (TAB4S03c, S03d). PS16 kills the pass and lets the **next pass** go on; PS19 lets a pass 30 days later decline
- `the first test of a kind starts by itself`: a share goal, no ended test, `past` by `withPast` (TAB4S03d): one pass from the answer to `running`, by the AI, with days in its forecast; the same kind without `past`: `too_few`, no draft. With `past` and one more thing wrong each (a forbidden limit, a price with an incomplete list, the AI off, a rest, `tests_at_once_most`): what it is without `past`
- `TAB4 attack 8: …` a plan without `madeByStaff`, with false, with true, each with a complete and an incomplete list; `prepare` was called only where it may be; **the list is complete at step 2 and staff take a value out before step 7**: `plan_not_by_staff`, by the start itself
- `TAB4 attack 9: …` between answer and start: a return, another proposal of the subject that waits, testing switched off (also between 5 and 6), **the AI switched off** (before step 1, between 5 and 6, between 6 and 7): nothing starts, the row stays `written`; switched on again, a pass a day later starts it. Killed after the draft, or refused with `tests_at_once_most`, and the figures silent at the next try: still `written`, and started the day after; the staff's limit raised in between: the draft's own share is judged. Eight steps 6 at once on eight subjects all end. Declined between 5 and 6: no draft; between 6 and 7: a draft that nobody can start. The draft replaced by staff between two daily tries (other content, other subject): `changed_since`. The row behind the ref changed after `prepare`, in the same pass and between two tries: `fact_missing`
- the rest, on the platform: a winner taken back by staff after its test ended as `applied`, and one taken back by a stop during the watch: no question and no start for 30 days from `undone_at`, then both; an undo that was refused: no rest. The stand-in kind that is put into use compares `replaces` under the lock of its own thing and throws `changed_since`, as `swapFns` of packages/server-admin/test/experiments/apply-kinds.ts
- `TAB4 attack 11: …` SIGKILL of a real child after `prepare`, after the draft, after the start, and two processes at once: one version made, one test
- a start whose forecast cannot be made leaves the row `written` with `no_forecast`, and the next day it starts; the same for a lock held for longer than 2 seconds at step 6 (no draft then) and at step 7
- no way round the gate: no `platform.experiments` row of origin `ai` ran without `limits_rev`, and the source of propose/ names no state change of a test but these calls
- docs/DECISIONS.md: "without a value the AI gives the new version 20 %" (the gate's words); why refusals before `prepare` use a stand-in ref; what is tried again and when; that the rest begins also with a winner taken back, and why; `pnpm test packages/server-admin/test/experiments packages/server/test/experiments` passes
- the three phases exit 0, with a type case as in packages/server/src/experiments/propose/ask.type-cases.ts (each of the seven functions on `Reader.platform` is an error of the compiler, `experiment_off` is none), and the tests of the packages in the gate (order 1263: no whole `pnpm verify` at this step)

## For the reviewer

Is there any way to a running test of the AI that does not pass `startGate` with the true ref and the true amounts? Is there a `written` row that no pass ever ends?

## Out of scope

- Tenants (TAB4S05c), the staff's `start` (TAB4S07b).

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs needs TAB2 TAB3`
- `node autobuild/steps/tab4-checks.mjs tests --told 'platform' --attacks '5,6,8,9,11' packages/server-admin/test/experiments packages/server/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md 'without a value the AI gives the new version 20 %'`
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
- `node autobuild/steps/tab4-checks.mjs report TAB4S04b 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
