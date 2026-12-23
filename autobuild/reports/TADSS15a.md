STATUS: DONE

TADSS15a: `packages/server/src/advertising/changes/journal.ts`, the only code that moves a row of `tenant.ads_changes`. Built in the second lane (worktree and PostgreSQL of its own), then finished in the main checkout.

Verify: exit 0 in 1166 s (1562 test files, 59829 tests)

This is the second full run, in the main checkout. The first ended red after 1361 s on one test: `packages/server/test/advertising/clock.test.ts`, "no other reader of the time > finds none in the files of this part", at `journal.ts:408`. The cause was mine: in the lane I ran only the step's own test file, not the folder. That rule allows the database's time for `updated_at` only and knows it by the text `updated_at = now()`; my code put that same assignment together from a column name and a value, so `now()` stood alone. It is now written as the plain text `updated_at = now()`; the statement sent to the database sets the same columns, and the test was not changed.

## Done when

All tests are in `packages/server/test/advertising/changes/journal.test.ts`: `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/journal.test.ts`: 66 passed, `tads-checks tests: ok`. The same file also passes with `ERP_TEST_ENV=split` and with `LOGS_TEST_FLAG=v2` (66 each; run in the lane, before the repair above). After the repair the whole folder, `pnpm test packages/server/test/advertising`: 7 files, 192 tests, exit 0.

- A move that sets `change_key`, `account_id`, `action`, `basis` or `raising` is refused, into every state, and so are 13 other names (`attempt`, `sent_at`, `state`, ...): "never the key, the account, ...". The four states: `sending` with `attempt` 0 (same test: a caller cannot set it, the claim always adds 1), `waiting` without `next_at` and `failed` without `error` ("refuses ..."), `proposed` with a `sent_at` ("refuses proposed for a change that was sent").
- Every pair of ten "from" and nine "to": `mayMove` against the table written out a second time (90 pairs), and `moveChange` on real rows (81 pairs; a new row is written, not moved). Every column into every state, taken or refused, and every missing one.
- Twenty workers claim one change at once: one gets it, one audit row. A3-10: the late record of the older claim answers null. Beside them: `cancelOpen` waits for a claim that is not committed and leaves its change alone; ten read-backs of one doubt count once.
- A safety change through 50 attempts, also with a count of 4 already on it; twelve times `again`, then `applied`; the fifth `unapplied` ends a change that is no safety change, `failed` with `gave_up`.
- A partial row is not refused, failed or cancelled without `partial: false`; a cap with the key `cap` in `steps` (ready, waiting) or in `open_step` (sending, unknown) is never cancelled, one without it is; `open_step` is null after every move out of `sending` and `unknown` (see Deviations for the move between the two).
- The seeded walk of 2,000 written moves (four walkers of 500, seeds 41 to 44) breaks no constraint, walks all 21 transitions of a written row, checks twelve rules after each move and compares the rows in memory with the table at the end: 1.1 to 1.7 s.
- The audit row and event hold no platform message: A9-3, with marked texts in the figures, in `error_message` and in `error`. The audit rows are exactly `{ from, to, accountId, reason, by }`, the events exactly `{ changeId, to }`.
- `node autobuild/steps/tads-checks.mjs free`: ok, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run side by side with `node autobuild/steps/phases.mjs`.
- `node autobuild/steps/tads-checks.mjs save TADSS15a`: the Verify line above; `verified TADSS15a`: ok.
- `node autobuild/steps/tads-checks.mjs scope`: ok. `attacks --step TADSS15a`: asked for 3, run 3 (A3-10, A3-11, A9-3), ok.
- Extra: 15 rules were broken one at a time in the code; 14 made a test fail. The 15th (a safety change counted like any other) passed, so its test was strengthened (the count of 4 above); run again, that mutation now fails it too. It was undone before the checks above.

Rule 14: no search made; this is platform code (state machine, tenant data, audit). Reused `commitChange`, the row factory `ads_changes` of `packages/db/test/tenant-rows.ts`, `insertSql` and `inTenant` of the contract support, and the pattern "throw inside `apply`, answer null outside" of `packages/server/src/inbox/send/job.ts`.

Provides: from `packages/server/src/advertising/changes/journal.ts`: `TRANSITIONS`, `CHANGE_STATES`, `mayMove(from | null, to): boolean`, `moveChange(tx, MoveInput): Promise<ChangeRow | null>`, `moveOne(db, actor, input): Promise<ChangeRow | null>` (its `from` is one state), `stillMine(tx, id, attempt): Promise<boolean>`, `noteOpenStep(tx, { id, attempt, key, at }): Promise<ChangeRow | null>`, `setBack(tx, { id, by, now, set? }): Promise<ChangeRow | null>`, `noteUnapplied(tx, { id, attempt, now, set?: { steps, noted, partial, read_back_at } }): Promise<ChangeRow | null>`, `endsUnapplied(row): boolean`, `cancelOpen(tx, { accountId?, planId?, exceptSafety: true, by, reason? }): Promise<string[]>`, `wakeWaiting(tx, { reasons, accountId?, now }): Promise<string[]>`, `isCapUnderWay(row): boolean`, `isSafety(row): boolean`, `JournalError { from, to }`, `WAIT_REASONS`, `CANCEL_REASONS`, `DECIDERS`, `SET_COLUMNS`, `UNAPPLIED_LIMIT`, and the types `ChangeState`, `ChangeRow` (snake_case, times as `Date`), `ChangeSet`, `MoveInput`, `Decider`, `WaitReason`, `CancelReason`.

For the next builders:
- TADSS10c, 16, 17, 19c: out of `sending` or `unknown` to `ready`, `waiting` or `failed`, a row that still has an `open_step` needs `open_step: null` in `set`. Give it only when the answer or the read-back settled the step, or when sending it twice does no harm (a pause). To `unknown` give nothing: the step goes along.
- TADSS10c: `noteOpenStep` throws while a step is open. The transaction that records a step, or an answer that proves nothing left, sets `open_step` null; that write is yours, there is no function for it here. `steps` in a move is always the whole list.
- TADSS15c: a change that was sent before cannot become `proposed`; it throws. When the guard answers `needs_approval` for one that came back by `again`, refuse it (settled first when partial) or let it wait. Changes set back may be proposed again.
- TADSS16: its brief lets Meta's first cap wait with `stale` when no spending is known. From `sending` only `account` and `edit_rate` are allowed, so decide that in the claim or answer `again`.
- TADSS17: before `noteUnapplied` on a partial row ask `endsUnapplied(row)`: when true, call `settlePartial` first and give its `partial: false`; without it the fifth throws.
- TADSS18b: call `cancelOpen` with `reason: 'plan_moved_on'`; without a reason it is `stopped`.
- `moveChange` and the functions with `tx` write no audit row or event: that is the caller's `commitChange`.

Deviations: seven; all but the last have a line in docs/DECISIONS.md.
- `sending → unknown` keeps `open_step`, although the brief says every move out of the two sets it null: TADSS17 rebuilds the step in doubt from it, and without it would take a lost create for one that was never sent.
- A step in doubt, and a finished step missing from `steps`, are refused by the code; the brief says the first in words only and does not name the second.
- A broken rule of the row (half done, cap, doubt, sent before) throws `JournalError` and is not null, so that nobody takes it for "another worker was first". For that a second read runs when the update found no row.
- `isCapUnderWay` is false for a change that ended; by the words of the brief a finished cap would forbid every later one.
- `holds_account` true is taken in `waiting` only (the table refuses it in `failed`).
- Set back, a change has `unapplied` 0, no approval and no `sent_at`; `cancelled` needs a reason; `cancelOpen` has the optional `reason`; a proposal needs `approved_by` and `approved_at` to become `ready`; `safety` may also set back a cancelled safety change.
- `moveOne` takes one state as `from`, not a list, because its audit row names it.

Size: 726 + 1150 lines (code + tests). Over the aim with the tests; not cut, because the tests are one table over one file.

Skipped: none. No live check and no screen in this step. For the reviewer: the line for `autobuild/FABLE_OWED.md` is yours.
