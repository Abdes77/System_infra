STATUS: DONE

# TAS1S04 · The four procedures

Verify: exit 0 in 2454 s

One full run (`.tmp/tas1/verify-TAS1S04.log`: `Test Files 2655 passed | 35 skipped`, `Tests 115892 passed | 64 skipped`). Nothing was edited after it started.

`assistant.send`, `.continue`, `.turn` and `.cancel` answer. The handlers are in `packages/server/src/procedures/assistant.ts`; what they call is `assistant/turns/work.ts`, unchanged. TAS8 is merged (`cac16ad20` is an ancestor of HEAD, the test of the brief passes).

## Done when

The cases are in the new `packages/server/test/assistant/turn-procedures.test.ts`. They call the API over its HTTP handler with real sessions, workspace, store and conversations; the model is scripted, or the adapter's stand-in. `npx vitest run packages/server/test/assistant/turn-procedures.test.ts`: `Tests 26 passed (26)`.

- **Each refusal: nothing counted, no model asked.** The helper `countsNothing` compares the number of turns, conversations, messages and audit rows, the AI usage figures and the model's requests. It holds for a support session and a preview (both values of the header, and the roles header alone) on all four; a restricted workspace; `feature_off` for each of the three keys; no `assistant.core`; `assistant_off`; `empty`; an unstorable text; a full and a closed conversation; the month's tokens used up; every foreign id. A portal visitor is refused on both addresses (404 in the portal, 401 in the app); there the turns and the model's requests are compared, not the usage figures. `user_day` and `tenant_day` come with TAS1S04c.
  - One exception by design: the first `send` that finds the user's access changed closes the conversation, as the chat does. That is one audit row; no model is asked and no turn stored.
- **Attack 3**: "a role is taken away: the turn ends, and the model is not asked".
- **Attack 4**: "another's turn, on all four, by a colleague and from another tenant"; "a conversation of a colleague, of another tenant, of nobody: the same answer, byte for byte" (new and own known turn id, no row; a row changed to name such a conversation gives none of its text to the model or the caller); the same for files.
- **Attack 11**: "`continue` twice at once: one works, and there is one answer".
- **Ten sends at once**: 3 work, 7 answer `working` with `retryAfterMs` 5000, and all ten finish.
- **Mode `off` between two calls**: `continue` ends the turn as `stopped`, `assistant_off`, and shows its open proposal; the same when one of the three keys is gone. `turn` and `cancel` answer meanwhile.
- **From `send` to a stored conversation** on the stand-in, shown by `ai.conversationGet`, counted as `ai_tokens.assistant`. **201 records**: shown by the `send` or `continue` that finished it, withheld by every later look.
- **`pnpm kpi:k1 --gate`**: exit 0, `0 leaks (4002 cases, 0 failed; ... tenant procedures covered 322 of 322 ...)`, the four among them.
- **`pnpm kpi:k2 --gate`**: exit 0, `100% (23864 of 23864 matrix cases pass, 0 fail ...)`. K2 counts cases of the permission matrices and no procedures, so it cannot count these four; only K1 does.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Do the tests see a fault?** I broke `procedures/assistant.ts` in 15 places, one at a time (each check removed, the waits, the answer just written, the mapping of a provider that is down). Every one turned the file red.

Clause 5.7 of `docs/contracts/permissions.md` covers these procedures; it was not changed.

Deviations:

- **`continue`, `turn` and `cancel` also refuse a support session and a preview.** The brief excludes only the mode and missing keys as reasons. A support session is the looked-at user, and a preview has another access, so its `continue` would end the turn.
- **A known `turnId` is answered although its conversation is full or closed now, or its file was taken back.** Its own answer may have filled the conversation. A foreign conversation is `NOT_FOUND` even then.
- **`invalid` at `text`**, a code outside `TURN_REFUSALS`, for NUL and half surrogate pairs; the database would refuse them with an internal error.
- **`startedAt` is the start of the handler**: the request context does not hold the arrival.
- **A file is checked with `fileStatus` of TAS9**, which may read a scanned file that nobody has read yet; that time counts in the call. Without an object store the answer is `CONFLICT` `files_not_configured`, as `assistantFiles.*` gives it.
- **B's turn id is no swap of `assistant.send` in the isolation inputs.** In A it is an unused id and starts a turn of A, whose answer repeats it, and the harness takes any id of B for a leak. My first version had it and failed for that reason only. The case is in the new test file instead.
- **Outside "Owns"**: `procedures/assistant-files.ts` (`answered` is exported); `docs/ARCHITECTURE.md` section 10, whose table `contract.test.ts` compares with the contract; `billing-stage/matrix.test.ts` (the effects of the four) and `run.test.ts` (never offered); `isolation-inputs/types.ts` and `isolation/world.ts` (two turns per tenant as rows). The three `isolation/procedures*.test.ts` fix the mode to `on`, because `assistant-switch.test.ts` sets the shared row to `off` while they run.
- No red test of an earlier step had to be repaired.

For later steps:

- **TAS1S04c**: `counted` is the third argument of `startTurn` in `send`. A refused count now ends the row as `failed`; `send` then answers that turn, so the `VALIDATION` issue the brief wants must be made there.
- **TAS1S04b**: `depsOf` in `procedures/assistant.ts` is the one place where `state` is made.
- `model-callers.test.ts`: with the entry on `request`, no test notices any more when a second source names `runCall`. The brief asks for exactly this entry; a job that starts the model must add its own check.

Skipped: nothing. No live check belongs to this step.

Rule 14: no search; the step is special to the product. The loop is the AI SDK's through `runCall`. Nothing was copied.

Reuse: `startTurn`, `workOn`, `showTurn`, `cancelAndEnd`, `endLeft`, `runCall`, `takeLease`, `readTurn`, `findConversation`, `closedFor`, `findAsked`, `digestOf`, `actorOf`, `outsideAssistant`, `assistantMode`, `assistantText`, `localeOf`, `fileStatus`, `answered`, `unstorableText`; in the tests `turns-support.ts`, `crmWorkspace`, `contextOf`, `grant`, `supportSession`, `seedPortalUser`.
