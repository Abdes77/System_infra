STATUS: DONE

Verify: exit 0 in 4708 s

Log: `.tmp/tas1/verify-TAS1S04c.log`: 3,153 test files passed, 38 skipped; 140,947 tests passed. Nothing was edited after it.

It is the second full run. The first (`verify-TAS1S04c-first.log`, exit 1 in 4,204 s) had three red files, see "Red tests of the first run".

## What was built

- `packages/config/src/fair-use.ts`: `assistantUserDay` (`assistant.user_day`, 200) and `assistantTenantDay` (`assistant.tenant_day`, 5,000), read by `fairUseOf`.
- `packages/server/src/procedures/assistant.ts`: `countTurn`, the `counted` of `send`: the user's day, then the workspace's, with `countDailyKey`; metric `assistant_turns` for a turn that both had room for; a store that is down is reported once and the turn runs uncounted. `send` answers a row that ended by a day's limit as `VALIDATION` with its code, now and at every repeat.
- `packages/server/src/assistant/turns/work.ts` (`startTurn`): a refused turn ends also when a `continue` took it while it was being counted.
- `packages/server/src/assistant/turns/call.ts` (`countCut`): one `ai_turns_unmetered` beside every estimate; the estimate stays.
- The name of the metric in the staff app's usage texts (`en.json`, `ar-XB.json`), two rows in the limits table of `docs/ARCHITECTURE.md`, six lines in `docs/DECISIONS.md`.

## Done when

Command for all of these: `npx vitest run packages/server/test/assistant/turn-limits.test.ts`, 15 passed (run alone three times over, and in the full run).

- **201st of a user, 5,001st of a tenant: refusal, no request, no conversation, the same id again the same**: "the day of a user: has 200 turns ..." and "the day of a workspace: has 5,000 turns ...". The counters are filled by the test. Each also looks at `continue` and `turn` (state `failed` with the code), the row, the conversations and messages, and that the repeat counts nothing.
- **The store fails**: "the store of the counters is down", once for each of the two counters: answered, one report without the text of the error, no `assistant_turns`, the change of the model is an open proposal and 0 records exist; the same message again is neither run nor counted, also with the store back.
- **Ten sends at once with one place left**: "ten messages with one place left in the day": 9 refusals, 1 counted, 1 request to the model, 1 conversation.
- **A raised limit holds for one tenant; others are not touched**: "raised for one workspace holds for all its users and for no other; 0 allows none", "raised for one workspace holds for it alone", "is their own: a colleague and another workspace go on".
- **Six times on, sent twice, refused before the insert: once, once, never**: "a turn is counted" (four tests; also a turn that waits for room is counted at `send` only).
- **`ai_turns_unmetered` beside the estimate**: `turns.test.ts`, "the tokens of a step without an end": 1 when our own end cut the step and when the connection broke, 0 when the provider refused the request.
- **Keys, defaults, override, wrong values**: `packages/config/test/fair-use.test.ts`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `ok` each, and again inside the full run.

## For the reviewer

- **A request that was not counted, found and mostly closed.** A turn without room has no lease, so a `continue` sent beside its `send` could take it before the count was refused, and it ran to an answer. Now it ends as `failed`, the other call loses it and gives no answer. **What is left: that call may already have made one request to the model.** The test of it fails with the old code (tried).
- **Left as it was:** when the end of a refused turn finds the database busy three times (it was two), `send` fails and the turn stays `working`; a later `continue` would run it uncounted, like a call killed in between.

Deviations:

- `docs/HOWTO.md` ("Add a fair-use limit key") lets a limit only observe unless `limits.enforce` is on. These two refuse in both modes, because the brief says they hold, and as the day of `ai.ask` and of the voice do. Tested in both modes; DECISIONS line.
- `startTurn` in `turns/work.ts`, `countCut` in `turns/call.ts` and comments in `ai/usage.ts` are outside "Owns"; the brief asks for the second, the first closes the hole above.

## Red tests of the first run

- `packages/db/test/platform/limits-zero.test.ts` (this step): it took every key of `FAIR_USE` for one whose stored 0 migration `0646` removes. The two new keys are younger than the migration; the test now wants their 0 to stay. The applied migration is unchanged.
- `packages/server/test/limits/beyond.test.ts` (TAS1S04 together with the merge of main): its list of the procedures that ask the quota of the AI tokens lacked `assistant.send` and `assistant.continue`, which have it since TAS1S04. Added; that the public API has none is still checked.
- `packages/server-admin/test/restore/swap.test.ts` (nothing to do with this track): "V: an invoice posted before the swap begins ..." stopped in its own preparation (`the first invoice is still stored before the second one`), and four more tests failed after it. Not changed; green alone and in the second full run, so it is not red twice. It depends on where PostgreSQL stores a row and may come back.

Rule 14: special to the product (limits, asking, audit), so no package was searched for and nothing was copied.

Reuse: `countDailyKey`, `fairUseOf`, `reportRunError`, `endTurn`, `countModelUsage` and `AI_TURNS_UNMETERED`, the counters of the request; no new counter and no second implementation.

Skipped: none.
