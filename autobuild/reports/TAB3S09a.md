STATUS: DONE

# TAB3S09a: the watch of the platform's tests

Verify: exit 0 in 1612 s

The platform's tick has two new steps. `returns` runs first and does every wanted return. `watch` runs after `recheck`, makes the next move of each open test and then confirms the tests for 60 minutes.

## Done when

1. `node autobuild/steps/tab3-checks.mjs needs TAB3S09a`: "TAB3S09a has what it needs (TAB7, TAB1S08c, TAB1S11)".
2. `told platform arm,touch,apply,watch …/platform-guard.test.ts`: "30 stories passed for platform", GS39 to GS42 among them. The whole file, with the groups `list` and `start`: 46 passed.
3. Rules package: its tests pass. `node tools/kpi/experiment-rules.mjs --only KTB6 --gate`: "target met; 0 of 100,000 broken". `--plant all --gate`: "24 of 24 found". One rule was added there, `refusalsToJudge`.
4. `watch-input.test.ts`: 32 cases. Each member, midnight on both sides, a switch that went off and on twice and is off now, and refusals left out for a `never` limit, a missing fact and an engine code.
5. `watch.test.ts`: 46 cases, covering each point the brief lists. `passed 20` on both files: "78 tests passed".
   - 200 quiet tests cost the same 7 statements over the three steps as 2 tests do, with no transaction.
   - Killed after each of 5 transactions, the next tick does the rest once.
   - I planted 11 faults in the source by hand. Two were not found at first: the confirmation without its `return_wanted` condition, and a `rev` comparison that stood twice. I added a case for each and removed the second comparison; its remaining form and the first fault are found now.
6. `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet packages/server/test/experiments packages/experiment-rules`: 64 files, 1,703 tests passed, after the full verify.
7. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
8. `untouched`: nothing of track TAB2 changed (I ran it on 4 of the gate's path patterns; `git status` shows none of the others).

Verdicts: none until TAB2 is merged. `verdictOfTest` answers null, so nothing is decided on figures yet; the tests use its seam.

Rule 14: nothing generic was needed, so nothing outside the repository was searched. Reused: `answerOf`, `reportFailure` and `kindsOf` of walk.ts, `policyOf`, the moves of TAB3S08a, `isInUse`.

Settled details:
- **Missing facts.** A missing fact of a `most` limit without a currency is counted under the same code as a real refusal, so the stored rows cannot tell them apart. The watch judges both. The effect is the safe one: the version is dropped or goes back. A missing fact that has a code of its own (`unknown_act`, or a limit per currency without its currency) is left out.
- **Lost moves.** A test that somebody else moved between read and move is not confirmed in that tick. One whose mode or figures changed meanwhile is confirmed, because its row still stands.
- **A winner that a limit stops at the apply** (its facts changed): reported each tick, not applied and not confirmed, so everybody has `a` after 60 minutes. Nothing ends such a test by itself.
- **Figures or a policy that do not answer in 5 seconds** are reported, and the other tests of that kind stay unconfirmed until the next tick.
- **Blocked undo.** The end is written with `stopMove` after `undoApply` answered, in the same transaction, so the kind is asked to undo once and not twice.
- **Notes.** `off`, `on` and `worse` leave an audit row each: `experiments.off`, `experiments.on`, `experiments.worse`. They are read again under the row's lock, so two ticks write one.
- **An unknown kind** is reported once per kind and step in a tick, not once per test.
- **`units`** of `watch`: tests looked at without an error. Of `returns`: tests that ended.
- **Locks.** Two transactions for the table of TAB3-common.md: a note of the watch (the test's row, then event and audit row), and the end after a refused apply (subject, row, event, audit row, as every stop). The confirmation is the row already there. A test runs a note at once with an apply and with a stop.
- Six lines `TAB3S09a:` in `docs/DECISIONS.md`. KTB 6 wrote its reading to `autobuild/kpi.json` and `docs/KPI_LOG.md`.

Deviations:
- `end` as `declined` goes through `declineWinner` (event `declined`, code `not_decided`), not through the stop. The outcome is the same, and that move was made for this case.
- Files changed beside "Owns", for wiring: `walk.ts` (`reportUnknownKinds`, `NO_ANSWER`), `store.ts` (`record` exported to the folder), `applies.ts` (`standingApplies`), `errors.ts` and `steps/recheck.ts` (`hasMovedOn`, which was a private list in recheck), and the test tool `faulty-db.ts` (`move` and `dead`, so that the steps of a tick can be killed).

For later steps:
- **TAB3S09b**: from `@erp/server/experiments` come `moveInputOf`, `stateSince`, `switchNoteOf`, `watchNote`, `UNDO_BLOCKED`, `isInUse`, `hasMovedOn`; from `@erp/experiment-rules` `refusalsToJudge`, which says whether units have to be counted. `moveInputOf` takes touches that are already summed since `stateSince(…).day`.
- **TAB3S09b**: `StoredGuardHome` has the group `watch` for a home that answers `watchMoves()` (`tick`, `loseFeature`); `figuresFail` is shared. `ApplyMoves.warned` is optional and feeds `told`.
- **TAB3S10b**: a warning is the event `worse` with `version` and `code` in its detail. Ends that need staff: `stopped` with `undo_blocked` or `changed_since`. A winner that a limit stops at the apply shows only in the tick's reports.
- **TAB2**: `verdictOfTest` is asked once per test and tick, outside a transaction, so a statement in it adds one per open test to the watch. It has 5 seconds.
- **TAB3S14**: the points "Missing facts" and "A winner that a limit stops" above.

Skipped: none.
