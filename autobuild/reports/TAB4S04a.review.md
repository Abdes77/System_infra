# TAB4S04a: review

Read: the brief, the common page, the diff of the step (it equals the working tree), and around it both stores, home.ts, settings.ts, runner.ts, policy.ts, gates.ts, moves.ts, the two procedure files and the migrations 4330 and 4332. I did not see the work. By order nothing was run and nothing was changed but this file. What is said of runs below is read from the builder's logs.

## Findings

MUST: none.

SHOULD:

1. packages/server-admin/test/experiments/propose/settle.test.ts, the 20 rounds of `TAB4 attack 5` ("by the staff API"). Each round checks that exactly one of the two calls won, but not which. A start reads the draft and its forecast before its transaction, so the decline may win every round, and the log would not show it. The order "decline first" has its own fixed case (`a start that waits for a decline under way`). The order "start first" has none: `waits for the row of the test before it takes its own` only holds the row and changes nothing, and `is started when its test has left the draft` has no second transaction.
   Missing case: a start that has written and not committed, a decline with the `rev` read before, then the commit. Expected: null from `declineProposal`, the proposal `started`, the test `running`, `decided_by` empty.
   Repair: that case with `side.whileHeld`, whose `work` is `startIn(tx, one.testId)` and whose `call` is `give(one.id, { rev })`. The code does this correctly by reading; only the proof is missing.

NOTE, nothing to do in this step:

2. packages/server-admin/src/experiments/propose/settle.ts:29-43, `proposalBy`: a one-line select beside the private `select` of propose/store.ts:29. It is needed for the lock and for `test_id`, and holds no rule. The brief allowed a member of `ProposalHome` for it; no second copy of behaviour.
3. settle.ts:127-130: the proposal is found by the test's `key` whatever the `origin` of the test is, as the brief says. `experiments.create` takes a `key` from staff, so a test of the staff that was given the id of a proposal counts as that proposal's. It is then held to more, never to less. TAB4S04b compares origin, kind, subject and versions when it enters; that is the right place.
4. Seen in the logs: the three phases, the words and the attacks exit 0, and the parts 1 to 5 of packages/server exit 0. Part 6, both parts of packages/server-admin and the last suite had not ended when I read. The report of the step has to hold their lines.

## The questions

- **A start that writes before the proposal was asked?** No. store.ts, `startPlatformTest`: the two locks, `startQuestion`, `startGate`, `startMove` (pure) and `openTestIdOf` only read. `proposalForStart` comes next, and `update` and `record` after it. `proposalForStart` itself only selects. `forecastAhead` reads, and the staff audit row comes after the move. The helper `refused` of settle.test.ts catches the refusal in a transaction that goes on, commits another row, and compares the test, its events, its audit rows and the proposal. `startPlatformTest` has one caller in `src`, `experiments.start`, and no other code sets a platform test to `running`.
- **Can a proposal be declined and its test run?** No. Both sides lock the test's row first, then the proposal.
  - Decline first: the start waits, reads `declined` under the lock and refuses, also when it finds the proposal by `key` alone.
  - Start first: the decline waits for the test, then sees another `rev` and writes nothing, or sees a test that left `draft` and never writes `declined`.
  - A draft that appears between the two looks is caught by the second `testOf`. One that is committed later is refused at its start, by its `key`.
  - `stopPlatformTest` is not called. After 30 days the same function runs with the `rev` that was read, so a proposal that moved on is left alone.
- **Lock order of rule 8?** It holds in every path.
  - Start: subject, test, the rows of the list (the gate takes them with `update` or `share`), proposal last. `run.policy('share')` after the proposal's lock asks for the same rows that the gate locked in this transaction, so it waits for nobody. When a kind has no row there is nothing to lock.
  - Decline: test, proposal. The second look at the test takes no lock, which is why it answers null instead of locking late.
  - `home.move` locks the proposal alone, and there is no foreign key from it to the test.
  - The AI's settings are read without a lock, so the row that the reservations hold is not waited for. No path takes a second connection: every call gets `tx`, and `home.get` comes after the transaction.
- **A second copy of a rule of gates.ts?** No. `isAsShown`, `areConfirmed` and `whatToConfirm` are imported, and `withConfirmation` calls `whatToConfirm` in place of its own three lines. The check that the amounts are there, and the one for a plan with an incomplete list, are not in the gate and are asked for by the brief.
- **A start by staff with other amounts or codes than shown, or without amounts?** None passes for a kind that confirms. While codes are missing the gate compares both, and `mustBeConfirmed` asks that the amounts are there. With a complete list `mustBeConfirmed` compares amounts and codes, where the gate would let old codes, or no amounts, pass. Another `rev` ends in `startQuestion`. Other amounts, old codes and missing amounts each have a case by the store; by `experiments.start` there are cases for old codes, for no `confirm` and for a `confirm` without amounts. Other amounts go through the same function there. A kind that confirms nothing is asked for the `rev` only, as the brief says.
- **Does a test of the engine WITHOUT a proposal behave differently?** One sort only, and by the brief: `origin` `ai` with an id as `key` is refused with `proposal_declined`. No older suite starts such a test (looked for in both folders; store.test.ts:752 only stores a row). Every other one costs one or two selects more and starts as before, also with the AI switched off and without a forecast. `withConfirmation` answers the same as before.
- **Are the tests proof?** Yes, but for finding 1. They run on the real database and through the store's own start, and nothing that is to be proven is replaced. The builder's logs show the cases red with parts of the code taken out. The exact lists (gates.test.ts, kinds.test.ts, logged.test.ts) grew by the new entries only; nothing was loosened.
- **Security.** Codes, ids and numbers only in the new errors and audit rows. The `detail` of `changed_since` holds amounts and goes to staff with the right to start, as `limits_missing` does.
- **Scope.** A tenant's proposals are left to TAB4S05c, in the runner and in the procedure, and the code says so. The refusal `wrong_state` for other states, and the `CONFLICT` after a decline that came too late, are in docs/DECISIONS.md with their reasons.

Verdict: approved
