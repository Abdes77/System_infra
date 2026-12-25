STATUS: DONE

# TAS1S03c · Ending a turn, the same message twice, turns left alone

Verify: exit 0 in 2688 s

One full run (`.tmp/tas1/verify-TAS1S03c.log`: `Test Files 2650 passed | 35 skipped`, `Tests 115595 passed | 64 skipped`). No code was edited after it started. This step adds 68 tests and no skip.

## Done when

All cases are in the new `packages/server/test/assistant/turn-end.test.ts` with a real database, record store, turns and conversations; the AI SDK's own loop runs with a scripted model. Command: `npx vitest run packages/server/test/assistant/turn-end.test.ts`: `Tests 68 passed (68)`. "Killed" is an error in a check that `commitChange` makes before it writes; no process is killed. The four procedures do not exist yet, so `send` and `continue` are test helpers that call the functions of `work.ts` as TAS1S04 will.

- **One transaction**: "a fault in `also` leaves nothing of a first message, nor of a tenth"; "of a first / a tenth message, and a cancel just before it takes it all back".
- **200 times**: "against a cancel and a second call, 200 times: one end". Half in an existing conversation; the starts are staggered by 0 to 19 ms, because otherwise the cancel always wins. Both endings occur, each time exactly one message names the proposal, and a loser throws only `TurnLostError`. The database's log has no deadlock from the time of these runs.
- **The same `turnId`**: "after `done`, and after the row is gone"; "while it works"; "from two browsers at once" (10 rounds); "a colleague's, with the row and without it, and the id of an answer: `NOT_FOUND`"; "whose count was refused: `failed` with the code, and a repeat does not run it".
- **Full, removed, closed**: "%s, after a save: all is told in a new one"; "%s, without a save: only the state"; "two turns at 38 messages, each with a save: both are told".
- **`totals` over 201 records**: "is shown by the call that finished it, and withheld afterwards".
- **Killed between cancel and end**: "(conversation: null / existing): the next `send` tells it".
- **A save, then access lost**: 4 losses times 3 ways to end, each looked at by `turn`, the same `send` and `conversationGet`, then again after the conversation closed, and once more with the row gone; the marker is in none, nor is the open card. "without a save: nothing of it" (4); "nothing of it once the user removed the conversation"; "of a whole answer, once its conversation is closed".
- **Cancelled, stopped, failed**: "tells of a save and of an open proposal, else nothing" (3); "a save that is under way at the cancel: its card says what came of it".
- **Listed, taken, given back**: "is not ended when it was taken and given back since it was listed". **Dismissed before the end**: "cancelled, and its open proposal dismissed: only emptied".
- **Left after a save**: "after a save: the next `send` tells it". The empty row (no text, call, part, permit, typed range, place or lease) is asked after the ends of each kind.
- **The chat as before**: no file under `packages/server/test/ai/` changed and all pass; "an answer of the chat tells nothing of its proposals, withheld or closed".
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Do the tests see a fault?** I broke the code in 36 places, one at a time. 23 were noticed at once. For 12 I added or sharpened a test and repeated them: noticed. The last one changes nothing that can be seen: a look in `cancelAndEnd` that only saves a transaction.

Deviations:

- **`workOn` does not name `runCall`; its caller gives it** (`WorkDeps.run`). The brief's signature has `deps: TurnDeps`. The protected `test/ai/model-callers.test.ts` turns red when any other source names `runCall` while the entry of `turns/call.ts` says `nobody`, and the procedures that would replace that entry come with TAS1S04. So the plan and the frozen test did not fit together. The test keeps its force: nothing in `src` starts the model until a procedure passes `runCall`, and then it is red until its entry names the procedure. The reviewer should judge this choice.
- **`Exchange.also` answers events** (the brief: `Promise<void>`), so that `turnEvent` is among those of the one `commitChange`.
- **`cancelAndEnd` in `work.ts`** is not in the brief's list: the cancel and its end, for the procedure `cancel`.
- **`workOn` also gives `retryAfterMs`** when a provider or the database was busy; the row does not hold it.
- **`endTurn` takes `freeForMs`** beside `lease: null`, for `LeftTurn`. It reads the row again itself: `runCall` writes the row and does not give it back.
- **Codes not in the brief**: `left` for a turn left alone; `conversation_full` or `conversation_closed` (also for a removed one), state `stopped`, for an answer that found no place and had nothing to tell of.
- **A turn id that a chat question took meanwhile**: the turn's message gets a new id, or a save would stay untold.
- **Outside "Owns"**, small: `ai/actions.ts` (`settle` is exported and takes less of the context); `ai/proposals.ts` (`placeProposals`, `readableTypes`, and `partsNow`, the one look at a stored answer that `replay` and `showTurn` share); `isUniqueViolation` moved from `procedures/ai.ts` to `ai/conversations.ts`; in `turns/store.ts` `joinedTo` was taken out of `join`; in `turns/call.ts` `reportRunError` was taken out of `failed`.
- 8 lines in `docs/DECISIONS.md`, under the track's heading.

For later steps:

- **TAS1S04**: pass `run: runCall` in the deps of `workOn`, and change the entry in `model-callers.test.ts` as its brief says. `startTurn` answers `lease: null` for a turn that is there already and for one without room: then answer `showTurn` and do not call `workOn`; without room add `retryAfterMs` yourself. Take `retryAfterMs` of `workOn` into the answer. `cancelAndEnd` answers null for an id that is not the user's. `workOn` throws `ModelUnavailableError` when the provider is down; `startTurn` throws `NotFoundError`.
- **TAS1S03d**: `endTurn` throws `TurnLostError` for a row somebody else took. It sets the user of the turn on its writes itself; give the job's actor in `EndPort`.
- **Screens**: a closed conversation can now have answers in `messages` (`withheld: true`, only bare proposals).

Skipped: nothing. No live check belongs to this step.

Rule 14: no search; the step is special to the product. The loop is the AI SDK's through `runCall`. Nothing was copied.

Reuse: `createConversation`, `appendExchange`, `findAsked`, `closedFor`, `answerShown`, `digestOf`, `groundsWithHistory`, `conversationDaysOf`, `cutAnswerText`, `storableJson`, `showParts`, `settle` with `carriedOut` and `finishProposal`, `readable`, `turnProposals`, `saveTurn`, `lockLeft`, `commitTurn`, `releaseTurn`, `leftTurns`, `resumeTurn`, `reasonOf`, `callClock`; in the tests `turns-support.ts`, `contextOf`, `crmWorkspace`.
