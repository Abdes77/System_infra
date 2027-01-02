STATUS: DONE

# TAS1S03d · after TAS8: the clean-up of turns

Verify: exit 0 in 1,995 s on GitHub, not on this machine: job `verify` of run 52651041603 on head 69932e64e (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S04b and TAS1S03d together, one run for both.

No full `pnpm verify` was run here.

## What was built

- `packages/server/src/jobs/assistant-turns-expire.ts`: the job `assistant.turns.expire` (queue `bulk`, feature `core`, account `records`), daily and for one turn (`{ turnId }`), registered in `jobs/index.ts`.
- `storeInTurn` queues the form for one turn with the first proposal of a turn, 15 minutes later, in the same transaction.
- `turns/store.ts`: `expiredTurns`, `leftAlone`, `deleteExpired`. That file holds every statement on the table, so these stand there and not in the job.
- `turns/work.ts`: `leftEnd`, taken out of `endFree`, so the job and the user's next message end a turn alike.
- Export: `ai_proposals` rows without a conversation stay out (one line in `ROWS_KEPT_OUT`); `EXPORT_RULE` is 2.
- Tests: `test/assistant/turn-expire.test.ts` (39), `test/isolation-jobs/assistant-turns.ts`, one new case in `export-delete.test.ts`.

## Checks, on the final code

- `npx vitest run packages/server/test/assistant/turn-expire.test.ts`: `Tests 39 passed (39)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`, exit 0.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4666 cases, 0 failed; ... tenant jobs covered 80 of 80)`.
- Around it (`packages/server/test/{assistant,jobs,ai,background}`, `packages/jobs`, `packages/server-admin/test/{lifecycle,export-delete}`, its `jobs.test.ts`), while lint, check and K1 ran beside it: exit 1, `4 failed | 4510 passed | 7 skipped`. Three were time-outs at 5 s: two in `export-delete.test.ts`, one in `card.test.ts` (F-59). The fourth ("names the Stripe ids of the deleted tenant") came straight after the deletion test that had timed out.
- `card.test.ts` then passed. `export-delete.test.ts` alone passed twice (`28 passed`).
- 8 faults put into the code one at a time, `turn-expire.test.ts` run on each: 5 turned it red at once. For the other 3 (no `freeForMs`, no guard against an endless `again`, a failed turn handed to the deletion) I added cases, and then they did too.

**Tests at their time limit on this machine.** "refuses to export or delete a tenant another region serves" takes 4.4 to 4.8 s alone against a limit of 5 s; it was red in 3 of 7 runs. I did not measure it without this step. The first complete K1 run was red with 4 time-outs at 5 s (`isolation/lifecycle` twice, `payments`, `regions`); those three files alone passed (58 tests), and so did the second whole K1 run.

## Done when

All in `turn-expire.test.ts` unless named.

- **Run twice at once, killed between two batches**: holds. 24 turns with two runs at once; 12 turns in batches of 5, the next run killed between the ends and the deletion. Each is told in exactly one message.
- **Cancelled after a save, the call killed before the end, new and existing conversation**: holds in both forms; told, then deleted.
- **Left with a save, an open proposal, nothing**: holds in both forms. Proposals without a conversation go with their turn, those with one stay.
- **A role changed between turn and job**: holds in both forms. The conversation closes as it is opened and shows the saved card alone: no text, value or open card.
- **Nothing waits for itself**: holds. 20 turns with `lock_timeout` 2 s, all ended in one run. A turn that comes to owe its end before the deletion stays and is told by the next run.
- **One poisoned row among 501**: holds. The other 500 go; it stays, is logged by its id, and the job ends.
- **Worked on, or just taken by `continue`: left alone; 200 times without `40P01`**: holds. The 200 rounds alternate the two forms, against a cancel and either an end or the user's next message.
- **Isolation case, K1 counts the job**: holds, 80 of 80.
- **After a restore of the whole database**: holds. The rows are made as a restore leaves them (three weeks old, leases passed); no restore was run.
- **The commands pass, `Verify: exit 0`**: typecheck, lint and check pass; the full run is open, see above.

Deviations:

- A turn still worked on when its 15 minutes are over is looked at again every 2 minutes until it is ended. The brief ends it only if it is free at that moment, so a tab closed just after would have waited for a day.
- The form for one turn also ends a cancelled turn that owes nothing any more but still holds its text, as `leftTurns` does.
- The daily form takes one batch of 500 turns and ends and deletes within it, not 500 of each. After 13 s it stops ending, deletes what is done and goes on in the next run.
- A workspace has no stored language: the user's notification language, else English, as elsewhere.
- Raising `EXPORT_RULE` follows from its own comment: an export finished before this release has to be made again.
- Outside "Owns": `turns/{store,work}.ts`, `docs/DECISIONS.md` (four lines), `autobuild/kpi.json` (written by the K1 run).

For the reviewer: a turn that can never be ended comes back every day and is logged every day, on purpose. 500 of them in one workspace would hold back those behind them.

Skipped: none.

Rule 14: no search; the step is special to the product. Nothing was copied.

Reuse: `@erp/jobs` for queue, delay and schedule; `endTurn`, `owesEnd`, `lockLeft`, `readTurn`; `readUserSettings`, `tenantAllowance`, `conversationDaysOf`; `ROWS_KEPT_OUT` of the export.

## The first gate of this step (written by the track's session)

Red on 30 December 2026, 02:25 UTC, in `pnpm kpi:k1 --gate` only: 3 of 4,666 cases, each a `Test timed out in 5000ms`, none an assertion; coverage 158 of 158 tables, 358 of 358 procedures, 80 of 80 jobs. It ran beside the test suites of another step's builder on 4 slow CPUs. The gate is run again with nothing beside it; the log of the red one is `autobuild/logs/TAS1S03d.build.1.log`.
