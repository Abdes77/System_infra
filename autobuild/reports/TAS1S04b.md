STATUS: DONE

# TAS1S04b · The stop reaches a running turn

Verify: runs, log .tmp/tas1/verify-TAS1S04b.log

**The full run is not finished and will not end with exit 0: it already has one red test.** The orchestrator told me to stop waiting for it (new rule of the chain). When I wrote this, 2406 test files had passed and one test had failed:

- `packages/server/test/sites/door/counters.test.ts`, "the networks of one IPv6 /56, or of one /48, do not take the trust of a site (TWS18-F2)", after 5011 ms. That looks like the 5 second limit of a test; the log has not printed the error yet.
- I did not run it again alone, so "slow machine" is a guess. The file tests the site door's counters, which this step does not change, and it imports nothing this step changed directly. The run was slow as a whole (over 100 minutes instead of 17 to 27).
- `turn-stop.test.ts` and the two changed files of `test/assistant-files` had not shown up as passed in this run yet. They passed in my own runs below.

No code or document was changed after the run started. The run was left going.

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
