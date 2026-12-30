STATUS: DONE

# TAS1S04b · The stop reaches a running turn

Verify: exit 0 in 1,995 s on GitHub, not on this machine: job `verify` of run 52651041603 on head 69932e64e (order 1031: GitHub's run stands for the local full run). All jobs green: static, tests 1 to 8, browser 1 to 3, second-factor, e2e. The head holds TAS1S04b and TAS1S03d together, one run for both.

Before that no full run ended with exit 0 on this machine.

Written by the track's session, which waited for the runs:

- First run, on the step as built (log `.tmp/tas1/verify-TAS1S04b-first.log`): exit 1 in 8,766 s, 144,510 tests passed, 2 red: `packages/server/test/sites/door/counters.test.ts` (TWS18-F2, its 5 s limit) and `packages/server/test/images/memory.test.ts` ("tallest file, full of noise", `picture_time`). Neither is of this step; `turn-stop.test.ts` and the two files of `test/assistant-files` passed.
- Second run, same content, stopped by the session after 80 minutes: the door test red again, and `packages/db/test/migrate/online.test.ts` ("loads the step files ... in order", 5,139 ms).
- Third run, on the merge of main 29de9b5ee, stopped after about an hour: the door test red again, and one more at 5,003 ms ("R17: plan lists what changes and what is kept ...").
- Alone the door test took 5,008 ms (red) and 4,455 ms (green): it is at its limit on this machine. Finding TAS1-V1; chain A repairs it.

## What was built

- `RequestContext.runtimeNow` (`middleware/context.ts`), set in `middleware/rpc.ts` beside `freshAccess`: the app's own reader of the tenant's state, cached or `fresh`. No second cache.
- `stateOf` in `procedures/assistant.ts` is `TurnDeps.state`: the mode, then the tenant's state now (status, billing stage, `assistant.core`, `ai.chat`, `ai.history`, `ai.actions`), then the mode again.
- `storeInTurn` (`assistant/turns/proposals.ts`) asks the state before it stores a proposal. `off` ends the run; `read_only` refuses the proposal with `assistant_read_only` and the turn goes on.
- `assistantFiles.add` is refused in `off`. `turns/call.ts` uses the type of `assistant/mode.ts`.

**From the switch to the last possible request**: all tenants 5 s (the cache of the mode). One tenant 30 s (the cache of the state, counted from the end of its read, so a few milliseconds more). A platform database that hangs at that very moment can add the 4 s of a failed mode read to the 30.

## Checks I ran myself

- `npx vitest run` over `packages/server/test/{assistant,feed,front-door}` and `test/ai/model-callers.test.ts`, on the final code: `Test Files 57 passed (57)`, `Tests 2030 passed (2030)`. The new `turn-stop.test.ts` (26 tests) is in it.
- `turn-stop.test.ts`, `test/assistant-files` and `test/feed/rpc-lazy.test.ts`: `Test Files 10 passed (10)`, `Tests 151 passed (151)`. After it only one type annotation in `procedures/assistant.ts` and two documents changed.
- `test/assistant-files` before I touched any of its files, with the new code: passed (part of a run of 12 files, 269 tests).
- `node tools/verify.mjs --only typecheck` and `--only lint`, on the final code: exit 0 each. The first typecheck was red for that one annotation, which I corrected.
- `node tools/verify.mjs --only check`: exit 0, run before that correction and not again alone.
- 16 faults put into the code one at a time, `turn-stop.test.ts` run on each: 15 turned it red. The one not noticed is leaving out `status === 'active'`: a closed workspace is stopped without it too. The line stays, because the request path asks the same.

## Done when

All cases are in `packages/server/test/assistant/turn-stop.test.ts`: the real API, store and both caches on a clock moved by hand; the stored word of the switch and the model are scripted.

- **The mode changed before the first step, in a tool, after a proposal, between two steps, during a request, and during a declined request with a second model**: holds. No further request, nothing more proposed, end `assistant_off` with the saved and the open proposal told. The saved one is a proposal set to `confirmed` by the test. The declined case is a new turn without proposals, because the second model is asked in the same call only while the turn has done nothing.
- **The key of one tenant taken one second after its state was cached**: holds for each of the four keys, an unpaid bill and a closed workspace. A request at 29.999 s still starts, none at 30 s; another tenant goes on. **No save**: a turn has no unasked save yet, so what is proven is that no proposal is stored and that `state({ fresh: true })` sees the loss at once.
- **`read_only` and `ask_always` between two steps**: holds.
- **`assistantFiles.add` in the 4 modes**: holds. Refused in `off` only, with no row, audit row or event (jobs were not counted by themselves); `get` and `remove` answer in all.
- **`ai.ask` and `ai.converse`**: holds. They answer in all 4 modes; without `ai.chat` they are refused (404, and 422 `feature_off`).
- **`cancel` while four turns think**: holds, in observe mode. The request is counted as `over.db.concurrent`.
- **The commands pass**: typecheck, lint and check do. The full verify does not yet, see above.

Deviations:

- The state is asked before a proposal too, not only before a request: the switch can come between two tools of one step.
- Outside "Owns": `middleware/{context,rpc}.ts`, `turns/{call,proposals}.ts`, one comment line in the contract of `assistantFiles.add`, `docs/DECISIONS.md`; `test/feed/rpc-lazy.test.ts` (its stand-in reader needs `fresh` now).
- `test/assistant-files/{procedures,attacks}.test.ts` fix the mode to `on`: `assistant-switch.test.ts` sets the row all test files share to `off` while they may run. No case was changed.
- No red test of an earlier step had to be repaired.

For later steps:

- **TAS1S06b**: a save begun by a call that was killed is still finished by the next call (`settledProposals` in `turns/resume.ts`) before any mode is asked. That stop is S06b's by its brief; until then this one save can run while the assistant is off.
- **TAS1S08**: `storeInTurn` asks the cached state, also with `begin`; the save itself must ask with `fresh`.

For TAS3: `voice.*` needs the same refusal in `off` as `assistantFiles.add` when it comes to `main`.

Skipped: no live check belongs to this step. The end of the full verify is left to the orchestrator.

Rule 14: no search; the step is special to the product. Nothing was copied.

Reuse: the app's `FreshRuntimeReader`, `stageRefusal`, `assistantMode`, `NotStoredError`, `failure`, `ToolRun.end`, `ValidationError` through `answered`; in the tests `assistantModeReader`, `frontDoor`, `crmWorkspace`, `grant`, `space`, `upload`, `givenRow`, `useLocalStore`, `asOwner`.
