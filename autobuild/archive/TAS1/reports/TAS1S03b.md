STATUS: DONE

# TAS1S03b · Going on with a turn

Verify: exit 0 in 2713 s

One full run (`.tmp/tas1/verify-TAS1S03b.log`: `Test Files 2649 passed | 35 skipped`, `Tests 115527 passed | 64 skipped`). Nothing was edited after it started. This step adds 58 tests that run and one live test, skipped without a key.

## Done when

New: `packages/server/test/assistant/turn-resume.test.ts` (44 tests) with a real database, record store, turns and proposals; the AI SDK's own loop runs with a scripted model. Command: `npx vitest run packages/server/test/assistant/turn-resume.test.ts`: `Tests 44 passed (44)`. The last call is tested in `turns.test.ts` too (14 new tests). "Killed" is an error at a request of the model or in a check that `commitChange` makes before it writes; no process is killed.

- **Six steps cut after each step**: "cut after step 1 to 6, after its write / before its write: the same proposals, one row each" (12 cases; the second script has another order of tools, other steps and other words).
- **Killed between `running`, the write and the mark**: "killed before the write / before the mark: finished once, and told as saved". Still `running`: "still is (saved: true / false): told as not known, never as saved" (a read-only workspace).
- **Record out of reach, roles unchanged**: "a record out of reach, the roles as they were: the turn ends, its proposal is dead": `access_changed`, no messages, the row unchanged, the proposal refused with `answer_withheld`. A changed digest: "the same, and nothing at all is read" (a database and store that throw when touched). The answer and its cards after such an end are TAS1S03c; here nothing is given that they could be made from.
- **Planted text**: "is in messages of role `tool` only, and neutral; the row has none of it". It also holds the marker case (**the stored row holds no result**).
- **30 slow reads, cap, same read twice**: "thirty slow reads: two at once, six seconds together, and the model still gets its step" (12 of 30 read, the newest); "at most 60,000 characters together" (exactly 60,000 and one more); "the same read twice runs once".
- **A list grown past 200 behind a proposal**: "`too_many_records`, and the card can be confirmed". **A value of the history**: "its record is in the grounds of the row".
- **Seventh, eighth, busy**: "the seventh has no tools and ends the turn; an eighth asks no model and reads nothing"; "eight busy answers, then an answer, after 0 / 6 calls: `done`".
- **`lastStepOnly`**: `turns.test.ts`, "the last call of a turn": slow, cut, declined, a tool call all the same, no text, a broken connection: `stopped`, `slow`, one request, the lease still held; 429, 500 and a database without a place leave it `working` and do not count.
- **Phases**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- **Do the tests see a fault?** I broke the code in 38 places, one at a time. 30 were noticed. For 5 I sharpened a test and repeated them: noticed. The other 3 change nothing that can be seen: a condition that was not needed (removed), `decidedBy` for a row that is `running` already (the store falls back to `user` by itself), and `neutral` applied a second time to results that are neutral.

## The message without thinking

The provider takes it as far as can be seen without a key:

- `@ai-sdk/anthropic` 4.0.115, `dist/index.js`: an assistant message is turned part by part; a `tool-call` becomes `tool_use` with our id, and a `thinking` block is written only for a `reasoning` part. None is asked for.
- Its documentation (`docs/`, message threads): when a new thread is made from the whole history, "Remove the earlier reasoning parts, or set `sendReasoning: false`".
- The chat's loop (`ai/loop.ts`) sends its tool calls back without thinking today, by the same `toSdkMessages`.
- The test "go to the provider as tool calls and their results, with ids of ours and no thinking" fixes the request as it is sent.

Whether the live API accepts it is not proven; see Skipped.

## Repairs in earlier files

- `turns/call.ts`: the last call (`MODEL_CALLS`) and the one past it.
- `turns/tools.ts`: the wrapper's rule for grounds is now `mayGive` and `noteGiven`, used by the wrapper and here; `proposalAnswer` is exported; `readAgain` takes no `deps` (the signature of `resumeTurn` has none) and tells a tool that the mode is `read_only`.
- `adapters/model.ts` (outside "Owns"): `toSdkMessages` is exported, the word `export` only.

Deviations:

- **The number of calls is asked inside `runCall`**, from `row.attempts`: no caller has to pass `lastStepOnly` or stop the eighth call.
- **Grounds that overflowed**: the records that were noted are checked all the same; one out of reach ends the turn. The brief can be read as "goes on".
- **The last call and a declined step**: `stopped`, `slow`, and the fallback model is not asked. When no other model is left, the answer stays `declined`.
- **A provider that is down** in the last call: with a status (500) nothing was spent, so it is `working` and does not count; a broken connection may have cost something and ends the turn.
- **`groundsWithHistory` is not called**: the history is added exchange by exchange with the wrapper's rule, because behind a proposal only what fits may be added. An exchange that does not fit is left out and older ones that fit are still given.
- **History of a closed or removed conversation is not given** (`findConversation`, `closedFor`, as `ai.converse`).
- **Reads still running after 6 seconds** cannot be stopped; at most two go on, unused, while the model is asked.
- **Reads leave a second free before second 13**, so after slow repairs of proposals they get less than 6 seconds.
- **A second new test file**, `packages/server/test/live/assistant-turn.live.test.ts`: the live check.
- 7 lines in `docs/DECISIONS.md`, under the track's heading.

For later steps:

- **TAS1S03c**: `resumeTurn` throws `TenantBusyError` and other "busy" errors (a write held up, a database out of reach), `TurnLostError` and `TurnFullError`: use `reasonOf` of `tools.ts`. Pass its result on to `runCall` as it is.
- **TAS1S05**: `callOf` in `resume.ts` makes the entry of a proposal that is missing from `calls`; the kind `action` needs its case there (the compiler asks for it).
- **TAS1S04**: `model-callers.test.ts` is unchanged; no source but `call.ts` names `runCall` yet.

Skipped:

- The live check that the provider takes the messages: `docs/HUMAN_TODO.md`, item `46.TAS1-1`, `pnpm test:live assistant-turn` with `ANTHROPIC_API_KEY` and `AI_MODEL`. I ran it with a made-up key: the turn is made ready and the request fails, as expected.

Rule 14: no search; the step is special to the product. The loop is the AI SDK's through `runModelSteps`. Nothing was copied.

Reuse: `confirmProposal`, `turnProposals`, `showParts` (state of now), `checkGrounds`, `digestOf`, `closedFor`, `readHistory`, `readAgain`, `proposalAnswer`, `tooManyRecords`, `needsGrounds`, `neutralOutput`, `turnMessage`, `toSdkMessages`, `addCalls`, `commitTurn`, `readUserSettings`, `localDay`, `canonicalJson`; in the tests `turns-support.ts`, `contextOf`, `crmWorkspace`. The two workers with a time limit follow the ones inside `probeScreen` (`assistant/screens.ts`), which are not a function of their own; that file belongs to track TAS8 and was left alone.
